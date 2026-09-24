#include "ultrasonic.h"
#include "config.h"
#include "driver/gpio.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"

// ============================================================================
// EcoCharge — HC-SR04 Ultrasonic Driver
//
// Measurement sequence per sensor:
//   1. Pull TRIG LOW for 2 µs  (ensure clean start)
//   2. Pull TRIG HIGH for 10 µs
//   3. Pull TRIG LOW
//   4. Wait for ECHO to go HIGH (start of pulse)
//   5. Measure time until ECHO goes LOW (end of pulse)
//   6. distance_cm = pulse_us * 0.0343 / 2
//
// Polling approach — no interrupts required. Safe to call from any task.
// ============================================================================

static ultrasonic_data_t s_data = { 400.0f, 400.0f, 400.0f };
// Two tasks now trigger sensors: the sensor task's full sweep and the bottle
// FSM's fast bin watch. Two pings at once in the same bin would hear each
// other's echoes, so every measurement holds this lock.
static SemaphoreHandle_t s_measure_lock = NULL;
// Consecutive sweeps the entrance has read below threshold. A single bad
// sample must not be able to start the conveyor - see the constant's comment.
static int s_entrance_streak = 0;

static ultrasonic_faults_t s_faults = {
    ULTRASONIC_NO_ECHO_START, ULTRASONIC_NO_ECHO_START, ULTRASONIC_NO_ECHO_START,
    -1, -1, -1
};

// Sample an ECHO line while nothing is triggering it. See the comment on
// ultrasonic_faults_t: this distinguishes a line nothing is driving from one a
// powered sensor is holding low, which is the difference between checking the
// 5 V rail and checking the signal wire.
static int _idle_high_count(int echo_gpio)
{
    int high = 0;
    for (int i = 0; i < ULTRASONIC_IDLE_SAMPLES; i++) {
        if (gpio_get_level(echo_gpio) == 1) high++;
        esp_rom_delay_us(100);
    }
    return high;
}

// ---------------------------------------------------------------------------
// Internal: measure one sensor, returns distance in cm.
// Returns ULTRASONIC_MAX_DISTANCE_CM on timeout (no object or out of range).
// ---------------------------------------------------------------------------
// The fault is published ONCE, at the end, never at the start.
//
// The first version set *why = OK on entry and overwrote it on failure. That
// looks harmless and is not: the telemetry task reads these fields while the
// sensor task is mid-sweep, so whichever sensor was currently being measured
// always reported "ok" no matter how it ended. The symptom was unmistakable
// once logged - exactly one sensor read "ok" per frame and which one rotated,
// while its distance stayed at the 400.0 no-echo constant. A field that says
// "ok" next to a no-echo reading is worse than no field at all, which is the
// same lesson as the API log printing defaults that looked like measurements.
#define US_DONE(f) do { if (why) *why = (f); } while (0)

static float _measure_cm_raw(int trig_gpio, int echo_gpio, ultrasonic_fault_t *why)
{
    // ECHO should idle LOW. If it is already high before we trigger anything,
    // the line is shorted, mis-wired, or the previous pulse never ended -
    // report that rather than blaming the echo we are about to not receive.
    if (gpio_get_level(echo_gpio) == 1) {
        US_DONE(ULTRASONIC_HIGH_BEFORE_TRIG);
        return ULTRASONIC_MAX_DISTANCE_CM;
    }

    // --- Send 10 µs trigger pulse ---
    gpio_set_level(trig_gpio, 0);
    esp_rom_delay_us(2);
    gpio_set_level(trig_gpio, 1);
    esp_rom_delay_us(ULTRASONIC_TRIG_PULSE_US);
    gpio_set_level(trig_gpio, 0);

    // --- Wait for ECHO to go HIGH (start of return pulse) ---
    // BUSY-poll. Never sleep here. Until A 5.8.0 this loop called
    // vTaskDelay(1) between checks, commented as "yield 1 ms" - but
    // CONFIG_FREERTOS_HZ is 100, so one tick is 10 ms. ECHO rises ~0.5 ms
    // after TRIG and lasts ~0.9 ms at the entrance's 15 cm, a few ms in the
    // bins, so the whole pulse usually came and went while the task slept:
    // "no_echo_start" from a working sensor. When the wake-up happened to land
    // mid-pulse, the loop below timed only the REMAINDER - the scattered
    // 0.2-2.5 cm entrance readings and 59-397 cm bin readings of 2026-09-18/19.
    // Weeks of supply, divider and capacitor work chased this. The sleep was
    // there so "the WiFi stack gets CPU time"; ESP32-A has had no WiFi since
    // rev 5.0.0. The rise wait is bounded by ULTRASONIC_RISE_TIMEOUT_US and
    // this task runs at a low priority, so higher-priority tasks still preempt.
    int64_t start_wait = esp_timer_get_time();
    while (gpio_get_level(echo_gpio) == 0) {
        if ((esp_timer_get_time() - start_wait) > ULTRASONIC_RISE_TIMEOUT_US) {
            US_DONE(ULTRASONIC_NO_ECHO_START);
            return ULTRASONIC_MAX_DISTANCE_CM;
        }
    }

    // --- Measure ECHO HIGH duration ---
    // Tight busy-wait for accuracy, up to the ~5 m range limit.
    int64_t pulse_start = esp_timer_get_time();
    while (gpio_get_level(echo_gpio) == 1) {
        if ((esp_timer_get_time() - pulse_start) > ULTRASONIC_TIMEOUT_US) {
            // Past the range limit. A WORKING sensor with nothing in front of
            // it holds ECHO high for its own no-echo timeout (38 ms on genuine
            // HC-SR04s, up to ~200 ms on clones) - now that the edge is caught
            // this is common, and calling it "stuck_high" would send someone
            // looking for a short that is not there. Precision no longer
            // matters, so wait for the line to fall with sleeps.
            while (gpio_get_level(echo_gpio) == 1) {
                if ((esp_timer_get_time() - pulse_start) > ULTRASONIC_STUCK_US) {
                    US_DONE(ULTRASONIC_STUCK_HIGH);
                    return ULTRASONIC_MAX_DISTANCE_CM;
                }
                vTaskDelay(1);
            }
            US_DONE(ULTRASONIC_OUT_OF_RANGE);
            return ULTRASONIC_MAX_DISTANCE_CM;
        }
    }
    int64_t pulse_us = esp_timer_get_time() - pulse_start;

    // distance = (pulse_us * speed_of_sound) / 2
    // speed_of_sound ≈ 0.0343 cm/µs
    US_DONE(ULTRASONIC_OK);
    return (float)pulse_us * 0.0343f / 2.0f;
}

