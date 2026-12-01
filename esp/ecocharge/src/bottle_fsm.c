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
//   • When a bottle arrives the belt moves ONCE (nudge_ms, 0.5 s) and stops;
//     it stays stopped while the AI looks (A 5.13.0)
//   • On approve → ramps to fast speed → drops bottle → waits for bin confirm
//   • On reject  → belt stays STOPPED (HOLDING); the kiosk asks the person to
//                  take the bottle and sends clear_conveyor when the belt is empty
// ============================================================================

static volatile bottle_fsm_state_t s_state          = BOTTLE_FSM_IDLE;
static volatile bool               s_approve_req     = false;
static volatile bool               s_reject_req      = false;
static volatile bool               s_clear_req       = false;
// After the bin sensor sees the bottle the belt keeps running for
// BOTTLE_DROP_EXTRA_MS so it is certainly carried over the edge (A 5.13.1).
static bool                        s_drop_run_on     = false;
static TickType_t                  s_drop_hit_tick   = 0;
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
// Runtime configuration (A 5.12.0) - defaults are the old compile-time values.
// ---------------------------------------------------------------------------
static conveyor_cfg_t s_cfg = {
    .scan_interval_ms  = BOTTLE_SCAN_INTERVAL_MS,
    .nudge_ms          = BOTTLE_NUDGE_FORWARD_MS,
    .scan_timeout_s    = BOTTLE_SCAN_TIMEOUT_MS / 1000,
    .bin_timeout_ms    = BOTTLE_BIN_TIMEOUT_MS,
    .bin_recheck_ms    = BOTTLE_BIN_RECHECK_MS,
    .reject_timeout_ms = 10000,
    .settle_ms         = TELEMETRY_POST_MS + 500,
    .speed_scan        = CONVEYOR_SPEED_SCAN,
    .speed_fast        = CONVEYOR_SPEED_FAST,
    .speed_reverse     = CONVEYOR_SPEED_REVERSE,
    .speed_dataset     = 60,
};

// Dataset gathering: requests are posted by other tasks and acted on only by
// the FSM task, so two tasks never drive the motor at once.
typedef enum { DS_NONE = 0, DS_START, DS_STOP } ds_req_t;
static volatile ds_req_t   s_ds_req        = DS_NONE;
static volatile bool       s_ds_active     = false;
static volatile uint32_t   s_ds_lease_ms   = 0;
static volatile TickType_t s_ds_lease_tick = 0;

static uint16_t _clamp16(uint16_t v, uint16_t lo, uint16_t hi, bool *changed)
{
    if (v < lo) { *changed = true; return lo; }
    if (v > hi) { *changed = true; return hi; }
    return v;
}

void bottle_fsm_get_config(conveyor_cfg_t *out) { *out = s_cfg; }

bool bottle_fsm_set_config(conveyor_cfg_t *c)
{
    bool ch = false;

    c->scan_interval_ms  = _clamp16(c->scan_interval_ms, 1000, 10000, &ch);
    c->nudge_ms          = _clamp16(c->nudge_ms, 100, 2000, &ch);
    // The camera needs a still window after each nudge.
    if (c->nudge_ms > c->scan_interval_ms - 500) {
        c->nudge_ms = c->scan_interval_ms - 500;
        ch = true;
    }
    c->scan_timeout_s    = _clamp16(c->scan_timeout_s, 10, 300, &ch);
    c->bin_timeout_ms    = _clamp16(c->bin_timeout_ms, 2000, 30000, &ch);
    c->bin_recheck_ms    = _clamp16(c->bin_recheck_ms, 0, 10000, &ch);
    c->reject_timeout_ms = _clamp16(c->reject_timeout_ms, 2000, 60000, &ch); // unused since 5.13.0
    c->settle_ms         = _clamp16(c->settle_ms, 200, 5000, &ch);
    // Below ~20 % the motor stalls instead of turning.
    uint8_t *sp[4] = { &c->speed_scan, &c->speed_fast, &c->speed_reverse, &c->speed_dataset };
    for (int i = 0; i < 4; i++) {
        if (*sp[i] < 20)  { *sp[i] = 20;  ch = true; }
        if (*sp[i] > 100) { *sp[i] = 100; ch = true; }
    }
    s_cfg = *c;
    return ch;
}

