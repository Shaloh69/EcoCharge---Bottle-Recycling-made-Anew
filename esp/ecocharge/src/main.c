#include <stdio.h>
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "esp_attr.h"
#include "esp_log.h"
#include "esp_system.h"
#include "nvs_flash.h"

#include "config.h"
#include "conveyor_motor.h"
#include "relay_control.h"
#include "sensor_monitor.h"
#include "ultrasonic.h"
#include "bottle_fsm.h"
#include "host_link.h"
#include "self_test.h"

// ============================================================================
// EcoCharge Kiosk Controller — Main Application
//
// Rev 5.0.0 (2026-09-11) — WiFi removed entirely; the kiosk PC is the uplink.
//
// This board no longer has a radio, an IP stack, a web server, or any notion
// of the backend's address. It talks to the kiosk PC over the USB console
// (see host_link.c), and the PC forwards to the server. Two problems went away
// together:
//
//   * The radio's power draw crashed this board at phy_init on the kiosk's USB
//     hub — failed flash reads (`invalid magic number 0x0`,
//     `IllegalInstruction` on 0xFF) while esptool read the same bytes back
//     perfectly. ESP32-B, which never starts its radio, was rock solid on the
//     identical hub.
//   * The backend is behind a quick tunnel whose hostname rotates on every
//     restart (eight times so far), and each rotation meant reflashing.
//
// Boot sequence
// ─────────────
//  1. NVS flash + peripherals initialised
//  2. Self-test runs on EVERY boot (it used to be skipped whenever WiFi
//     credentials existed, so the deployed path was the one never checked)
//  3. bottle_fsm + sensor_task started
//  4. host_link opened; command_poll + telemetry tasks started
//
// LED blink patterns (safety_task, 100 ms frame clock):
//   FAST   · ·             200 ms cycle  — booting
//   SLOW   █████·····      1000 ms cycle — kiosk PC bridge not seen yet
//   FIVE   ····· ───────── 2000 ms cycle — self-test critical failure
//   SOLID  ─────────────── always on     — self-test in progress
//   SERVER ···─────────    1000 ms cycle — bridge connected ✓
// ============================================================================

// ============================================================================
// LED mode definitions
// ============================================================================

typedef enum {
    LED_MODE_OFF    = 0,  // always off
    LED_MODE_SOLID  = 1,  // always on (self-test in progress)
    LED_MODE_FAST   = 2,  // · ·        200 ms cycle: booting / WiFi connecting
    LED_MODE_SLOW   = 3,  // █████····  1000 ms cycle: WiFi failed / server unreachable
    LED_MODE_DOUBLE = 4,  // · ────────  1000 ms cycle: WiFi connected, no server yet
    LED_MODE_TRIPLE = 5,  // ··· ─────  1200 ms cycle: provisioning AP mode
    LED_MODE_FIVE   = 6,  // ····· ────  2000 ms cycle: self-test critical failure
    LED_MODE_SERVER = 7,  // ··· ─────   1000 ms cycle: WiFi + server connected ✓
} led_mode_t;

// Frame pattern arrays — each element = 100 ms, 1=ON, 0=OFF
static const uint8_t PAT_FAST[]   = {1, 0};
static const uint8_t PAT_SLOW[]   = {1, 1, 1, 1, 1, 0, 0, 0, 0, 0};
// WiFi connected, server not yet reachable — 1 blink per second
static const uint8_t PAT_DOUBLE[] = {1, 0, 0, 0, 0, 0, 0, 0, 0, 0};
static const uint8_t PAT_TRIPLE[] = {1, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0};
static const uint8_t PAT_FIVE[]   = {1, 0, 1, 0, 1, 0, 1, 0, 1, 0,
                                      0, 0, 0, 0, 0, 0, 0, 0, 0, 0};
// WiFi + server connected — 3 quick blinks per second
static const uint8_t PAT_SERVER[] = {1, 0, 1, 0, 1, 0, 0, 0, 0, 0};

typedef struct { const uint8_t *frames; int len; } led_pat_t;

static const led_pat_t s_patterns[] = {
    [LED_MODE_FAST]   = { PAT_FAST,   2  },
    [LED_MODE_SLOW]   = { PAT_SLOW,   10 },
    [LED_MODE_DOUBLE] = { PAT_DOUBLE, 10 },
    [LED_MODE_TRIPLE] = { PAT_TRIPLE, 12 },
    [LED_MODE_FIVE]   = { PAT_FIVE,   20 },
    [LED_MODE_SERVER] = { PAT_SERVER, 10 },
};