static float _measure_cm(int trig_gpio, int echo_gpio, ultrasonic_fault_t *why)
{
    if (s_measure_lock) xSemaphoreTake(s_measure_lock, portMAX_DELAY);
    float cm = _measure_cm_raw(trig_gpio, echo_gpio, why);
    if (s_measure_lock) xSemaphoreGive(s_measure_lock);
    return cm;
}

// Bottle-in-bin, for one pair of readings: nearer than the sensor's own
// calibrated empty distance by a clear margin. A faulted read comes back as
// ULTRASONIC_MAX_DISTANCE_CM, never nearer than empty, so a dead sensor cannot
// fake a bottle. A single reading is enough: the empty bin never read below
// 36.6 cm in hundreds of samples, and the trigger is 32.3 / 32.8 cm.
static bool _bin_hit(float top_cm, float bot_cm)
{
    return (top_cm < ULTRASONIC_BIN_TOP_EMPTY_CM - ULTRASONIC_BIN_DETECT_MARGIN_CM) ||
           (bot_cm < ULTRASONIC_BIN_BOT_EMPTY_CM - ULTRASONIC_BIN_DETECT_MARGIN_CM);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
esp_err_t ultrasonic_init(void)
{
    // TRIG pins — digital output, start LOW
    gpio_config_t trig_cfg = {
        .pin_bit_mask = (1ULL << ULTRASONIC_ENTRANCE_TRIG_GPIO) |
                        (1ULL << ULTRASONIC_BIN_TOP_TRIG_GPIO)  |
                        (1ULL << ULTRASONIC_BIN_BOT_TRIG_GPIO),
        .mode         = GPIO_MODE_OUTPUT,
        .pull_up_en   = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type    = GPIO_INTR_DISABLE,
    };
    esp_err_t ret = gpio_config(&trig_cfg);
    if (ret != ESP_OK) return ret;

    gpio_set_level(ULTRASONIC_ENTRANCE_TRIG_GPIO, 0);
    gpio_set_level(ULTRASONIC_BIN_TOP_TRIG_GPIO,  0);
    gpio_set_level(ULTRASONIC_BIN_BOT_TRIG_GPIO,  0);

    // ECHO pins — digital input, no pull (external voltage divider handles bias)
    gpio_config_t echo_cfg = {
        .pin_bit_mask = (1ULL << ULTRASONIC_ENTRANCE_ECHO_GPIO) |
                        (1ULL << ULTRASONIC_BIN_TOP_ECHO_GPIO)  |
                        (1ULL << ULTRASONIC_BIN_BOT_ECHO_GPIO),
        .mode         = GPIO_MODE_INPUT,
        .pull_up_en   = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type    = GPIO_INTR_DISABLE,
    };
    ret = gpio_config(&echo_cfg);
    if (ret != ESP_OK) return ret;

    if (!s_measure_lock) s_measure_lock = xSemaphoreCreateMutex();

    ESP_LOGI(LOG_TAG, "Ultrasonic init — entrance T:%d/E:%d  bin_top T:%d/E:%d  bin_bot T:%d/E:%d",
             ULTRASONIC_ENTRANCE_TRIG_GPIO, ULTRASONIC_ENTRANCE_ECHO_GPIO,
             ULTRASONIC_BIN_TOP_TRIG_GPIO,  ULTRASONIC_BIN_TOP_ECHO_GPIO,
             ULTRASONIC_BIN_BOT_TRIG_GPIO,  ULTRASONIC_BIN_BOT_ECHO_GPIO);
    return ESP_OK;
}

void ultrasonic_read_all(void)
{
    // Read sequentially — one sensor at a time to avoid cross-talk
    s_faults.entrance_idle_high = _idle_high_count(ULTRASONIC_ENTRANCE_ECHO_GPIO);
    s_data.entrance_cm = _measure_cm(ULTRASONIC_ENTRANCE_TRIG_GPIO,
                                     ULTRASONIC_ENTRANCE_ECHO_GPIO,
                                     &s_faults.entrance);
    if (s_data.entrance_cm < ULTRASONIC_ENTRANCE_THRESHOLD_CM) {
        if (s_entrance_streak < ULTRASONIC_ENTRANCE_CONFIRM_SAMPLES) s_entrance_streak++;
    } else {
        s_entrance_streak = 0;
    }

    vTaskDelay(pdMS_TO_TICKS(30)); // 30 ms between sensors avoids echo cross-talk

    s_faults.bin_top_idle_high = _idle_high_count(ULTRASONIC_BIN_TOP_ECHO_GPIO);
    s_data.bin_top_cm  = _measure_cm(ULTRASONIC_BIN_TOP_TRIG_GPIO,
                                     ULTRASONIC_BIN_TOP_ECHO_GPIO,
                                     &s_faults.bin_top);
    vTaskDelay(pdMS_TO_TICKS(30));

    s_faults.bin_bot_idle_high = _idle_high_count(ULTRASONIC_BIN_BOT_ECHO_GPIO);
    s_data.bin_bot_cm  = _measure_cm(ULTRASONIC_BIN_BOT_TRIG_GPIO,
                                     ULTRASONIC_BIN_BOT_ECHO_GPIO,
                                     &s_faults.bin_bot);
}

ultrasonic_faults_t ultrasonic_get_faults(void)
{
    return s_faults;
}

const char *ultrasonic_fault_str(ultrasonic_fault_t f)
{
    switch (f) {
        case ULTRASONIC_OK:               return "ok";
        case ULTRASONIC_NO_ECHO_START:    return "no_echo_start";
        case ULTRASONIC_STUCK_HIGH:       return "stuck_high";
        case ULTRASONIC_HIGH_BEFORE_TRIG: return "high_before_trig";
        case ULTRASONIC_OUT_OF_RANGE:     return "out_of_range";
        default:                          return "unknown";
    }
}

bool ultrasonic_any_fault(void)
{
    return s_faults.entrance != ULTRASONIC_OK ||
           s_faults.bin_top  != ULTRASONIC_OK ||
           s_faults.bin_bot  != ULTRASONIC_OK;
}

ultrasonic_data_t ultrasonic_get(void)
{
    return s_data;
}

bool ultrasonic_bottle_at_entrance(void)
{
    // Debounced, not instantaneous: one stray sample below the threshold used
    // to be enough to run the conveyor.
    return s_entrance_streak >= ULTRASONIC_ENTRANCE_CONFIRM_SAMPLES;
}

bool ultrasonic_bottle_in_bin(void)
{
    return _bin_hit(s_data.bin_top_cm, s_data.bin_bot_cm);
}

bool ultrasonic_read_bin_fast(void)
{
    // Top, a short gap so the first ping's echoes die out, then bottom. At
    // ~37 cm an echo returns in ~2 ms; the gap is what keeps the two sensors
    // in one box from hearing each other.
    s_data.bin_top_cm = _measure_cm(ULTRASONIC_BIN_TOP_TRIG_GPIO,
                                    ULTRASONIC_BIN_TOP_ECHO_GPIO, &s_faults.bin_top);
    if (_bin_hit(s_data.bin_top_cm, ULTRASONIC_MAX_DISTANCE_CM)) return true;

    vTaskDelay(pdMS_TO_TICKS(ULTRASONIC_BIN_FAST_GAP_MS));

    s_data.bin_bot_cm = _measure_cm(ULTRASONIC_BIN_BOT_TRIG_GPIO,
                                    ULTRASONIC_BIN_BOT_ECHO_GPIO, &s_faults.bin_bot);
    return _bin_hit(ULTRASONIC_MAX_DISTANCE_CM, s_data.bin_bot_cm);
}
