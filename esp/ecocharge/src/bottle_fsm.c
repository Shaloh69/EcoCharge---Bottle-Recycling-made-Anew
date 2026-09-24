#include "bottle_fsm.h"
#include "config.h"
#include "ultrasonic.h"
#include "conveyor_motor.h"
#include "host_link.h"
#include <stdio.h>
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"

// ============================================================================
// EcoCharge — Bottle Handling State Machine
//
// This task runs independently of the command poll task.
// Sensor readings come from ultrasonic_get() which is updated by the
// sensor task every SENSOR_SAMPLE_MS.
//
// The kiosk web app controls the scan loop (takes photos, calls AI).
// The FSM only controls the mechanical side:
//   • Starts conveyor slow when bottle arrives
//   • Auto-nudges on BOTTLE_SCAN_INTERVAL_MS so the camera gets new angles








//   • On approve → ramps to fast speed → drops bottle → waits for bin confirm
//   • On reject  → reverses until entrance clears → returns to idle
// ============================================================================

static volatile bottle_fsm_state_t s_state          = BOTTLE_FSM_IDLE;
static volatile bool               s_approve_req     = false;
static volatile bool               s_reject_req      = false;
static volatile bool               s_bin_confirmed   = false;
static volatile bool               s_scan_timed_out  = false;
// Whether this drop's bin_result event already went out (from DROPPING on a
// hit, or from CONFIRMING with the final verdict) - exactly one per drop.
static bool                        s_bin_result_sent = false;
// Increments on every completed nudge. The kiosk uses the change, not the
// value, to know a fresh stationary window just began.
static uint32_t                    s_nudge_seq       = 0;

static SemaphoreHandle_t s_mutex = NULL;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
static void _set_state(bottle_fsm_state_t next)
{
    s_state = next;
    ESP_LOGI(LOG_TAG, "Bottle FSM → %s", bottle_fsm_state_str());
}

static void _enter_idle(void)
{
    conveyor_stop();
    s_approve_req = false;
    s_reject_req  = false;
    _set_state(BOTTLE_FSM_IDLE);
}

