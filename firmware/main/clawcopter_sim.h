#pragma once

#include <stdbool.h>
#include <stdint.h>

typedef struct {
    bool estimator_ready;
    bool commander_ready;
    float yaw_deg;
    float roll_deg;
    float pitch_deg;
    float altitude_m;
    float synthetic_gyro_z_dps;
    float synthetic_acc_z_g;
    uint32_t samples;
    uint32_t missed_deadlines;
    uint32_t sim_time_ms;
    const char *flight_phase;
} clawcopter_sim_state_t;

/* Start the deterministic synthetic sensor feed through ESP-Drone's real
 * sensfusion6 estimator. No motors, sensors, or radio transport are touched. */
void clawcopter_sim_start(void);

void clawcopter_sim_get_state(clawcopter_sim_state_t *out);
float clawcopter_sim_get_yaw(void);
