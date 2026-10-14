# Host-side tests (run on a PC, not on the board)

Plain C, no ESP-IDF. Only code that has no hardware in it can be tested here.

```
gcc -Wall -Wextra -Werror -I../../include test_json_lite.c -o test_json_lite
./test_json_lite        # prints: json_lite: 30 checks passed
```

`test_json_lite.c` covers `include/json_lite.h`, the board's command-field
readers (see the header for why they exist and what they fixed).
