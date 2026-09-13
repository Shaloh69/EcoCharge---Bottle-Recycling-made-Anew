// ============================================================================
// EcoCharge — ESP32-B "Charging Node"
//
// Owns the ENTIRE charging subsystem: the four port relays and all eight analog
// channels (4 ports x voltage + current). Talks to ESP32-A over UART2.
//
// HARDWARE REVISION 4.0.0 (2026-08-25). Rev 3 made this board a bare sensor
// bridge reading four channels — four GPIO and nothing else — while ESP32-A
// carried everything. That wasted a whole microcontroller. Rev 4 splits by
// subsystem: A owns the bottle path and networking, B owns charging.
//
// Two things this buys beyond an even workload:
//
//   1. ALL EIGHT ANALOG CHANNELS FIT. ADC1 has only four usable channels on the
//      boards in use (32/33/34/35 — GPIO36-39 do not exist on them), and ADC2
//      is unusable whenever WiFi is active. This board NEVER starts its radio,
//      so it is the only one that can use ADC2. Four channels on ADC1, four on
//      ADC2, all eight genuinely measured.
//
//   2. THE OVERCURRENT TRIP IS LOCAL. The relay and the current sensor that
//      protects it are now on the same microcontroller, so tripping never waits
//      on a serial link. A dropped or corrupted UART frame can no longer delay
//      cutting mains power.
//
// Protocol (ASCII, newline-terminated):
//
//   B -> A, once per measurement sweep (~150-200 ms):
//     "T3,<v1>,<i1>,<p1>,<q1>,...,<v4>,<i4>,<p4>,<q4>,<relaymask>,<ocmask>\n"
//        v = RMS of the voltage sensor's AC signal at the ADC pin, millivolts
//        i = RMS of the current sensor's AC signal at the ADC pin, millivolts
//        p = mean(v x i), millivolts squared (signed) — the IN-PHASE product
//        q = mean(v delayed a quarter cycle x i) — the QUADRATURE product
//        two bitmasks, bit0=port1..bit3=port4.
//
//   A -> B:
//     "R,<port>,<0|1>\n"   set one relay (port 1..4)
//     "X\n"                all relays off
//     "P\n"                heartbeat — A is alive
//
// Pin-level millivolts are sent, not volts and amps: A owns the calibration
// constants, so recalibrating the sensors means reflashing one board rather
// than two. B keeps only the threshold it needs for its own trip.
//
// REVISION 5.0.0 (2026-09-13) — TRUE RMS. Rev 4 averaged eight back-to-back
// ADC reads and sent that as a "raw count". The kiosk's ports are 220 V AC
// outlets, and both sensors output an AC waveform riding on a DC bias, so a
// few microseconds of averaging returns one arbitrary point on the sine wave:
//   - voltage read as the sensor's BIAS times the scale factor (the ~164 V
//     that was being reported), never the mains RMS;
//   - current read as a random instantaneous value of either sign;
//   - the overcurrent trip compared single instantaneous samples against a
//     threshold and required 2 s of CONSECUTIVE samples above it. A real AC
//     overload crosses zero 120 times a second, so the hold counter would keep
//     resetting and the trip could fail to fire on exactly the fault it exists
//     for. Nothing ever exercised it with a real load, so nothing showed it.
// Each port is now sampled continuously over two full mains cycles, with the
// DC bias measured from the same window (so sensor offset drift cancels), and
// the trip acts on RMS current.
//
// REVISION 5.1.0 (2026-09-13) — QUADRATURE. Measured on real hardware with a
// resistive load (a soldering iron, which must read power factor 1.0): all
// three wired ports reported real power at -0.48 to -0.61 of volts x amps.
// Consistent across ports, so it is a systematic sensor characteristic, not
// per-port wiring: the current sensors are all fitted the same way round
// (a sign flip) and the ZMPT101B's filter network lags the voltage by tens of
// degrees on top of that.
//
// A single fudge factor cannot fix this, because phone chargers draw current
// out of phase by their OWN amount and a scalar would corrupt that. So the
// frame now carries both the in-phase product (p) and the quadrature product
// (q, voltage delayed by a quarter cycle). The server rotates the pair by a
// per-port angle from settings, which cancels a fixed sensor phase error while
// leaving each device's real power factor intact — and recalibrating never
// needs a reflash.
// ============================================================================

#include <math.h>
#include <stdio.h>
#include <string.h>

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/uart.h"
#include "driver/gpio.h"
#include "esp_adc/adc_oneshot.h"
#include "esp_log.h"
#include "esp_timer.h"

