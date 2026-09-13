#include "host_link.h"
#include "config.h"
#include "sensor_monitor.h"
#include "ultrasonic.h"
#include "relay_control.h"
#include "conveyor_motor.h"
#include "driver/uart.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>

// config.h already defines LOG_TAG for the app; use a distinct tag here rather
// than shadowing it. The kiosk's ESP-IDF builds with -Werror and rejects the
// redefinition outright, while the laptop's older IDF only warned — one of
// three real defects the stricter toolchain caught that the local build let
// through.
#define HL_TAG "HostLink"

// The console UART. The USB-serial bridge on the dev board is wired to it, so
// it is the only path to the kiosk PC — and now the only link this board has
// to the outside world at all.
#define HOSTLINK_UART      UART_NUM_0
#define HOSTLINK_RX_BUF    1024
#define HOSTLINK_LINE_MAX  256

static bool s_host_seen = false;
static char s_line[HOSTLINK_LINE_MAX];
static int  s_len = 0;

bool host_link_host_seen(void) { return s_host_seen; }

esp_err_t host_link_init(void)
{
    // Install the driver for RX only. TX deliberately stays on plain printf:
    // ESP_LOG already writes that way, so protocol lines and log lines
    // interleave in the correct order instead of racing two writers.
    esp_err_t ret = uart_driver_install(HOSTLINK_UART, HOSTLINK_RX_BUF, 0, 0, NULL, 0);
    if (ret != ESP_OK && ret != ESP_ERR_INVALID_STATE) {
        // ESP_ERR_INVALID_STATE means the console already installed it, which
        // is fine — we can read from it either way.
        ESP_LOGE(HL_TAG, "UART driver install failed: %s", esp_err_to_name(ret));
        return ret;
    }

    ESP_LOGI(HL_TAG, "Host link ready on UART0 — commands in with \"%s\", telemetry out with \"%s\"",
             HOSTLINK_RX_PREFIX, HOSTLINK_TX_PREFIX);
    return ESP_OK;
}

// ---------------------------------------------------------------------------
// Minimal JSON field readers.
//
// Deliberately not a JSON parser. The command set is five verbs with at most
// two integer arguments, produced by one known sender. Pulling in cJSON to
// read `"port":3` would cost more than it explains.
// ---------------------------------------------------------------------------
static bool _json_int(const char *json, const char *key, int *out)
{
    char pat[32];
    snprintf(pat, sizeof(pat), "\"%s\"", key);
    const char *p = strstr(json, pat);
    if (!p) return false;
    p = strchr(p + strlen(pat), ':');
    if (!p) return false;
    *out = atoi(p + 1);
    return true;
}

static bool _json_str_is(const char *json, const char *key, const char *want)
{
    char pat[32];
    snprintf(pat, sizeof(pat), "\"%s\"", key);
    const char *p = strstr(json, pat);
    if (!p) return false;
    p = strchr(p + strlen(pat), ':');
    if (!p) return false;
    p = strchr(p, '"');
    if (!p) return false;
    return strncmp(p + 1, want, strlen(want)) == 0;
}

// ---------------------------------------------------------------------------
// Execute one command line. Mirrors the verbs the old HTTP poller accepted, so
// the server-side contract is unchanged — only the transport moved.
// ---------------------------------------------------------------------------
static void _execute(const char *json)
{
    int port = 0, duration = 0;

    if (_json_str_is(json, "cmd", "activate_port")) {
        if (!_json_int(json, "port", &port)) {
            ESP_LOGW(HL_TAG, "activate_port without a port field — ignored");
            return;
        }
        if (!_json_int(json, "duration", &duration)) duration = 0;
        ESP_LOGI(HL_TAG, "cmd activate_port %d for %ds", port, duration);
        relay_enable_port((uint8_t)port, (uint32_t)duration);

    } else if (_json_str_is(json, "cmd", "deactivate_port")) {
        if (!_json_int(json, "port", &port)) return;
        ESP_LOGI(HL_TAG, "cmd deactivate_port %d", port);
        relay_disable_port((uint8_t)port);

    } else if (_json_str_is(json, "cmd", "open_conveyor")) {
        conveyor_forward();
    } else if (_json_str_is(json, "cmd", "close_conveyor")) {
        conveyor_stop();
    } else if (_json_str_is(json, "cmd", "reverse_conveyor")) {
        conveyor_reverse();
    } else if (_json_str_is(json, "cmd", "ping")) {
        host_link_send_event("pong", "");
    } else {
        ESP_LOGW(HL_TAG, "unknown command: %.80s", json);
    }
}

