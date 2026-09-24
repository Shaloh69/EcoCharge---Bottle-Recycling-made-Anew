#ifndef ULTRASONIC_H
#define ULTRASONIC_H

// ============================================================================
// EcoCharge — HC-SR04 Ultrasonic Distance Sensor Driver
//
// Three sensors:
//   ENTRANCE  — detects bottle placed at the belt entry
//   BIN_TOP   — detects bottle in upper region of collection bin
//   BIN_BOTTOM— detects bottle in lower region of collection bin
//
// Measurement is done by polling (10 µs TRIG pulse, measure ECHO width).
// Call ultrasonic_read_all() from the sensor task every SENSOR_SAMPLE_MS.
// ============================================================================

#include "esp_err.h"
#include <stdbool.h>

typedef struct {
    float entrance_cm;    // distance at entrance sensor (cm)
    float bin_top_cm;     // distance at bin top sensor (cm)
    float bin_bot_cm;     // distance at bin bottom sensor (cm)
} ultrasonic_data_t;

/**
 * Why a reading failed.
 *
 * Added 2026-09-17. All three sensors were returning exactly
 * ULTRASONIC_MAX_DISTANCE_CM, and the driver collapsed two completely
 * different faults into that one number — which is the same mistake as a log
 * line printing a default that reads like a measurement. The two cases point
 * in opposite directions:
 *
 *   NO_ECHO_START   ECHO never rose at all. The sensor is not firing or its
 *                   pulse is not reaching the pin: no 5 V, no common ground,
 *                   TRIG not connected, or an ECHO divider whose output sits
 *                   below the ESP32's ~2.48 V logic-high threshold (a 1k/2k
 *                   divider fitted backwards gives 1.67 V and does exactly
 *                   this).
 *   STUCK_HIGH      ECHO rose but never fell within the timeout, or was
 *                   already high before the trigger. That is a shorted or
 *                   mis-wired ECHO line, not a supply problem.
 *
 * Telling them apart from a log line saves taking a meter to the wrong half
 * of the circuit.
 */
typedef enum {
    ULTRASONIC_OK = 0,
    ULTRASONIC_NO_ECHO_START,
    ULTRASONIC_STUCK_HIGH,
    ULTRASONIC_HIGH_BEFORE_TRIG,
    // Added A 5.8.0: the sensor answered, but with its own no-echo pulse -
    // nothing within ~5 m. A working sensor aimed at open space, not a fault
    // in the wiring. Appended last so the earlier values keep their numbers.
    ULTRASONIC_OUT_OF_RANGE,
} ultrasonic_fault_t;

typedef struct {
    ultrasonic_fault_t entrance;
    ultrasonic_fault_t bin_top;
    ultrasonic_fault_t bin_bot;
    // How many of ULTRASONIC_IDLE_SAMPLES reads found ECHO high while NOTHING
    // was triggered. This is the test that says whether the line is connected
    // at all, which no distance reading can:
    //   0            driven LOW - the sensor is powered and holding the line,
    //                so the fault is downstream (TRIG, or the sensor itself)
    //   all samples  driven HIGH - shorted or mis-wired ECHO
    //   anything between  FLOATING - nothing is driving the pin, so the sensor
    //                is unpowered or the ECHO wire is not connected. GPIO34/35
    //                are input-only with no internal pull, so a disconnected
    //                line reads as noise rather than a steady level.
    int entrance_idle_high;
    int bin_top_idle_high;
    int bin_bot_idle_high;
} ultrasonic_faults_t;

#define ULTRASONIC_IDLE_SAMPLES 20

/** Fault state of the most recent sweep. */
ultrasonic_faults_t ultrasonic_get_faults(void);

/** Short, stable name for a fault, for logs and telemetry. */
const char *ultrasonic_fault_str(ultrasonic_fault_t f);

/** True when any sensor failed to produce a usable echo on the last sweep. */
bool ultrasonic_any_fault(void);

/**
 * @brief Configure TRIG/ECHO GPIO pins for all three sensors.
 * @return ESP_OK on success.
 */
esp_err_t ultrasonic_init(void);

/**
 * @brief Read all three sensors and update internal state.
 *        Call from sensor_task on every sample tick.
 */
void ultrasonic_read_all(void);

/**
 * @brief Get the latest readings (filled by ultrasonic_read_all).
 */
ultrasonic_data_t ultrasonic_get(void);

/**
 * @brief Return true if a bottle is present at the entrance.
 */
bool ultrasonic_bottle_at_entrance(void);

/**
 * @brief Return true if a bottle is detected in the bin
 *        (either top OR bottom sensor triggered).
 */
bool ultrasonic_bottle_in_bin(void);

/**
 * @brief Read ONLY the two bin sensors, back to back, and return true if
 *        either one sees something nearer than its calibrated empty distance.
 *        For the drop window: a falling bottle crosses a beam in ~0.1 s, far
 *        shorter than a full sweep, so it is watched with this at ~20 Hz.
 */
bool ultrasonic_read_bin_fast(void);

#endif // ULTRASONIC_H
