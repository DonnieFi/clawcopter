#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

#include "sim_deadline.h"

static int failures;

static void expect(bool condition, const char *what)
{
    if (!condition) {
        fprintf(stderr, "FAIL: %s\n", what);
        failures++;
    }
}

int main(void)
{
    const uint32_t tolerance = 4;
    expect(!sim_deadline_missed(100, 100, tolerance), "on-time wake not missed");
    expect(!sim_deadline_missed(104, 100, tolerance), "tolerance boundary not missed");
    expect(sim_deadline_missed(105, 100, tolerance), "late wake counted");
    expect(!sim_deadline_missed(2, 0xFFFFFFFEu, tolerance),
           "tick wrap within tolerance not missed");
    expect(sim_deadline_missed(3, 0xFFFFFFFEu, tolerance),
           "tick wrap beyond tolerance counted");
    expect(!sim_deadline_missed(0, 0, tolerance), "exact wrapped tick not missed");

    if (failures != 0) {
        fprintf(stderr, "%d simulator deadline test failure(s)\n", failures);
        return 1;
    }
    printf("test_sim_deadline: PASS\n");
    return 0;
}
