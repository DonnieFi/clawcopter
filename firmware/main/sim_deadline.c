#include "sim_deadline.h"

bool sim_deadline_missed(uint32_t after_tick, uint32_t expected_tick,
                         uint32_t tolerance_ticks)
{
    return (after_tick - expected_tick) > tolerance_ticks;
}