void bottle_fsm_dataset(bool on, uint32_t lease_s)
{
    if (on) {
        if (lease_s < 10)  lease_s = 10;
        if (lease_s > 600) lease_s = 600;
        s_ds_lease_ms   = lease_s * 1000;
        s_ds_lease_tick = xTaskGetTickCount();
        if (!s_ds_active) s_ds_req = DS_START;
    } else {
        s_ds_req = DS_STOP;
    }
}

bool bottle_fsm_dataset_active(void) { return s_ds_active; }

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
    s_clear_req   = false;
    s_drop_run_on = false;
    _set_state(BOTTLE_FSM_IDLE);
}

// ---------------------------------------------------------------------------
// FSM task
// ---------------------------------------------------------------------------
static void _bottle_fsm_task(void *arg)
{
    ESP_LOGI(LOG_TAG, "Bottle FSM task started");

    TickType_t scan_start_tick = 0;
    TickType_t drop_start_tick = 0;
    TickType_t hold_start_tick = 0;

    while (1) {
        // ---- Dataset gathering (A 5.12.0) --------------------------------
        if (s_ds_req == DS_START) {
            s_ds_req = DS_NONE;
            s_approve_req = false;
            s_reject_req  = false;
            s_ds_active   = true;
            _set_state(BOTTLE_FSM_DATASET);
            conveyor_set_speed(s_cfg.speed_dataset);
            conveyor_forward();
            host_link_send_event("dataset", "\"on\":true");
        } else if (s_ds_req == DS_STOP) {
            s_ds_req = DS_NONE;
            if (s_ds_active) {
                s_ds_active = false;
                _enter_idle();
                host_link_send_event("dataset", "\"on\":false,\"why\":\"stopped\"");
            }
        }
        if (s_ds_active) {
            // The lease: no renewal means stop. See bottle_fsm_dataset().
            if (pdTICKS_TO_MS(xTaskGetTickCount() - s_ds_lease_tick) >= s_ds_lease_ms) {
                s_ds_active = false;
                _enter_idle();
                ESP_LOGW(LOG_TAG, "Dataset lease ran out - belt stopped");
                host_link_send_event("dataset", "\"on\":false,\"why\":\"lease\"");
            }
            vTaskDelay(pdMS_TO_TICKS(100));
            continue;
        }

        switch (s_state) {

        // ----------------------------------------------------------------
        case BOTTLE_FSM_IDLE:
            if (ultrasonic_bottle_at_entrance()) {
                ESP_LOGI(LOG_TAG, "Bottle detected at entrance - one move, then wait for the AI");
                s_bin_confirmed  = false;
                s_scan_timed_out = false;
                scan_start_tick  = xTaskGetTickCount();
                _set_state(BOTTLE_FSM_SCANNING);
                // Tell the kiosk NOW, not in the next 2 s telemetry frame, so
                // its scan loop is already waiting when the belt stops.
                host_link_send_event("bottle_detected", "");

                // The ONE move (A 5.13.0): nudge_ms (0.5 s), then stop. The
                // bottle sits still from here until the AI answers. Before
                // this the belt ran on until the first 2 s nudge and then
                // kept nudging, so the bottle was never still for long.
                conveyor_set_speed(s_cfg.speed_scan);
                conveyor_forward();
                vTaskDelay(pdMS_TO_TICKS(s_cfg.nudge_ms));
                conveyor_stop();

                // The belt has stopped: the kiosk captures on this event.
                s_nudge_seq++;
                char f[64];
                snprintf(f, sizeof(f), "\"seq\":%lu,\"still_ms\":%d",
                         (unsigned long)s_nudge_seq, 0);
                host_link_send_event("nudge_done", f);
            }
            break;

        // ----------------------------------------------------------------
        case BOTTLE_FSM_SCANNING:
            // No approve/reject ever arrived - browser crash, AI down, or a
            // bottle triggering the entrance sensor with no active session.
            // The belt is already stopped; hold it that way (nothing is
            // reversed) until the kiosk or the hold limit clears it.
            if (pdTICKS_TO_MS(xTaskGetTickCount() - scan_start_tick) >= (uint32_t)s_cfg.scan_timeout_s * 1000) {
                ESP_LOGW(LOG_TAG, "Scan timeout - no approve/reject received, holding");
                s_scan_timed_out = true;
                hold_start_tick = xTaskGetTickCount();
                host_link_send_event("hold", "\"why\":\"scan_timeout\"");
                _set_state(BOTTLE_FSM_HOLDING);
                break;
            }

            // Check for backend commands first
            if (s_approve_req) {
                s_approve_req = false;
                ESP_LOGI(LOG_TAG, "Bottle approved — dropping into bin");
                s_bin_confirmed   = false;
                s_bin_result_sent = false;
                conveyor_set_speed(s_cfg.speed_fast);
                conveyor_forward();
                drop_start_tick = xTaskGetTickCount();
                _set_state(BOTTLE_FSM_DROPPING);
                break;
            }
            if (s_reject_req) {
                s_reject_req = false;
                ESP_LOGI(LOG_TAG, "Bottle rejected - belt stays stopped, waiting for it to be taken");
                hold_start_tick = xTaskGetTickCount();
                host_link_send_event("hold", "\"why\":\"reject\"");
                _set_state(BOTTLE_FSM_HOLDING);
                break;
            }
            break;

        // ----------------------------------------------------------------
        case BOTTLE_FSM_DROPPING:
            // Ping the two bin sensors ourselves, every tick, rather than read
            // the sensor task's last sweep: a falling bottle is in a beam for
            // ~0.1 s, and a sweep that samples each sensor every few hundred ms
            // simply misses it. One hit is enough (see ultrasonic.c _bin_hit).
            if (ultrasonic_read_bin_fast()) {
                // The belt is NOT stopped here any more (A 5.13.1): it runs on
                // for BOTTLE_DROP_EXTRA_MS after the hit and is stopped by
                // _enter_idle() once CONFIRMING has waited that out. Stopping
                // the instant the beam broke could leave the bottle on the lip.
                s_drop_run_on   = true;
                s_drop_hit_tick = xTaskGetTickCount();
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
                if (pdTICKS_TO_MS(now - drop_start_tick) >= s_cfg.bin_timeout_ms) {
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
                while (pdTICKS_TO_MS(xTaskGetTickCount() - recheck_start) < s_cfg.bin_recheck_ms) {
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
            vTaskDelay(pdMS_TO_TICKS(s_cfg.settle_ms));
            if (s_drop_run_on) {
                // Belt still running from the hit: make the run-on a full
                // BOTTLE_DROP_EXTRA_MS even when the settle pause was shorter.
                uint32_t since_hit = pdTICKS_TO_MS(xTaskGetTickCount() - s_drop_hit_tick);
                if (since_hit < BOTTLE_DROP_EXTRA_MS) {
                    vTaskDelay(pdMS_TO_TICKS(BOTTLE_DROP_EXTRA_MS - since_hit));
                }
            }
            _enter_idle();
            break;

        // ----------------------------------------------------------------
        case BOTTLE_FSM_HOLDING:
            // The belt is stopped and the entrance sensor is deliberately NOT
            // read: a bottle that moved past it is still on the belt. Only
            // the kiosk can say the belt is empty (camera AI + entrance sensor).
            s_approve_req = false;
            s_reject_req  = false;
            if (s_clear_req) {
                s_clear_req = false;
                ESP_LOGI(LOG_TAG, "Belt cleared by the kiosk - back to idle");
                host_link_send_event("hold_cleared", "\"why\":\"clear\"");
                _enter_idle();
            } else if (pdTICKS_TO_MS(xTaskGetTickCount() - hold_start_tick) >= BOTTLE_HOLD_MAX_MS) {
                ESP_LOGW(LOG_TAG, "Hold limit reached with no clear - back to idle");
                host_link_send_event("hold_cleared", "\"why\":\"timeout\"");
                _enter_idle();
            }
            break;

        case BOTTLE_FSM_DATASET:
            break; // handled above; never reached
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

void bottle_fsm_clear(void)
{
    // Only meaningful while holding; anything else is a stale or stray command.
    if (s_state == BOTTLE_FSM_HOLDING) s_clear_req = true;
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
    case BOTTLE_FSM_HOLDING:     return "holding";
    case BOTTLE_FSM_DATASET:     return "dataset";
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