#define TAG "ECOCHARGE-B"
#define FIRMWARE_VERSION "5.1.1"

// ── UART link to ESP32-A ────────────────────────────────────────────────────
//     ESP32-B GPIO17 (TX) ---> ESP32-A GPIO17 (RX)
//     ESP32-B GPIO16 (RX) <--- ESP32-A GPIO4  (TX)
//     ESP32-B GND        <---> ESP32-A GND     [MANDATORY]
#define LINK_UART_PORT     UART_NUM_2
#define LINK_UART_TX_GPIO  17
#define LINK_UART_RX_GPIO  16
#define LINK_UART_BAUD     115200
#define LINK_UART_BUF      512

// ── Relays — active LOW, same convention as rev 3 on ESP32-A ────────────────
#define NUM_PORTS          4
#define RELAY_ACTIVE_LEVEL 0
static const int RELAY_GPIO[NUM_PORTS] = { 19, 23, 18, 5 };

// ── Analog: four on ADC1, four on ADC2 (usable because WiFi never starts) ───
//   ADC1: GPIO32 CH4 | GPIO33 CH5 | GPIO34 CH6 | GPIO35 CH7
//   ADC2: GPIO25 CH8 | GPIO26 CH9 | GPIO27 CH7 | GPIO14 CH6
static const adc_channel_t ADC1_CH[4] = {   // SW1 V, SW1 I, SW2 V, SW2 I
    ADC_CHANNEL_4, ADC_CHANNEL_5, ADC_CHANNEL_6, ADC_CHANNEL_7,
};
static const adc_channel_t ADC2_CH[4] = {   // SW3 V, SW3 I, SW4 V, SW4 I
    ADC_CHANNEL_8, ADC_CHANNEL_9, ADC_CHANNEL_7, ADC_CHANNEL_6,
};

// Pause between sweeps. A full sweep already takes 4 x RMS_WINDOW_US of
// sampling, so frames go out every ~150-200 ms rather than every 100 ms.
#define SAMPLE_PERIOD_MS   10

// ── AC measurement ─────────────────────────────────────────────────────────
// Philippine mains is 60 Hz. The window is TWO full cycles: RMS over a whole
// number of cycles is exact, and two keeps a slightly-off window from biasing
// the result much. Ports are sampled one after another, so a sweep is ~133 ms.
#define MAINS_HZ           60
#define RMS_WINDOW_US      (2 * 1000000 / MAINS_HZ)
#define RMS_MAX_SAMPLES    4000    // bound the loop whatever the read speed
#define RMS_MIN_SAMPLES    40      // fewer than this and the RMS is not credible
#define ADC_FULL_MV        3300.0
#define ADC_MAX_COUNT      4095.0
// A current sample at either rail means the true signal went beyond what the
// ADC can see, so the computed RMS UNDER-reads. Treated as overcurrent below.
#define ADC_CLIP_LOW       4
#define ADC_CLIP_HIGH      4091

// ── Safety ─────────────────────────────────────────────────────────────────
// 15 A RMS through a 100 mV/A sensor is 1500 mV RMS at the pin — the same
// sensitivity constant A uses (CURRENT_SENSOR_SENSITIVITY). This is WIRING
// protection, far above anything a phone, power bank or laptop draws (~0.7 A
// at 150 W); the "that is not a phone" policy lives on the server, not here.
#define OVERCURRENT_IRMS_MV    1500
#define OVERCURRENT_HOLD_MS    2000
#define LINK_TIMEOUT_MS        5000    // A silent this long -> cut everything
#define MAX_ON_MS              3600000 // independent 1-hour ceiling per port

static adc_oneshot_unit_handle_t s_adc1, s_adc2;

typedef struct {
    int  vrms_mv;   // RMS of the voltage signal's AC component at the pin
    int  irms_mv;   // RMS of the current signal's AC component at the pin
    int  p_mv2;     // mean of (v_ac x i_ac): IN-PHASE product, uncalibrated
    int  q_mv2;     // mean of (v_ac delayed 90 deg x i_ac): QUADRATURE product
    // DC bias of each channel. Diagnostic only, never sent to A - but it is
    // the one number that separates "sensor present and powered" from "sensor
    // unpowered or disconnected": a powered ACS712/ZMPT idles at mid-rail
    // (~1.6-2.5 V), a dead or absent one sits near 0 mV or pinned at the rail.
    // Added 2026-09-13 because an energised socket with a monitor plugged in
    // still read the bare noise floor, and RMS alone cannot tell those apart.
    int  vbias_mv;
    int  ibias_mv;
    bool clipped;   // a current sample hit an ADC rail during the window
} ac_reading_t;

