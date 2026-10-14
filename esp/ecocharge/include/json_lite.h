#ifndef JSON_LITE_H
#define JSON_LITE_H

// ============================================================================
// EcoCharge - the board's tiny JSON field readers (pure C, no ESP-IDF).
//
// Deliberately not a JSON parser: the command set is a handful of verbs with a
// few integer arguments, produced by one known sender (ops/kiosk_bridge.py),
// and pulling in cJSON to read `"port":3` would cost more than it explains.
// They live in a header of their own so a PC can compile and test them
// (test/host/test_json_lite.c); host_link.c includes this file.
//
// Moved out of host_link.c 2026-10-14, and tightened in the move. The old
// versions (a) matched a command that merely STARTED with the wanted word
// ("ping_pong" counted as "ping"), (b) could mistake a key's name appearing as
// a VALUE for the key, and (c) read "0" from a field that was not a number.
// Every command the bridge really sends is exact, so nothing was broken; this
// closes the door on the day a longer command name is added.
// ============================================================================

#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/**
 * Pointer to the first character of the VALUE of `key`, or NULL.
 * A match counts only if the key's closing quote is followed (spaces allowed)
 * by ':' - so `"cmd":"port","port":1` finds the real key, not the value.
 */
static inline const char *jl_value(const char *json, const char *key)
{
    char pat[40];
    int n = snprintf(pat, sizeof(pat), "\"%s\"", key);

    if (n <= 0 || n >= (int)sizeof(pat)) return NULL;
    const char *p = json;

    while ((p = strstr(p, pat)) != NULL) {
        const char *q = p + n;

        while (*q == ' ') q++;
        if (*q == ':') {
            q++;
            while (*q == ' ') q++;
            return q;
        }
        p++;   // that match was a string value, not a key: keep looking
    }
    return NULL;
}

/** Read an integer field. False if the key is missing or its value is not a number. */
static inline bool jl_int(const char *json, const char *key, int *out)
{
    const char *v = jl_value(json, key);
    char *end;

    if (!v) return false;
    long x = strtol(v, &end, 10);
    if (end == v) return false;
    *out = (int)x;
    return true;
}

/** True if `key` is a string whose value is EXACTLY `want`. */
static inline bool jl_str_is(const char *json, const char *key, const char *want)
{
    const char *v = jl_value(json, key);

    if (!v || *v != '"') return false;
    size_t n = strlen(want);

    return strncmp(v + 1, want, n) == 0 && v[1 + n] == '"';
}

#endif // JSON_LITE_H