static volatile led_mode_t s_led_mode = LED_MODE_FAST;

// ---------------------------------------------------------------------------
// LED helper
// ---------------------------------------------------------------------------
static void led_init(void)
{
    gpio_config_t cfg = {
        .pin_bit_mask = (1ULL << STATUS_LED_PIN),
        .mode         = GPIO_MODE_OUTPUT,
        .pull_up_en   = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type    = GPIO_INTR_DISABLE,
    };
    gpio_config(&cfg);
    gpio_set_level(STATUS_LED_PIN, 0);
}

// ---------------------------------------------------------------------------
// Safety task — enforces relay timeouts and drives the status LED
// ---------------------------------------------------------------------------
static void safety_task(void *arg)
{
    ESP_LOGI(LOG_TAG, "Safety task started");

    int        pat_idx   = 0;
    led_mode_t last_mode = (led_mode_t)(-1);

    uint32_t hb_accum_ms = 0;

    while (1) {
        relay_check_timeouts();

        // Heartbeat to ESP32-B (rev 4.0.0). B holds its relays closed only
        // while this keeps arriving; if this task dies or the board resets, B
        // cuts mains on its own after SENSOR_LINK_TIMEOUT_MS. Sent from the
        // safety task deliberately — the heartbeat should stop precisely when
        // the safety loop stops, not merely when the network does.
        hb_accum_ms += 100;
        if (hb_accum_ms >= SENSOR_HEARTBEAT_MS) {
            hb_accum_ms = 0;
            relay_send_heartbeat();
        }

        // ── LED state machine ──────────────────────────────────────────────
        led_mode_t mode = s_led_mode;

        // Reset pattern index when mode changes
        if (mode != last_mode) {
            pat_idx   = 0;
            last_mode = mode;
        }

        if (mode == LED_MODE_OFF) {
            gpio_set_level(STATUS_LED_PIN, 0);
        } else if (mode == LED_MODE_SOLID) {
            gpio_set_level(STATUS_LED_PIN, 1);
        } else {
            // Pattern-based modes
            const led_pat_t *pat = &s_patterns[mode];
            gpio_set_level(STATUS_LED_PIN, pat->frames[pat_idx]);
            pat_idx = (pat_idx + 1) % pat->len;
        }
        // ──────────────────────────────────────────────────────────────────

        vTaskDelay(pdMS_TO_TICKS(100));
    }
}

// ---------------------------------------------------------------------------
// Sensor sampling task — ADC charging sensors + ultrasonic sensors
// ---------------------------------------------------------------------------
static void sensor_task(void *arg)
{
    ESP_LOGI(LOG_TAG, "Sensor task started");
    while (1) {
        sensor_sample_all();
        ultrasonic_read_all();
        vTaskDelay(pdMS_TO_TICKS(SENSOR_SAMPLE_MS));
    }
}

// Shared flag: 1 = server reachable, 0 = server down. Written by poll task,
// read by telemetry task so it skips requests while server is unreachable
// (avoids two tasks both hammering failed connections → socket exhaustion).
static volatile int s_server_ok = 0;

// ---------------------------------------------------------------------------
// Command polling task — also acts as server heartbeat.
// On 200 OK  → LED_MODE_SERVER (3 blinks/s) = server alive
// On failure → LED_MODE_SLOW   (slow blink)  = server unreachable
// WiFi lost  → LED_MODE_FAST   (fast blink)  = reconnecting
//
// Uses exponential backoff on consecutive failures (2 s → 4 → 8 → … → 30 s)
// to prevent socket exhaustion. Resets to normal poll rate on success.
// Also pings /health every HEALTH_PING_MS to keep Render's free tier awake.
// ---------------------------------------------------------------------------
static void command_poll_task(void *arg)
{
    ESP_LOGI(LOG_TAG, "Command poll task started (host link)");

    // No backoff and no reachability state any more. The old version had to
    // cope with a server that might be asleep, unreachable, or behind a
    // rotated tunnel; a serial line is either there or it is not, and the
    // kiosk PC owns every one of those concerns now.
    while (1) {
        host_link_poll_commands();
        s_server_ok = host_link_host_seen() ? 1 : 0;
        s_led_mode  = s_server_ok ? LED_MODE_SERVER : LED_MODE_SLOW;
        vTaskDelay(pdMS_TO_TICKS(COMMAND_POLL_MS));
    }
}