static bool     s_relay_on[NUM_PORTS]   = {false};
static bool     s_tripped[NUM_PORTS]    = {false};
static uint32_t s_oc_ms[NUM_PORTS]      = {0};
static int64_t  s_on_since_us[NUM_PORTS] = {0};
static int64_t  s_last_heard_us         = 0;
static bool     s_link_up               = false;

// ---------------------------------------------------------------------------
// Relays
// ---------------------------------------------------------------------------
static void relay_apply(int idx, bool on)
{
    gpio_set_level(RELAY_GPIO[idx], on ? RELAY_ACTIVE_LEVEL : !RELAY_ACTIVE_LEVEL);
    s_relay_on[idx] = on;
    s_on_since_us[idx] = on ? esp_timer_get_time() : 0;
}

static void relays_all_off(const char *reason)
{
    bool any = false;
    for (int i = 0; i < NUM_PORTS; i++) {
        if (s_relay_on[i]) any = true;
        relay_apply(i, false);
    }
    if (any) ESP_LOGW(TAG, "ALL RELAYS OFF — %s", reason);
}

static void relays_init(void)
{
    gpio_config_t cfg = {
        .mode         = GPIO_MODE_OUTPUT,
        .pull_up_en   = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type    = GPIO_INTR_DISABLE,
    };
    for (int i = 0; i < NUM_PORTS; i++) {
        cfg.pin_bit_mask = 1ULL << RELAY_GPIO[i];
        ESP_ERROR_CHECK(gpio_config(&cfg));
        // Drive OFF before anything else can run. Relays must be de-energised
        // on every boot, including a watchdog reset mid-charge.
        relay_apply(i, false);
    }
    ESP_LOGI(TAG, "Relays initialised — all OFF (GPIO %d/%d/%d/%d, active LOW)",
             RELAY_GPIO[0], RELAY_GPIO[1], RELAY_GPIO[2], RELAY_GPIO[3]);
}

// ---------------------------------------------------------------------------
// ADC
// ---------------------------------------------------------------------------
/**
 * Measure one port's voltage and current over RMS_WINDOW_US.
 *
 * V and I are read alternately, so each pair is one ADC read apart (tens of
 * microseconds — about 1 degree of a 60 Hz cycle), close enough for mean(v*i)
 * to be real power. The DC bias is the window's own mean, so it is subtracted
 * without a calibration constant and follows the sensor's drift.
 *
 * Returns false (and the caller skips the frame) on any read error or too few
 * samples, rather than handing A a number that looks plausible.
 */