esp_err_t host_link_poll_commands(void)
{
    uint8_t ch;
    bool    ran = false;

    // Drain whatever is buffered; never block. A zero-tick read returns
    // immediately when the buffer is empty, which keeps the caller's loop
    // timing its own business.
    while (uart_read_bytes(HOSTLINK_UART, &ch, 1, 0) == 1) {
        if (ch == '\n' || ch == '\r') {
            if (s_len == 0) continue;
            s_line[s_len] = '\0';
            s_len = 0;

            // Only act on lines carrying our prefix. Everything else on this
            // UART is log output or noise and must never be executed.
            if (strncmp(s_line, HOSTLINK_RX_PREFIX, strlen(HOSTLINK_RX_PREFIX)) == 0) {
                s_host_seen = true;
                _execute(s_line + strlen(HOSTLINK_RX_PREFIX));
                ran = true;
            }
        } else if (s_len < HOSTLINK_LINE_MAX - 1) {
            s_line[s_len++] = (char)ch;
        } else {
            s_len = 0;  // overlong line — discard rather than truncate-and-run
        }
    }

    return ran ? ESP_OK : ESP_ERR_NOT_FOUND;
}

void host_link_send_event(const char *type, const char *json_fields)
{
    if (json_fields && json_fields[0]) {
        printf("%s{\"t\":\"%s\",%s}\n", HOSTLINK_TX_PREFIX, type, json_fields);
    } else {
        printf("%s{\"t\":\"%s\"}\n", HOSTLINK_TX_PREFIX, type);
    }
}

void host_link_send_telemetry(void)
{
    // Same shape the HTTP client used to POST to /api/devices/telemetry, so
    // the bridge can forward it with no reshaping and the server contract is
    // untouched.
    printf("%s{\"t\":\"telemetry\",\"kiosk_id\":%d,\"ports\":[",
           HOSTLINK_TX_PREFIX, KIOSK_ID);

    for (int i = 0; i < NUM_CHARGING_PORTS; i++) {
        port_sensor_data_t d = {0};
        sensor_get_port((uint8_t)(i + 1), &d);
        // "watts" is REAL power measured on ESP32-B (mean of v*i over two
        // mains cycles), added rev 5.1.0. The server prefers it over
        // voltage x current, which overstates a phone charger's draw by ~2x
        // at its typical power factor of ~0.5.
        printf("{\"port\":%d,\"current\":%.3f,\"voltage\":%.1f,\"watts\":%.1f,"
               "\"watts_q\":%.1f,\"relay_on\":%s,\"overcurrent\":%s}%s",
               i + 1,
               d.current_amps,
               d.voltage_volts,
               d.power_watts,
               d.power_var,
               d.relay_on    ? "true" : "false",
               d.overcurrent ? "true" : "false",
               (i < NUM_CHARGING_PORTS - 1) ? "," : "");
    }

    ultrasonic_data_t us = ultrasonic_get();
    printf("],\"ultrasonic\":{\"entrance_cm\":%.1f,\"bin_top_cm\":%.1f,"
           "\"bin_bot_cm\":%.1f},\"sensor_link\":%s}\n",
           us.entrance_cm, us.bin_top_cm, us.bin_bot_cm,
           sensor_link_is_up() ? "true" : "false");
}
