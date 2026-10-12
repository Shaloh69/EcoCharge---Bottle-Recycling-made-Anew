#ifndef BOTTLE_FSM_H
#define BOTTLE_FSM_H

// ============================================================================
// EcoCharge — Bottle Handling State Machine
//
// States:
//   IDLE        — No bottle. Conveyor stopped. Watching entrance sensor.
//   SCANNING    — Bottle detected. Conveyor slow. Auto-nudging every
//                 BOTTLE_SCAN_INTERVAL_MS so the kiosk camera gets fresh angles.
//                 Kiosk sends approve_bottle or reject_bottle command.
//   DROPPING    — AI approved. Conveyor fast-forward. Watching bin sensors.
//   CONFIRMING  — Conveyor stopped at bin. Waiting for bin sensor within
//                 BOTTLE_BIN_TIMEOUT_MS. Reports bottle_in_bin via telemetry.
//   REJECTING   — AI rejected. Conveyor reverse at medium speed until the
//                 entrance sensor clears (bottle exits). Then back to IDLE.
// ============================================================================

#include <stdbool.h>
#include <stdint.h>

typedef enum {
    BOTTLE_FSM_IDLE = 0,
    BOTTLE_FSM_SCANNING,
    BOTTLE_FSM_DROPPING,
    BOTTLE_FSM_CONFIRMING,
    BOTTLE_FSM_REJECTING,
    BOTTLE_FSM_DATASET,   // dataset gathering: belt runs on a lease, FSM ignores bottles
} bottle_fsm_state_t;

/**
 * Conveyor timings and speeds the admin console can change at run time (A 5.12.0).
 * The compile-time defaults in config.h apply until the server pushes a set,
 * which it does on every change and on every boot event. Every field is clamped
 * to the range in bottle_fsm.c, so a bad value from the server cannot stall the
 * belt or run it forever.
 */
typedef struct {
    uint16_t scan_interval_ms;   // between nudges while scanning
    uint16_t nudge_ms;           // forward pulse per nudge
    uint16_t scan_timeout_s;     // give up waiting for a verdict and eject
    uint16_t bin_timeout_ms;     // wait for the bin sensors after an approve
    uint16_t bin_recheck_ms;     // extra re-check if that wait found nothing
    uint16_t reject_timeout_ms;  // longest reverse when ejecting a bottle
    uint16_t settle_ms;          // pause after the verdict before idle
    uint8_t  speed_scan;         // % while scanning / nudging
    uint8_t  speed_fast;         // % while dropping into the bin
    uint8_t  speed_reverse;      // % while ejecting
    uint8_t  speed_dataset;      // % in dataset gathering
} conveyor_cfg_t;

void bottle_fsm_get_config(conveyor_cfg_t *out);
/** Clamps in place; returns true if any field had to be changed. */
bool bottle_fsm_set_config(conveyor_cfg_t *in);

/**
 * Dataset gathering. on=true starts the belt running forward and renews a lease
 * of lease_s seconds; the server renews it about every 45 s. If the renewal
 * stops (server, bridge or USB down) the belt stops by itself and the FSM
 * returns to idle - a belt must never run unattended just because a message
 * stopped arriving. Safe to call from any task: the FSM task does the motor work.
 */
void bottle_fsm_dataset(bool on, uint32_t lease_s);
bool bottle_fsm_dataset_active(void);

/**
 * @brief Start the bottle FSM FreeRTOS task.
 *        Call once from app_main after ultrasonic_init().
 */
void bottle_fsm_start(void);

/**
 * @brief Called by api_client when an approve_bottle command arrives.
 */
void bottle_fsm_approve(void);

/**
 * @brief Called by api_client when a reject_bottle command arrives.
 */
void bottle_fsm_reject(void);

/**
 * @brief Return the current FSM state (for telemetry reporting).
 */
bottle_fsm_state_t bottle_fsm_get_state(void);

/**
 * @brief Return human-readable state string for telemetry JSON.
 */
const char *bottle_fsm_state_str(void);

/**
 * @brief Return true if a bin confirmation has been received since the
 *        last IDLE transition. Cleared automatically on next IDLE entry.
 */
bool bottle_fsm_bin_confirmed(void);

/**
 * @brief Return true if SCANNING hit BOTTLE_SCAN_TIMEOUT_MS without an
 *        approve/reject command (browser crash, AI down, no active
 *        session). Stays true through the IDLE period that follows (so
 *        telemetry has time to report it) — cleared when the next scan
 *        actually starts, same convention as bottle_fsm_bin_confirmed().
 */
bool bottle_fsm_scan_timed_out(void);

#endif // BOTTLE_FSM_H
