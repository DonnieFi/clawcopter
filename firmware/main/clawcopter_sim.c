#include <math.h>
#include <string.h>

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_log.h"
#include "esp_timer.h"

#include "commander.h"
#include "sensfusion6.h"
#include "clawcopter_sim.h"

static const char *TAG = "clawcopter_sim";

#define SIM_RATE_HZ 500
#define SIM_PERIOD_MS (1000 / SIM_RATE_HZ)
#define SIM_DT_S (1.0f / (float)SIM_RATE_HZ)

static portMUX_TYPE s_lock = portMUX_INITIALIZER_UNLOCKED;
static clawcopter_sim_state_t s_state = {
    .flight_phase = "ground",
};

static const char *altitude_phase(float t, float *altitude_m)
{
    /* Deterministic 24 s synthetic profile: ground, takeoff, hover, land. */
    const float cycle = fmodf(t, 24.0f);
    if (cycle < 2.0f) {
        *altitude_m = 0.0f;
        return "ground";
    }
    if (cycle < 6.0f) {
        *altitude_m = 1.2f * ((cycle - 2.0f) / 4.0f);
        return "takeoff";
    }
    if (cycle < 16.0f) {
        *altitude_m = 1.2f;
        return "hover";
    }
    if (cycle < 20.0f) {
        *altitude_m = 1.2f * (1.0f - ((cycle - 16.0f) / 4.0f));
        return "land";
    }
    *altitude_m = 0.0f;
    return "ground";
}

static void sim_task(void *arg)
{
    (void)arg;

    sensfusion6Init();

    TickType_t last_wake = xTaskGetTickCount();
    uint32_t sample = 0;
    uint32_t missed = 0;
    int64_t start_us = esp_timer_get_time();

    for (;;) {
        const int64_t now_us = esp_timer_get_time();
        const float t = (float)(now_us - start_us) / 1000000.0f;

        /* Synthetic IMU: level gravity plus a bounded yaw-rate sweep. The
         * ESP-Drone Mahony filter integrates these inputs itself. */
        const float gyro_z_dps = 25.0f * sinf(2.0f * (float)M_PI * t / 16.0f);
        const float gyro_x_dps = 0.0f;
        const float gyro_y_dps = 0.0f;
        const float acc_x_g = 0.0f;
        const float acc_y_g = 0.0f;
        const float acc_z_g = 1.0f;

        sensfusion6UpdateQ(gyro_x_dps, gyro_y_dps, gyro_z_dps,
                           acc_x_g, acc_y_g, acc_z_g, SIM_DT_S);

        float roll = 0.0f;
        float pitch = 0.0f;
        float yaw = 0.0f;
        sensfusion6GetEulerRPY(&roll, &pitch, &yaw);

        const bool commander_ready = commanderTest();
        if (commander_ready && (sample % 10U) == 0U) {
            /* Feed the real ESP-Drone commander with an inactive/level
             * setpoint. Portable-safe mode has no stabilizer or motor path. */
            setpoint_t setpoint;
            memset(&setpoint, 0, sizeof(setpoint));
            commanderSetSetpoint(&setpoint, COMMANDER_PRIORITY_CRTP);
        }

        float altitude_m = 0.0f;
        const char *phase = altitude_phase(t, &altitude_m);
        const uint32_t sim_time_ms = (uint32_t)(t * 1000.0f);

        taskENTER_CRITICAL(&s_lock);
        s_state.estimator_ready = sensfusion6Test();
        s_state.commander_ready = commander_ready;
        s_state.yaw_deg = yaw;
        s_state.roll_deg = roll;
        s_state.pitch_deg = pitch;
        s_state.altitude_m = altitude_m;
        s_state.synthetic_gyro_z_dps = gyro_z_dps;
        s_state.synthetic_acc_z_g = acc_z_g;
        s_state.samples = sample + 1U;
        s_state.missed_deadlines = missed;
        s_state.sim_time_ms = sim_time_ms;
        s_state.flight_phase = phase;
        taskEXIT_CRITICAL(&s_lock);

        sample++;

        const TickType_t expected_wake =
            last_wake + pdMS_TO_TICKS(SIM_PERIOD_MS);
        vTaskDelayUntil(&last_wake, pdMS_TO_TICKS(SIM_PERIOD_MS));
        const TickType_t after = xTaskGetTickCount();
        /* Measure lateness against the intended deadline, not the length of
         * the delay call (which is normally just one period). Subtract the
         * pre-call deadline so vTaskDelayUntil's overrun clamping does not
         * hide a missed period. */
        if ((after - expected_wake) > pdMS_TO_TICKS(4)) {
            missed++;
        }

        if ((sample % (SIM_RATE_HZ * 5U)) == 0U) {
            ESP_LOGI(TAG, "sim t=%lums phase=%s alt=%.3fm yaw=%.3fdeg samples=%lu missed=%lu",
                     (unsigned long)sim_time_ms, phase, altitude_m, yaw,
                     (unsigned long)sample, (unsigned long)missed);
        }
    }
}

void clawcopter_sim_start(void)
{
    BaseType_t created = xTaskCreate(
        sim_task, "clawcopter_sim",
        CONFIG_CLAWCOPTER_SIM_TASK_STACK_SIZE, NULL,
        CONFIG_CLAWCOPTER_SIM_TASK_PRIORITY, NULL);
    if (created != pdPASS) {
        ESP_LOGE(TAG, "failed to create simulator task");
    }
}

void clawcopter_sim_get_state(clawcopter_sim_state_t *out)
{
    if (out == NULL) {
        return;
    }
    taskENTER_CRITICAL(&s_lock);
    *out = s_state;
    taskEXIT_CRITICAL(&s_lock);
}

float clawcopter_sim_get_yaw(void)
{
    float yaw;
    taskENTER_CRITICAL(&s_lock);
    yaw = s_state.yaw_deg;
    taskEXIT_CRITICAL(&s_lock);
    return yaw;
}
