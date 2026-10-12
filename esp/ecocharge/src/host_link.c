#include "host_link.h"
#include "config.h"
#include "sensor_monitor.h"
#include "ultrasonic.h"
#include "bottle_fsm.h"
#include "relay_control.h"
#include "conveyor_motor.h"
#include "driver/uart.h"
#include "driver/uart_vfs.h"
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
#define HOSTLINK_TX_BUF    2048
#define HOSTLINK_LINE_MAX  320
// A full telemetry line measures ~775 bytes: 42 of header, four ports at ~110,
// ~95 of ultrasonics and link state, ~100 of bottle-FSM fields (restored
// 5.3.0) and ~95 of ultrasonic fault reasons (5.4.0). 1024 keeps a real
// margin - a line that overruns is DROPPED by the truncation guard below, so
// the headroom is what stops a slightly longer fault string from silently
// costing a frame.
#define HOSTLINK_TX_MAX    1024

static bool s_host_seen = false;
static char s_line[HOSTLINK_LINE_MAX];
static int  s_len = 0;

bool host_link_host_seen(void) { return s_host_seen; }

esp_err_t host_link_init(void)
{
    // Install the driver, then route stdio THROUGH it.
    //
    // The original comment here said the driver was installed "for RX only"
    // and that TX "deliberately stays on plain printf", so log lines and
    // protocol lines would interleave in order rather than racing two
    // writers. That reasoning was backwards: it is exactly what created two
    // writers. ESP-IDF requires that once the UART driver owns the console
    // UART, stdio is routed through it — otherwise printf keeps writing to
    // the TX FIFO in polling mode while the driver's ISR touches the same
    // hardware.
    //
    // The bill came due on 2026-09-14. Roughly every five minutes ESP32-A
    // emitted ~260 kB in about twenty seconds: 15,179 copies of the 15-byte
    // string `sor_link":true}`, the tail of this file's last telemetry
    // printf, repeating while a partial write was retried against a FIFO
    // being mutated underneath it. Telemetry survived only because the bridge
    // discards anything without the EC> prefix.
    //
    // A TX ring buffer comes with it: with stdio on the driver, a zero-length
    // TX buffer would make every printf block until the last byte reached the
    // FIFO, which would stall whichever task happened to log.
    esp_err_t ret = uart_driver_install(HOSTLINK_UART, HOSTLINK_RX_BUF,
                                        HOSTLINK_TX_BUF, 0, NULL, 0);
    if (ret != ESP_OK && ret != ESP_ERR_INVALID_STATE) {
        // ESP_ERR_INVALID_STATE means the console already installed it, which
        // is fine — we can read from it either way.
        ESP_LOGE(HL_TAG, "UART driver install failed: %s", esp_err_to_name(ret));
        return ret;
    }
    // Unconditional, including the INVALID_STATE path: the hazard is stdio
    // bypassing an installed driver, and the driver is installed either way.
    uart_vfs_dev_use_driver(HOSTLINK_UART);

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

    // The two bottle verbs were in the old HTTP poller (api_client.c) and were
    // LOST when rev 5.0.0 replaced it with this file. The server kept queueing
    // them, the board ignored both, and the FSM never left SCANNING: no
    // accepted bottle was ever dropped, so every deposit ran out the kiosk's
    // bin wait ("bin took too long" - even with a hand over the sensor, which
    // the FSM only reads in DROPPING), and no rejected bottle was ever
    // reversed out. Found 2026-09-24 from the bridge log: approve_bottle sent
    // twice, fsm_state=scanning throughout.
    } else if (_json_str_is(json, "cmd", "approve_bottle")) {
        ESP_LOGI(HL_TAG, "cmd approve_bottle");
        bottle_fsm_approve();
    } else if (_json_str_is(json, "cmd", "reject_bottle")) {
        ESP_LOGI(HL_TAG, "cmd reject_bottle");
        bottle_fsm_reject();

    // Conveyor timings from the admin console (A 5.12.0). Keys are optional:
    // anything absent keeps its current value. The board clamps what it gets
    // and echoes what it APPLIED, so the server can tell a value that landed
    // from one that was ignored.
    } else if (_json_str_is(json, "cmd", "set_conveyor_config")) {
        conveyor_cfg_t c;
        int v;
        bottle_fsm_get_config(&c);
        if (_json_int(json, "scan_ms", &v))         c.scan_interval_ms  = (uint16_t)v;
        if (_json_int(json, "nudge_ms", &v))        c.nudge_ms          = (uint16_t)v;
        if (_json_int(json, "scan_timeout_s", &v))  c.scan_timeout_s    = (uint16_t)v;
        if (_json_int(json, "bin_ms", &v))          c.bin_timeout_ms    = (uint16_t)v;
        if (_json_int(json, "recheck_ms", &v))      c.bin_recheck_ms    = (uint16_t)v;
        if (_json_int(json, "reject_ms", &v))       c.reject_timeout_ms = (uint16_t)v;
        if (_json_int(json, "settle_ms", &v))       c.settle_ms         = (uint16_t)v;
        if (_json_int(json, "spd_scan", &v))        c.speed_scan        = (uint8_t)v;
        if (_json_int(json, "spd_fast", &v))        c.speed_fast        = (uint8_t)v;
        if (_json_int(json, "spd_rev", &v))         c.speed_reverse     = (uint8_t)v;
        if (_json_int(json, "spd_ds", &v))          c.speed_dataset     = (uint8_t)v;
        bool clamped = bottle_fsm_set_config(&c);
        char f[220];
        snprintf(f, sizeof(f),
                 "\"scan_ms\":%u,\"nudge_ms\":%u,\"scan_timeout_s\":%u,\"bin_ms\":%u,"
                 "\"recheck_ms\":%u,\"reject_ms\":%u,\"settle_ms\":%u,\"spd_scan\":%u,"
                 "\"spd_fast\":%u,\"spd_rev\":%u,\"spd_ds\":%u,\"clamped\":%s",
                 c.scan_interval_ms, c.nudge_ms, c.scan_timeout_s, c.bin_timeout_ms,
                 c.bin_recheck_ms, c.reject_timeout_ms, c.settle_ms, c.speed_scan,
                 c.speed_fast, c.speed_reverse, c.speed_dataset, clamped ? "true" : "false");
        ESP_LOGI(HL_TAG, "cmd set_conveyor_config (clamped=%d)", clamped);
        host_link_send_event("conveyor_cfg", f);

    // Dataset gathering belt, on a lease the server keeps renewing.
    } else if (_json_str_is(json, "cmd", "dataset_mode")) {
        int on = 0, lease = 120;
        _json_int(json, "on", &on);
        _json_int(json, "lease_s", &lease);
        ESP_LOGI(HL_TAG, "cmd dataset_mode on=%d lease=%ds", on, lease);
        bottle_fsm_dataset(on != 0, (uint32_t)lease);

    } else if (_json_str_is(json, "cmd", "ping")) {
        host_link_send_event("pong", "");
    } else {
        // Also sent as an EVENT: a bare ESP_LOG line has no EC> prefix, so the
        // bridge drops it and an ignored command leaves no trace anywhere -
        // which is how the missing bottle verbs went unnoticed for 13 days.
        ESP_LOGW(HL_TAG, "unknown command: %.80s", json);
        host_link_send_event("unknown_cmd", "");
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

// Assembled here, not on a task stack, and written in one call. Safe because
// only the telemetry task calls host_link_send_telemetry(); if that ever stops
// being true this needs a lock or a stack buffer.
static char s_tx[HOSTLINK_TX_MAX];

void host_link_send_telemetry(void)
{
    // Same shape the HTTP client used to POST to /api/devices/telemetry, so
    // the bridge can forward it with no reshaping and the server contract is
    // untouched.
    //
    // Built in one buffer and emitted with ONE write. Six separate printf()
    // calls meant six chances for another task's ESP_LOG line to land inside
    // a telemetry frame — the bridge drops such a line as unparseable, so
    // those losses were invisible and simply looked like a missed sample.
    int n = snprintf(s_tx, sizeof(s_tx),
                     "%s{\"t\":\"telemetry\",\"kiosk_id\":%d,\"ports\":[",
                     HOSTLINK_TX_PREFIX, KIOSK_ID);

    for (int i = 0; i < NUM_CHARGING_PORTS; i++) {
        if (n < 0 || n >= (int)sizeof(s_tx)) break;
        port_sensor_data_t d = {0};
        sensor_get_port((uint8_t)(i + 1), &d);
        // "watts" is REAL power measured on ESP32-B (mean of v*i over two
        // mains cycles), added rev 5.1.0. The server prefers it over
        // voltage x current, which overstates a phone charger's draw by ~2x
        // at its typical power factor of ~0.5.
        n += snprintf(s_tx + n, sizeof(s_tx) - (size_t)n,
                      "{\"port\":%d,\"current\":%.3f,\"voltage\":%.1f,\"watts\":%.1f,"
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

    if (n >= 0 && n < (int)sizeof(s_tx)) {
        ultrasonic_data_t us = ultrasonic_get();
        ultrasonic_faults_t uf = ultrasonic_get_faults();
        // The four bottle-FSM fields below were sent by the old HTTP client and
        // were LOST in the rev 5.0.0 rewrite that replaced api_client.c with
        // this file. A silent regression: every one of them is optional in the
        // server's zod schema, and an absent optional field raises nothing.
        //
        // What it cost. The server only goes looking for a pending deposit when
        // it receives bottle_in_bin=true (routes/devices.ts), and the kiosk
        // deposit screen waits on the bottleInBin event that follows. The board
        // has not sent that field since 2026-09-11, so the branch never ran and
        // every deposit sat until its bin-confirmation timeout. The API log hid
        // it by printing defaults for absent fields, so `fsm=idle
        // entrance=false inBin=false` read exactly like real measurements.
        //
        // bin_level is deliberately still NOT sent: the percentage is derived
        // on the server from the raw distances above, so re-measuring the bin
        // is a settings change rather than a reflash (binLevelService.ts).
        n += snprintf(s_tx + n, sizeof(s_tx) - (size_t)n,
                      "],\"ultrasonic\":{\"entrance_cm\":%.1f,\"bin_top_cm\":%.1f,"
                      "\"bin_bot_cm\":%.1f},\"sensor_link\":%s,"
                      "\"bottle_at_entrance\":%s,\"bottle_in_bin\":%s,"
                      "\"scan_timed_out\":%s,\"fsm_state\":\"%s\","
                      // WHY a distance is the no-echo constant, not just THAT
                      // it is. "no_echo_start" and "stuck_high" point at
                      // opposite halves of the circuit; without this the
                      // 400.0 is the same number either way.
                      "\"ultrasonic_fault\":{\"entrance\":\"%s\","
                      "\"bin_top\":\"%s\",\"bin_bot\":\"%s\","
                      // Highs seen on each ECHO line with nothing triggered.
                      // 0 = a powered sensor holding it low; all = shorted
                      // high; anything between = FLOATING, i.e. nothing is
                      // driving it at all.
                      "\"idle_high\":\"%d,%d,%d/%d\"}}\n",
                      us.entrance_cm, us.bin_top_cm, us.bin_bot_cm,
                      sensor_link_is_up()             ? "true" : "false",
                      ultrasonic_bottle_at_entrance() ? "true" : "false",
                      bottle_fsm_bin_confirmed()      ? "true" : "false",
                      bottle_fsm_scan_timed_out()     ? "true" : "false",
                      bottle_fsm_state_str(),
                      ultrasonic_fault_str(uf.entrance),
                      ultrasonic_fault_str(uf.bin_top),
                      ultrasonic_fault_str(uf.bin_bot),
                      uf.entrance_idle_high, uf.bin_top_idle_high,
                      uf.bin_bot_idle_high, ULTRASONIC_IDLE_SAMPLES);
    }

    // snprintf reports what it WOULD have written, so this catches truncation
    // rather than shipping a half line the bridge would only throw away.
    if (n < 0 || n >= (int)sizeof(s_tx)) {
        ESP_LOGW(HL_TAG, "telemetry line needed %d bytes of %d — frame dropped",
                 n, (int)sizeof(s_tx));
        return;
    }

    fwrite(s_tx, 1, (size_t)n, stdout);
}