static bool measure_port(adc_oneshot_unit_handle_t unit, adc_channel_t vch,
                         adc_channel_t ich, ac_reading_t *out)
{
    // Samples are kept so the quadrature product can be formed after the fact:
    // a quarter cycle is n/8 samples, and n is only known once the window ends.
    // int16 is enough for 12-bit counts and halves the memory.
    static int16_t vs[RMS_MAX_SAMPLES], is[RMS_MAX_SAMPLES];
    int64_t sv = 0, si = 0, svv = 0, sii = 0, svi = 0;
    int     n = 0;
    bool    clipped = false;

    const int64_t end_us = esp_timer_get_time() + RMS_WINDOW_US;
    while (esp_timer_get_time() < end_us && n < RMS_MAX_SAMPLES) {
        int v = 0, i = 0;
        if (adc_oneshot_read(unit, vch, &v) != ESP_OK) return false;
        if (adc_oneshot_read(unit, ich, &i) != ESP_OK) return false;
        if (i <= ADC_CLIP_LOW || i >= ADC_CLIP_HIGH) clipped = true;
        vs[n] = (int16_t)v;
        is[n] = (int16_t)i;
        sv  += v;       si  += i;
        svv += (int64_t)v * v;
        sii += (int64_t)i * i;
        svi += (int64_t)v * i;
        n++;
    }
    // A quarter cycle must be at least one whole sample, so the window needs
    // 8 samples per two cycles before quadrature means anything.
    if (n < RMS_MIN_SAMPLES) return false;

    // Variance / covariance of the AC components. double, not float: the
    // squared means are ~4e6 and the difference can be a few counts squared.
    const double mv = (double)sv / n, mi = (double)si / n;
    double var_v = (double)svv / n - mv * mv;
    double var_i = (double)sii / n - mi * mi;
    const double cov = (double)svi / n - mv * mi;
    if (var_v < 0) var_v = 0;   // rounding only; variance cannot be negative
    if (var_i < 0) var_i = 0;

    // Quadrature: the same product, but against the voltage from a quarter
    // cycle earlier. The window is exactly two cycles, so that is n/8 samples.
    //
    // FIXED 2026-09-13 (rev 5.1.1). The first version multiplied RAW samples
    // over indices lag..n-1 and subtracted mean(v)*mean(i) afterwards. That
    // subset is 1.75 cycles, not a whole number, so its voltage mean is off by
    // tens of counts - and that error multiplies the current channel's ~2950
    // count DC bias. On the real board it reported quadrature 12x larger than
    // the physical maximum (|q| can never exceed Vrms*Irms), independent of the
    // load, so every phase calibration derived from it was nonsense. Caught
    // because the "corrected" soldering-iron power came out 6-11x volts x amps.
    //
    // Now: bias removed per sample BEFORE multiplying, and the lag wraps around
    // the window so the product spans exactly two cycles. Checked against a
    // simulation at the real signal levels: stays within Vrms*Irms and tracks
    // the load's phase (0 at 0 deg, full magnitude at 90 deg).
    const int lag = n / 8;
    double cov_q = 0.0;
    if (lag > 0) {
        double sq = 0.0;
        for (int k = 0; k < n; k++) {
            const int kv = (k - lag + n) % n;
            sq += ((double)vs[kv] - mv) * ((double)is[k] - mi);
        }
        cov_q = sq / n;
    }

    const double mv_per_count = ADC_FULL_MV / ADC_MAX_COUNT;
    out->vrms_mv = (int)lround(sqrt(var_v) * mv_per_count);
    out->irms_mv = (int)lround(sqrt(var_i) * mv_per_count);
    out->q_mv2   = (int)lround(cov_q * mv_per_count * mv_per_count);
    out->vbias_mv = (int)lround(mv * mv_per_count);
    out->ibias_mv = (int)lround(mi * mv_per_count);
    out->p_mv2   = (int)lround(cov * mv_per_count * mv_per_count);
    out->clipped = clipped;
    return true;
}

static void adc_init(void)
{
    adc_oneshot_chan_cfg_t chan = {
        .bitwidth = ADC_BITWIDTH_12,
        .atten    = ADC_ATTEN_DB_12,
    };

    adc_oneshot_unit_init_cfg_t c1 = { .unit_id = ADC_UNIT_1 };
    ESP_ERROR_CHECK(adc_oneshot_new_unit(&c1, &s_adc1));
    for (int i = 0; i < 4; i++)
        ESP_ERROR_CHECK(adc_oneshot_config_channel(s_adc1, ADC1_CH[i], &chan));

    // ADC2 is only safe here because this board never calls esp_wifi_init().
    // If WiFi is ever added to this firmware, these four channels stop working
    // and half the charging telemetry silently reads garbage.
    adc_oneshot_unit_init_cfg_t c2 = { .unit_id = ADC_UNIT_2 };
    ESP_ERROR_CHECK(adc_oneshot_new_unit(&c2, &s_adc2));
    for (int i = 0; i < 4; i++)
        ESP_ERROR_CHECK(adc_oneshot_config_channel(s_adc2, ADC2_CH[i], &chan));

    ESP_LOGI(TAG, "ADC ready — 4 channels on ADC1, 4 on ADC2 (WiFi never started)");
}

// ---------------------------------------------------------------------------
// UART
// ---------------------------------------------------------------------------
static void uart_init(void)
{
    uart_config_t cfg = {
        .baud_rate  = LINK_UART_BAUD,
        .data_bits  = UART_DATA_8_BITS,
        .parity     = UART_PARITY_DISABLE,
        .stop_bits  = UART_STOP_BITS_1,
        .flow_ctrl  = UART_HW_FLOWCTRL_DISABLE,
        .source_clk = UART_SCLK_DEFAULT,
    };
    ESP_ERROR_CHECK(uart_driver_install(LINK_UART_PORT, LINK_UART_BUF, LINK_UART_BUF, 0, NULL, 0));
    ESP_ERROR_CHECK(uart_param_config(LINK_UART_PORT, &cfg));
    ESP_ERROR_CHECK(uart_set_pin(LINK_UART_PORT, LINK_UART_TX_GPIO, LINK_UART_RX_GPIO,
                                 UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE));
}

