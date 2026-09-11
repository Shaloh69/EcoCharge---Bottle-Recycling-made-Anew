#pragma once
#include "esp_err.h"
#include <stdbool.h>

/**
 * @file host_link.h
 * @brief Line-framed JSON link to the kiosk PC over the USB console UART.
 *
 * Replaces the whole WiFi + HTTP stack (`wifi_sta`, `wifi_ap`,
 * `wifi_provision`, `web_server`, `api_client` — about 2,100 lines) as of
 * hardware rev 5.0.0, 2026-09-11, on the user's instruction.
 *
 * ## Why this exists
 *
 * Two independent problems, one fix:
 *
 * 1. **Power.** ESP32-A crashed reliably at `phy_init` — the instant the radio
 *    powers up — on the kiosk PC's USB hub: `invalid magic number 0x0` reading
 *    the partition table and `IllegalInstruction` executing `0xFF`, both of
 *    which are *failed flash reads*, while esptool read the very same bytes
 *    back perfectly. Undervoltage, not corruption. ESP32-B, which never starts
 *    its radio, ran for minutes on that identical hub with zero panics. Taking
 *    the radio out removes the load that was causing it.
 *
 * 2. **URL rotation.** The backend is reached through a Cloudflare quick tunnel
 *    whose hostname changes on every restart — eight times so far. Every
 *    rotation meant re-pointing firmware. The kiosk PC already holds that URL
 *    and already has connectivity, so it should own it. Nothing about the
 *    backend is compiled into this board any more.
 *
 * ## Framing
 *
 * Both directions are one JSON object per line on UART0, the same UART the
 * console logs to. Each carries a short prefix so the bridge on the PC can
 * pick our lines out of ordinary `ESP_LOG` output, and so a human watching a
 * serial monitor still sees a readable log:
 *
 *     A  -> PC   `EC>{"t":"telemetry","ports":[...],"ultrasonic":{...}}`
 *     PC -> A    `EC<{"cmd":"activate_port","port":1,"duration":600}`
 *
 * Anything not starting with the prefix is ignored in both directions, so log
 * noise can never be mistaken for a command.
 */

/** Prefix on every line this board sends to the PC. */
#define HOSTLINK_TX_PREFIX "EC>"
/** Prefix the PC must use on every command line. */
#define HOSTLINK_RX_PREFIX "EC<"

/**
 * Install the UART driver used for receiving commands.
 * Transmit uses ordinary `printf`, so log output and protocol lines share the
 * console cleanly and in order.
 */
esp_err_t host_link_init(void);

/**
 * Read and execute any complete command lines waiting on the console.
 * Non-blocking: returns after draining whatever is buffered.
 *
 * @return ESP_OK if at least one command ran, ESP_ERR_NOT_FOUND if none were
 *         waiting. Never blocks waiting for input.
 */
esp_err_t host_link_poll_commands(void);

/** Emit one telemetry line (ports + ultrasonics + bin level) to the PC. */
void host_link_send_telemetry(void);

/** Emit an arbitrary event, e.g. a bottle deposit or an FSM transition. */
void host_link_send_event(const char *type, const char *json_fields);

/** True once a command has been received, i.e. the PC bridge is alive. */
bool host_link_host_seen(void);