// ---------------------------------------------------------------------------
// Telemetry post task — skips when server is known unreachable to avoid
// parallel socket exhaustion alongside command_poll_task failures.
// ---------------------------------------------------------------------------
static void telemetry_task(void *arg)
{
    ESP_LOGI(LOG_TAG, "Telemetry task started (host link)");
    while (1) {
        // Always emit. There is no socket to exhaust and no server to
        // overwhelm — if the bridge is not listening the line is simply
        // dropped by the OS, and a serial monitor still shows live readings,
        // which is genuinely useful at a bench.
        host_link_send_telemetry();
        vTaskDelay(pdMS_TO_TICKS(TELEMETRY_POST_MS));
    }
}

// ---------------------------------------------------------------------------
// Why this boot happened (A 5.11.0)
//
// This board has crash-looped three times (2026-09-17..19, 09-30..10-01 and
// 10-11..12), each time for hours before anyone noticed, and each time the
// only trace in the bridge log was a bare {"t":"boot"}. The boot event now
// says what reset the chip and how many crashes came in a row, so the bridge
// and the admin Alerts page can tell a crash loop from someone replugging it.
//
// The streak lives in RTC memory, which keeps its contents through every
// reset except a loss of power, so it counts crashes even when the bridge
// missed some of the boot lines. The magic word tells real data from the
// random contents RTC memory holds after power-on.
// ---------------------------------------------------------------------------
#define CRASH_STREAK_MAGIC 0xEC0C4A5Eu
RTC_NOINIT_ATTR static uint32_t s_crash_magic;
RTC_NOINIT_ATTR static uint32_t s_crash_streak;

static const char *reset_name(esp_reset_reason_t r)
{
    switch (r) {
    case ESP_RST_POWERON:   return "power_on";
    case ESP_RST_EXT:       return "external";
    case ESP_RST_SW:        return "software";
    case ESP_RST_PANIC:     return "panic";
    case ESP_RST_INT_WDT:   return "int_wdt";
    case ESP_RST_TASK_WDT:  return "task_wdt";
    case ESP_RST_WDT:       return "wdt";
    case ESP_RST_DEEPSLEEP: return "deep_sleep";
    case ESP_RST_BROWNOUT:  return "brownout";
    case ESP_RST_SDIO:      return "sdio";
    default:                return "other";
    }
}

/**
 * Everything that is not a deliberate start counts as a crash, including a
 * reason this code does not know: the cost of wrongly calling a reset a crash
 * is one skipped motor test, and the cost of the opposite is the loop itself.
 * Power-on also covers the EN button and esptool's reset after flashing.
 *
 * ESP_RST_SW is a CRASH here (A 5.12.1). This firmware never calls
 * esp_restart(), so a "software" reset is not a restart anyone asked for. It
 * is what the chip reports after the BOOTLOADER fails (bad image checksum,
 * "No bootable app partitions") and the ROM reboots itself, then a later boot
 * succeeds: 2026-10-12 showed four such boots running the motor test in the
 * middle of the loop, because 5.11.0 listed SW as deliberate.
 */
static bool reset_was_crash(esp_reset_reason_t r)
{
    return !(r == ESP_RST_POWERON || r == ESP_RST_EXT ||
             r == ESP_RST_DEEPSLEEP);
}