/** Consume every buffered command from ESP32-A. */
static void process_commands(void)
{
    static char buf[64];
    static int  pos = 0;

    uint8_t ch;
    while (uart_read_bytes(LINK_UART_PORT, &ch, 1, 0) == 1) {
        if (ch != '\n') {
            if (pos < (int)sizeof(buf) - 1) buf[pos++] = (char)ch;
            else pos = 0;
            continue;
        }
        buf[pos] = '\0';
        pos = 0;

        // Any well-formed line proves A is alive, not just an explicit "P".
        s_last_heard_us = esp_timer_get_time();
        if (!s_link_up) {
            s_link_up = true;
            ESP_LOGI(TAG, "Link UP — commands arriving from ESP32-A");
        }

        if (buf[0] == 'P') continue;

        if (buf[0] == 'X') { relays_all_off("commanded by ESP32-A"); continue; }

        int port = 0, on = 0;
        if (buf[0] == 'R' && sscanf(buf, "R,%d,%d", &port, &on) == 2 &&
            port >= 1 && port <= NUM_PORTS) {
            const int idx = port - 1;

            // A tripped port stays off until explicitly switched off and on
            // again. Otherwise a server retry loop could re-close a relay into
            // a genuine fault every few seconds.
            if (on && s_tripped[idx]) {
                ESP_LOGW(TAG, "Port %d ON refused — still tripped; send OFF first", port);
                continue;
            }
            if (!on) s_tripped[idx] = false;

            relay_apply(idx, on != 0);
            ESP_LOGI(TAG, "Port %d -> %s", port, on ? "ON" : "OFF");
        }
    }
}

// ---------------------------------------------------------------------------
/**
 * Protections that need no measurement: the per-port max-on ceiling and the
 * link timeout. Split out so a sweep with a failed ADC read still runs them
 * WITHOUT feeding fake zero readings into the trip, which would reset an
 * overcurrent hold that was genuinely in progress.
 */
static void ceilings_check(void)
{
    const int64_t now = esp_timer_get_time();

    for (int i = 0; i < NUM_PORTS; i++) {
        // Independent ceiling. A tracks the server-issued duration, but if A
        // hangs with a relay closed nothing else would ever open it.
        if (s_relay_on[i] && s_on_since_us[i] &&
            (now - s_on_since_us[i]) / 1000 > MAX_ON_MS) {
            ESP_LOGE(TAG, "Port %d exceeded max-on ceiling — CUTTING", i + 1);
            relay_apply(i, false);
        }
    }

    if (s_link_up && (now - s_last_heard_us) / 1000 > LINK_TIMEOUT_MS) {
        s_link_up = false;
        relays_all_off("ESP32-A silent — link timeout");
    }
}

/**
 * @param r      this sweep's reading for every port
 * @param dt_ms  real time since the previous sweep. The hold used to add a
 *               fixed SAMPLE_PERIOD_MS per call, which silently stretches the
 *               hold whenever a sweep takes longer than that — and an RMS sweep
 *               always does.
 */
static void safety_check(const ac_reading_t *r, uint32_t dt_ms)
{
    for (int i = 0; i < NUM_PORTS; i++) {
        if (!s_relay_on[i]) { s_oc_ms[i] = 0; continue; }

        // Clipping counts as overcurrent: the RMS under-reads once the signal
        // leaves the ADC's range, so "saturated" must never read as "fine".
        const bool over = r[i].irms_mv >= OVERCURRENT_IRMS_MV || r[i].clipped;

        if (over) {
            s_oc_ms[i] += dt_ms;
            if (s_oc_ms[i] >= OVERCURRENT_HOLD_MS) {
                ESP_LOGE(TAG, "Port %d OVERCURRENT (Irms %d mV >= %d%s for %lu ms) — CUTTING",
                         i + 1, r[i].irms_mv, OVERCURRENT_IRMS_MV,
                         r[i].clipped ? ", ADC CLIPPED" : "",
                         (unsigned long)s_oc_ms[i]);
                relay_apply(i, false);
                s_tripped[i] = true;
                s_oc_ms[i]   = 0;
            }
        } else {
            s_oc_ms[i] = 0;
        }

    }

    ceilings_check();
}

