// Host-side tests for include/json_lite.h. Plain C; no ESP-IDF, no PlatformIO.
//
//   gcc -Wall -Wextra -Werror -I../../include test_json_lite.c -o test_json_lite && ./test_json_lite
//
// The command lines below are exactly what ops/kiosk_bridge.py puts on the wire
// (json.dumps with separators (",", ":")), plus the awkward cases the old
// readers got wrong.
#include <assert.h>
#include <stdio.h>
#include <string.h>

#include "json_lite.h"

static int checks = 0;
#define CHECK(c) do { checks++; if (!(c)) { printf("FAILED line %d: %s\n", __LINE__, #c); return 1; } } while (0)

int main(void)
{
    int v = -999;

    // ---- the real commands ---------------------------------------------------
    const char *act = "{\"cmd\":\"activate_port\",\"port\":3,\"duration\":600}";
    CHECK(jl_str_is(act, "cmd", "activate_port"));
    CHECK(!jl_str_is(act, "cmd", "deactivate_port"));
    CHECK(jl_int(act, "port", &v) && v == 3);
    CHECK(jl_int(act, "duration", &v) && v == 600);

    const char *cfg = "{\"cmd\":\"set_conveyor_config\",\"scan_ms\":2000,\"nudge_ms\":300,"
                      "\"scan_timeout_s\":60,\"bin_ms\":8000,\"recheck_ms\":4000,\"reject_ms\":10000,"
                      "\"settle_ms\":1000,\"spd_scan\":100,\"spd_fast\":100,\"spd_rev\":100,\"spd_ds\":60}";
    CHECK(jl_str_is(cfg, "cmd", "set_conveyor_config"));
    CHECK(jl_int(cfg, "scan_ms", &v) && v == 2000);          // not confused with scan_timeout_s
    CHECK(jl_int(cfg, "scan_timeout_s", &v) && v == 60);
    CHECK(jl_int(cfg, "spd_ds", &v) && v == 60);
    CHECK(!jl_int(cfg, "scan", &v));                          // a prefix of a key is not a key

    const char *ds = "{\"cmd\":\"dataset_mode\",\"on\":1,\"lease_s\":120}";
    CHECK(jl_str_is(ds, "cmd", "dataset_mode"));
    CHECK(jl_int(ds, "on", &v) && v == 1);
    CHECK(jl_int(ds, "lease_s", &v) && v == 120);

    // ---- the old readers' weaknesses -------------------------------------------
    // 1. a command that only STARTS with the wanted word is a different command
    CHECK(!jl_str_is("{\"cmd\":\"ping_pong\"}", "cmd", "ping"));
    CHECK(jl_str_is("{\"cmd\":\"ping\"}", "cmd", "ping"));
    CHECK(!jl_str_is("{\"cmd\":\"approve_bottle_now\"}", "cmd", "approve_bottle"));

    // 2. a key's name appearing as a VALUE is not the key
    CHECK(jl_int("{\"cmd\":\"port\",\"port\":4}", "port", &v) && v == 4);
    CHECK(jl_str_is("{\"x\":\"cmd\",\"cmd\":\"ping\"}", "cmd", "ping"));

    // 3. a non-number is not silently 0
    v = -999;
    CHECK(!jl_int("{\"port\":\"abc\"}", "port", &v) && v == -999);
    CHECK(!jl_int("{\"port\":}", "port", &v));
    CHECK(!jl_int("{\"port\":null}", "port", &v));

    // 4. a non-string is not a string
    CHECK(!jl_str_is("{\"cmd\":5}", "cmd", "5"));
    CHECK(!jl_str_is("{\"cmd\":5,\"x\":\"approve_bottle\"}", "cmd", "approve_bottle"));

    // ---- edges --------------------------------------------------------------------
    CHECK(!jl_int("", "port", &v));
    CHECK(!jl_int("{}", "port", &v));
    CHECK(!jl_str_is("", "cmd", "ping"));
    CHECK(jl_int("{ \"port\" : 7 }", "port", &v) && v == 7);  // spaces are allowed
    CHECK(jl_int("{\"port\":-1}", "port", &v) && v == -1);
    CHECK(!jl_int("{\"port\":1}", "a_key_name_that_is_far_too_long_for_the_forty_byte_pattern_buffer", &v));

    // a line at the board's length limit (320 bytes) is read without overrunning
    char big[320];
    memset(big, 'x', sizeof(big) - 1);
    big[sizeof(big) - 1] = '\0';
    memcpy(big, "{\"cmd\":\"ping\",\"pad\":\"", 21);
    CHECK(jl_str_is(big, "cmd", "ping"));
    CHECK(!jl_int(big, "pad", &v));

    printf("json_lite: %d checks passed\n", checks);
    return 0;
}