// ---------------------------------------------------------------------------
// app_main
// ---------------------------------------------------------------------------
void app_main(void)
{
    const esp_reset_reason_t rst = esp_reset_reason();
    const bool crashed = reset_was_crash(rst);

    if (s_crash_magic != CRASH_STREAK_MAGIC || !crashed) {
        s_crash_magic  = CRASH_STREAK_MAGIC;
        s_crash_streak = 0;
    }
    if (crashed) s_crash_streak++;

    printf("\n\n");
    printf("=================================================\n");
    printf("  EcoCharge Kiosk Controller v%s\n", FIRMWARE_VERSION);
    printf("  ESP32 — 4-Port Charging + Bottle FSM\n");
    // No backend line: since rev 5.0.0 this board has no notion of the
    // server's address. Printing one would be a lie, and a stale URL in a
    // boot banner is exactly the sort of thing someone later trusts.
    printf("  Uplink: USB serial -> kiosk PC bridge\n");
    printf("  Reset: %s (crashes in a row: %lu)\n",
           reset_name(rst), (unsigned long)s_crash_streak);
    printf("=================================================\n\n");

    // ── NVS flash init ───────────────────────────────────────────────────────
    esp_err_t ret = nvs_flash_init();
    if (ret == ESP_ERR_NVS_NO_FREE_PAGES || ret == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        ret = nvs_flash_init();
    }
    ESP_ERROR_CHECK(ret);
    // nvs_config is gone with rev 5.0.0 - everything it stored (WiFi credentials,
    // backend host) belonged to the network stack. nvs_flash_init() above stays
    // because ESP-IDF subsystems still expect an initialised NVS partition.

    // No network stack. Rev 5.0.0 removed WiFi entirely: no netif, no event
    // loop, no radio. That is the point — the radio's power draw was crashing
    // this board at phy_init on the kiosk's USB hub, and the kiosk PC already
    // owns connectivity and the backend URL.

    // ── Peripherals ──────────────────────────────────────────────────────────
    led_init();
    s_led_mode = LED_MODE_FAST;  // fast blink = booting

    ESP_LOGI(LOG_TAG, "Initializing peripherals...");
    ESP_ERROR_CHECK(conveyor_init());
    // sensor_init() MUST run before relay_init(): it installs the UART2 driver
    // that relay_init() immediately writes its "all relays off" command to.
    // Reversed (as it was until 2026-09-11), that write fails with
    // `uart_write_bytes(): uart driver error` and the command never reaches
    // ESP32-B — while the log still prints "all ports OFF". That silently
    // defeats the exact case relay_init()'s own comment says it exists for: a
    // warm restart of A while B keeps running and may still be holding a relay
    // closed. Caught on real hardware by reading the boot log after a reflash.
    ESP_ERROR_CHECK(sensor_init());
    ESP_ERROR_CHECK(relay_init());
    ESP_ERROR_CHECK(ultrasonic_init());

    // The GPIO22 WiFi-reset button is gone with the rest of WiFi. It existed
    // as the field recovery path when stored credentials pointed at a network
    // that no longer existed; with no credentials and no radio there is
    // nothing for it to reset. The pin is free again.

    // Safety task drives LED + relay watchdog from this point forward
    xTaskCreate(safety_task, "safety", SAFETY_TASK_STACK, NULL,
                SAFETY_TASK_PRIORITY, NULL);

    // ── Single boot path ─────────────────────────────────────────────────────
    //
    // Rev 5.0.0 removed WiFi entirely, so the old two-mode boot (STA-with-creds
    // vs AP-provisioning) collapsed into one. There is no network state to
    // branch on: the kiosk PC is attached over USB or it is not, and either way
    // this board runs the same way and reports the same telemetry.
    //
    // The self-test runs on every boot now rather than only in provisioning
    // mode. It used to be skipped whenever credentials existed, which meant the
    // deployed configuration was the one that never got checked.
    s_led_mode = LED_MODE_SOLID;  // solid on = self-test in progress

    // The motor part is skipped after a crash: see reset_was_crash() and
    // self_test.c. A deliberate start (power-on, flashing, EN) still runs it.
    selftest_results_t st;
    esp_err_t st_ret = self_test_run(&st, !crashed);

    if (st_ret != ESP_OK) {
        ESP_LOGE(LOG_TAG, "%d critical failure(s) — continuing boot in 5 s", st.fail_count);
        s_led_mode = LED_MODE_FIVE;
        vTaskDelay(pdMS_TO_TICKS(5000));
    } else {
        ESP_LOGI(LOG_TAG, "Self-test passed");
    }

    bottle_fsm_start();
    xTaskCreate(sensor_task, "sensor", SENSOR_TASK_STACK, NULL,
                SENSOR_TASK_PRIORITY, NULL);

    ESP_ERROR_CHECK(host_link_init());
    char boot_fields[112];
    snprintf(boot_fields, sizeof(boot_fields),
             "\"fw\":\"" FIRMWARE_VERSION "\",\"rst\":\"%s\","
             "\"crashes\":%lu,\"motor_test\":%s",
             reset_name(rst), (unsigned long)s_crash_streak,
             crashed ? "false" : "true");
    host_link_send_event("boot", boot_fields);

    xTaskCreate(command_poll_task, "cmd_poll",  COMMAND_TASK_STACK,
                NULL, COMMAND_TASK_PRIORITY,   NULL);
    xTaskCreate(telemetry_task,    "telemetry", TELEMETRY_TASK_STACK,
                NULL, TELEMETRY_TASK_PRIORITY, NULL);

    printf("\nEcoCharge controller ready — host link over USB serial.\n");
    printf("Kiosk ID: %d\n", KIOSK_ID);
    printf("Commands in: %s{...}   Telemetry out: %s{...}\n\n",
           HOSTLINK_RX_PREFIX, HOSTLINK_TX_PREFIX);

    // Keep FreeRTOS scheduler alive
    while (1) {
        vTaskDelay(pdMS_TO_TICKS(10000));
    }
}
