#pragma once

#include <stdbool.h>
#include <stdint.h>

/* Tick arithmetic helper for the simulator's missed-deadline check. Uses
 * unsigned subtraction so tick wrap-around is handled the same way as
 * FreeRTOS tick comparisons. */
bool sim_deadline_missed(uint32_t after_tick, uint32_t expected_tick,
                         uint32_t tolerance_ticks);