// ---------------------------------------------------------------------------
// FSM task
// ---------------------------------------------------------------------------
static void _bottle_fsm_task(void *arg)
{
    ESP_LOGI(LOG_TAG, "Bottle FSM task started");

    TickType_t scan_last_nudge   = 0;
    TickType_t scan_start_tick   = 0;
    TickType_t drop_start_tick   = 0;
    TickType_t reject_start_tick = 0;

    while (1) {
        switch (s_state) {

        // ----------------------------------------------------------------
        case BOTTLE_FSM_IDLE:
            if (ultrasonic_bottle_at_entrance()) {
                ESP_LOGI(LOG_TAG, "Bottle detected at entrance — starting scan");
                s_bin_confirmed  = false;
                s_scan_timed_out = false;
                conveyor_set_speed(CONVEYOR_SPEED_SCAN);
                conveyor_forward();
                scan_last_nudge = xTaskGetTickCount();
                scan_start_tick = scan_last_nudge;
                _set_state(BOTTLE_FSM_SCANNING);
                // Tell the kiosk NOW, not in the next 2 s telemetry frame. The
                // deposit screen only starts its scan loop on bottleAtEntrance
                // and then waits for a nudge_done; learning late meant it
                // missed the first belt stop and waited a whole extra cycle,
                // so the belt ran with no scan ("motor turned on but it did not
                // scan right away", 2026-09-24).
                host_link_send_event("bottle_detected", "");
            }
            break;

        // ----------------------------------------------------------------
        case BOTTLE_FSM_SCANNING:
            // No approve/reject ever arrived — browser crash, AI down, or
            // a bottle triggering the entrance sensor with no active
            // session. Bound conveyor wear instead of nudging forever.
            if (pdTICKS_TO_MS(xTaskGetTickCount() - scan_start_tick) >= BOTTLE_SCAN_TIMEOUT_MS) {
                ESP_LOGW(LOG_TAG, "Scan timeout — no approve/reject received, ejecting");
                s_scan_timed_out = true;
                conveyor_set_speed(CONVEYOR_SPEED_REVERSE);
                conveyor_reverse();
                reject_start_tick = xTaskGetTickCount();
                _set_state(BOTTLE_FSM_REJECTING);
                break;
            }

            // Check for backend commands first
            if (s_approve_req) {
                s_approve_req = false;
                ESP_LOGI(LOG_TAG, "Bottle approved — dropping into bin");
                s_bin_confirmed   = false;
                s_bin_result_sent = false;
                conveyor_set_speed(CONVEYOR_SPEED_FAST);
                conveyor_forward();
                drop_start_tick = xTaskGetTickCount();
                _set_state(BOTTLE_FSM_DROPPING);
                break;
            }
            if (s_reject_req) {
                s_reject_req = false;
                ESP_LOGI(LOG_TAG, "Bottle rejected — reversing out");
                conveyor_set_speed(CONVEYOR_SPEED_REVERSE);
                conveyor_reverse();
                reject_start_tick = xTaskGetTickCount();
                _set_state(BOTTLE_FSM_REJECTING);
                break;
            }

            // Auto-nudge pattern: forward BOTTLE_NUDGE_FORWARD_MS,
            // pause BOTTLE_NUDGE_PAUSE_MS, repeat every BOTTLE_SCAN_INTERVAL_MS.
            // The kiosk camera takes a photo during the pause window.
            {
                TickType_t now = xTaskGetTickCount();
                uint32_t elapsed_ms = pdTICKS_TO_MS(now - scan_last_nudge);

                if (elapsed_ms >= BOTTLE_SCAN_INTERVAL_MS) {
                    // Nudge forward
                    conveyor_set_speed(CONVEYOR_SPEED_SCAN);
                    conveyor_forward();
                    vTaskDelay(pdMS_TO_TICKS(BOTTLE_NUDGE_FORWARD_MS));
                    conveyor_stop();
                    scan_last_nudge = xTaskGetTickCount();

                    // TELL THE KIOSK the belt just stopped.
                    //
                    // This line used to be an ESP_LOGD that went nowhere, and
                    // the kiosk guessed instead: it waited a blind
                    // SCAN_INTERVAL_MS between captures, free-running against
                    // this loop's own 2 s timer. Two independent 2 s timers
                    // drift, so a capture could land inside the
                    // BOTTLE_NUDGE_FORWARD_MS window while the bottle was
                    // MOVING - a blurred frame handed to the classifier, and
                    // nothing anywhere said that was why a scan failed.
                    //
                    // Emitting it as an event rather than a telemetry field is
                    // deliberate: telemetry goes out on its own 2 s timer, so a
                    // field could arrive up to a full cycle late and be useless
                    // for synchronising a 1.7 s window. An event goes on the
                    // wire immediately.
                    s_nudge_seq++;
                    char f[64];
                    snprintf(f, sizeof(f), "\"seq\":%lu,\"still_ms\":%d",
                             (unsigned long)s_nudge_seq,
                             BOTTLE_SCAN_INTERVAL_MS - BOTTLE_NUDGE_FORWARD_MS);
                    host_link_send_event("nudge_done", f);
                }
            }
            break;

        // ----------------------------------------------------------------
        case BOTTLE_FSM_DROPPING:
            // Ping the two bin sensors ourselves, every tick, rather than read
            // the sensor task's last sweep: a falling bottle is in a beam for
            // ~0.1 s, and a sweep that samples each sensor every few hundred ms
            // simply misses it. One hit is enough (see ultrasonic.c _bin_hit).
            if (ultrasonic_read_bin_fast()) {
                conveyor_stop();
                s_bin_confirmed = true;
                ESP_LOGI(LOG_TAG, "Bottle confirmed in bin");
                // Now, not in the next telemetry frame: the kiosk is waiting.
                host_link_send_event("bin_result", "\"confirmed\":true");
                s_bin_result_sent = true;
                _set_state(BOTTLE_FSM_CONFIRMING);
                break;
            }
            // Timeout — bottle didn't reach bin within expected time
            {
                TickType_t now = xTaskGetTickCount();
                if (pdTICKS_TO_MS(now - drop_start_tick) >= BOTTLE_BIN_TIMEOUT_MS) {
                    ESP_LOGW(LOG_TAG, "Bin confirmation timeout — no bottle detected");
                    s_bin_confirmed = false;
                    conveyor_stop();
                    _set_state(BOTTLE_FSM_CONFIRMING); // still report, let backend decide
                }
            }
            break;

        // ----------------------------------------------------------------
        case BOTTLE_FSM_CONFIRMING:
            // DROPPING already got a direct sensor hit — no ambiguity to
            // resolve, just let one telemetry cycle report it.
            if (!s_bin_confirmed) {
                // DROPPING timed out without a hit. A single missed
                // ultrasonic reading is indistinguishable from "bottle
                // never arrived" — re-sample for up to BOTTLE_BIN_RECHECK_MS,
                // requiring BOTTLE_BIN_CONFIRM_SAMPLES consecutive positive
                // reads (debounces a stray echo either direction) before
                // flipping confirmed.
                TickType_t recheck_start = xTaskGetTickCount();
                int consecutive = 0;
                while (pdTICKS_TO_MS(xTaskGetTickCount() - recheck_start) < BOTTLE_BIN_RECHECK_MS) {
                    if (ultrasonic_read_bin_fast()) {
                        consecutive++;
                        if (consecutive >= BOTTLE_BIN_CONFIRM_SAMPLES) {
                            s_bin_confirmed = true;
                            ESP_LOGI(LOG_TAG, "Bin re-check confirmed bottle after DROPPING timeout");
                            break;
                        }
                    } else {
                        consecutive = 0;
                    }
                    vTaskDelay(pdMS_TO_TICKS(BOTTLE_BIN_WATCH_MS));
                }
                if (!s_bin_confirmed) {
                    ESP_LOGW(LOG_TAG, "Bin re-check exhausted — no bottle confirmed");
                }
            }

            // The FINAL verdict, once. The server rejects a deposit only on
            // this - never on a telemetry frame that merely says "confirming,
            // not in bin", which is also true for the whole re-check above.
            if (!s_bin_result_sent) {
                host_link_send_event("bin_result", s_bin_confirmed
                                     ? "\"confirmed\":true"
                                     : "\"confirmed\":false");
                s_bin_result_sent = true;
            }

            // Telemetry task will report bottle_in_bin=s_bin_confirmed.
            // After one telemetry cycle, return to idle.
            // Give telemetry task ~TELEMETRY_POST_MS + margin to pick it up.
            vTaskDelay(pdMS_TO_TICKS(TELEMETRY_POST_MS + 500));
            _enter_idle();
            break;

        // ----------------------------------------------------------------
        case BOTTLE_FSM_REJECTING:
            // Run in reverse until entrance clears or 10 s safety timeout
            if (!ultrasonic_bottle_at_entrance()) {
                ESP_LOGI(LOG_TAG, "Bottle ejected — returning to idle");
                _enter_idle();
            } else if (pdTICKS_TO_MS(xTaskGetTickCount() - reject_start_tick) >= 10000) {
                ESP_LOGW(LOG_TAG, "Reject timeout — forcing idle (sensor stuck?)");
                _enter_idle();
            }
            break;

        } // switch

        // 10 Hz normally; while a bottle is dropping, as fast as the bin watch
        // can usefully run.
        vTaskDelay(pdMS_TO_TICKS(s_state == BOTTLE_FSM_DROPPING
                                 ? BOTTLE_BIN_WATCH_MS : 100));
    }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
void bottle_fsm_start(void)
{
    s_mutex = xSemaphoreCreateMutex();
    _enter_idle();
    xTaskCreate(_bottle_fsm_task, "bottle_fsm",
                BOTTLE_FSM_TASK_STACK, NULL,
                BOTTLE_FSM_TASK_PRIORITY, NULL);
}

void bottle_fsm_approve(void)
{
    s_approve_req = true;
}

void bottle_fsm_reject(void)
{
    s_reject_req = true;
}

bottle_fsm_state_t bottle_fsm_get_state(void)
{
    return s_state;
}

const char *bottle_fsm_state_str(void)
{
    switch (s_state) {
    case BOTTLE_FSM_IDLE:        return "idle";
    case BOTTLE_FSM_SCANNING:    return "scanning";
    case BOTTLE_FSM_DROPPING:    return "dropping";
    case BOTTLE_FSM_CONFIRMING:  return "confirming";
    case BOTTLE_FSM_REJECTING:   return "rejecting";
    default:                     return "unknown";
    }
}

bool bottle_fsm_bin_confirmed(void)
{
    return s_bin_confirmed;
}

bool bottle_fsm_scan_timed_out(void)
{
    return s_scan_timed_out;
}