void app_main(void)
{
    printf("\n=== EcoCharge Charging Node (ESP32-B) v%s ===\n", FIRMWARE_VERSION);
    printf("Owns: 4 relays + all 8 analog channels (ports 1-4 voltage + current)\n");
    printf("Measures true RMS over %d mains cycles at %d Hz.\n", 2, MAINS_HZ);
    printf("WiFi is intentionally never started - that is what frees ADC2.\n\n");

    relays_init();      // relays OFF first, before anything can fail
    adc_init();
    uart_init();

    s_last_heard_us = esp_timer_get_time();

    ESP_LOGI(TAG, "Overcurrent: Irms >= %d mV (or ADC clipping) for %d ms; "
                  "link timeout %d ms",
             OVERCURRENT_IRMS_MV, OVERCURRENT_HOLD_MS, LINK_TIMEOUT_MS);

    // SW1/SW2 on ADC1 (V,I pairs), SW3/SW4 on ADC2.
    const adc_oneshot_unit_handle_t *unit[NUM_PORTS] = { &s_adc1, &s_adc1, &s_adc2, &s_adc2 };
    const adc_channel_t vch[NUM_PORTS] = { ADC1_CH[0], ADC1_CH[2], ADC2_CH[0], ADC2_CH[2] };
    const adc_channel_t ich[NUM_PORTS] = { ADC1_CH[1], ADC1_CH[3], ADC2_CH[1], ADC2_CH[3] };

    char         line[280];
    ac_reading_t r[NUM_PORTS];
    int64_t      last_sweep_us = esp_timer_get_time();
    int64_t      last_log_us   = 0;

    for (;;) {
        bool ok = true;

        for (int p = 0; p < NUM_PORTS; p++) {
            // Commands are serviced between ports, not once per sweep, so an
            // OFF from A waits at most one 33 ms window rather than a full
            // ~133 ms sweep.
            process_commands();
            if (!measure_port(*unit[p], vch[p], ich[p], &r[p])) ok = false;
        }

        const int64_t now_us = esp_timer_get_time();
        const uint32_t dt_ms = (uint32_t)((now_us - last_sweep_us) / 1000);
        last_sweep_us = now_us;

        if (!ok) {
            // Skip the frame rather than send a value A would convert into a
            // plausible-looking reading. A keeps its last values and its own
            // link-timeout applies. The ceilings still run; the trip keeps its
            // hold state untouched until a real reading arrives.
            ESP_LOGW(TAG, "ADC read failure — skipping frame");
            ceilings_check();
        } else {
            safety_check(r, dt_ms);

            int relaymask = 0, ocmask = 0;
            for (int i = 0; i < NUM_PORTS; i++) {
                if (s_relay_on[i]) relaymask |= (1 << i);
                if (s_tripped[i])  ocmask    |= (1 << i);
            }

            const int len = snprintf(line, sizeof(line),
                "T3,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d\n",
                r[0].vrms_mv, r[0].irms_mv, r[0].p_mv2, r[0].q_mv2,
                r[1].vrms_mv, r[1].irms_mv, r[1].p_mv2, r[1].q_mv2,
                r[2].vrms_mv, r[2].irms_mv, r[2].p_mv2, r[2].q_mv2,
                r[3].vrms_mv, r[3].irms_mv, r[3].p_mv2, r[3].q_mv2,
                relaymask, ocmask);
            if (len > 0 && len < (int)sizeof(line)) {
                uart_write_bytes(LINK_UART_PORT, line, len);
            }

            // Console mirror once a second, not every sweep.
            if (now_us - last_log_us >= 1000000) {
                last_log_us = now_us;
                ESP_LOGI(TAG, "Vrms/Irms mV  1:%d/%d  2:%d/%d  3:%d/%d  4:%d/%d  "
                              "relays=0x%X oc=0x%X link=%s",
                         r[0].vrms_mv, r[0].irms_mv, r[1].vrms_mv, r[1].irms_mv,
                         r[2].vrms_mv, r[2].irms_mv, r[3].vrms_mv, r[3].irms_mv,
                         relaymask, ocmask, s_link_up ? "up" : "DOWN");
                // Bias line: ~1600-2500 mV on both channels means the module is
                // powered and connected. Near 0 (or at the rail) means it is not.
                ESP_LOGI(TAG, "BIAS  mV V/I  1:%d/%d  2:%d/%d  3:%d/%d  4:%d/%d",
                         r[0].vbias_mv, r[0].ibias_mv, r[1].vbias_mv, r[1].ibias_mv,
                         r[2].vbias_mv, r[2].ibias_mv, r[3].vbias_mv, r[3].ibias_mv);
            }
        }

        // Yield so the idle task runs; the sweep itself is ~133 ms of busy
        // sampling, which is within the task watchdog by a wide margin.
        vTaskDelay(pdMS_TO_TICKS(SAMPLE_PERIOD_MS));
    }
}
