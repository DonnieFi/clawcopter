cmake_minimum_required(VERSION 3.16)

set(__PROJECT_GROUP_LINK_COMPONENTS ON)

set(ESP_DRONE_DIR "${CMAKE_CURRENT_LIST_DIR}/../../esp-drone")
set(CLAWCOPTER_NODE_DIR "${CMAKE_CURRENT_LIST_DIR}/../../clawcopter-node")

if(NOT EXISTS "${ESP_DRONE_DIR}/components/core/crazyflie/CMakeLists.txt")
    message(FATAL_ERROR "Sibling esp-drone checkout is required at ${ESP_DRONE_DIR}")
endif()
if(NOT EXISTS "${CLAWCOPTER_NODE_DIR}/components/esp-openclaw-node/CMakeLists.txt")
    message(FATAL_ERROR "Sibling clawcopter-node checkout is required at ${CLAWCOPTER_NODE_DIR}")
endif()

list(APPEND EXTRA_COMPONENT_DIRS
     "${ESP_DRONE_DIR}/components/core/crazyflie"
     "${ESP_DRONE_DIR}/components/config"
     "${ESP_DRONE_DIR}/components/platform"
     "${ESP_DRONE_DIR}/components/drivers/deck"
     "${ESP_DRONE_DIR}/components/drivers/general/adc"
     "${ESP_DRONE_DIR}/components/drivers/general/buzzer"
     "${ESP_DRONE_DIR}/components/drivers/general/led"
     "${ESP_DRONE_DIR}/components/drivers/general/motors"
     "${ESP_DRONE_DIR}/components/drivers/general/wifi"
     "${ESP_DRONE_DIR}/components/drivers/i2c_bus"
     "${ESP_DRONE_DIR}/components/drivers/i2c_devices/eeprom"
     "${ESP_DRONE_DIR}/components/drivers/i2c_devices/hmc5883l"
     "${ESP_DRONE_DIR}/components/drivers/i2c_devices/mpu6050"
     "${ESP_DRONE_DIR}/components/drivers/i2c_devices/ms5611"
     "${ESP_DRONE_DIR}/components/drivers/i2c_devices/vl53l0"
     "${ESP_DRONE_DIR}/components/drivers/i2c_devices/vl53l1"
     "${ESP_DRONE_DIR}/components/drivers/spi_devices/pmw3901"
     "${ESP_DRONE_DIR}/components/lib/dsp_lib"
     "${CLAWCOPTER_NODE_DIR}/components/esp-openclaw-node")

# Wi-Fi credentials and Gateway auth are supplied by an untracked, external
# settings.h. Never commit real credentials into this repository.
set(CLAWCOPTER_PRIVATE_SETTINGS_DIR "${CMAKE_CURRENT_LIST_DIR}/private"
    CACHE PATH "Directory containing the private settings.h for this build")
if(NOT EXISTS "${CLAWCOPTER_PRIVATE_SETTINGS_DIR}/settings.h")
    message(FATAL_ERROR
        "Missing ${CLAWCOPTER_PRIVATE_SETTINGS_DIR}/settings.h. Copy "
        "${CMAKE_CURRENT_LIST_DIR}/settings.example.h to a private location and "
        "pass -DCLAWCOPTER_PRIVATE_SETTINGS_DIR=<dir>. Do not commit credentials.")
endif()
set(CLAWCOPTER_PRIVATE_SETTINGS_DIR "${CLAWCOPTER_PRIVATE_SETTINGS_DIR}"
    CACHE PATH "Directory containing the private settings.h for this build" FORCE)

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(clawcopter)

if(NOT ((IDF_VERSION_MAJOR EQUAL 5) AND (IDF_VERSION_MINOR EQUAL 5) AND
        (IDF_VERSION_PATCH EQUAL 7)))
    message(FATAL_ERROR
        "ClawCopter firmware is pinned to ESP-IDF v5.5.7; detected "
        "${IDF_VERSION_MAJOR}.${IDF_VERSION_MINOR}.${IDF_VERSION_PATCH}")
endif()
