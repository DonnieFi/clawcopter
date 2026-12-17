idf_component_register(
    SRCS
        "app_main.c"
        "app_nvs.c"
        "app_settings.c"
        "gateway_recovery.c"
        "wifi_manager.c"
        "wifi_recovery.c"
        "clawcopter_sim.c"
        "sim_deadline.c"
        "openclaw_adapter.c"
    INCLUDE_DIRS "."
    PRIV_INCLUDE_DIRS
        "${CLAWCOPTER_PRIVATE_SETTINGS_DIR}"
    LDFRAGMENTS "linker_fragment.lf"
    PRIV_REQUIRES heap
    REQUIRES
        crazyflie
        platform
        esp-openclaw-node
        esp_app_format
        esp_driver_gpio
        esp_driver_ledc
        esp_driver_spi
        esp_event
        esp_lcd
        esp_netif
        esp_timer
        esp_wifi
        espressif__cjson
        nvs_flash
        mbedtls
)

if(CONFIG_CLAWCOPTER_SCREEN)
    if(NOT EXISTS "${CMAKE_CURRENT_LIST_DIR}/screen.c")
        message(FATAL_ERROR
            "CONFIG_CLAWCOPTER_SCREEN=y requires firmware/main/screen.c "
            "(and screen.h), which are owned by the screen integration worker.")
    endif()
    target_sources(${COMPONENT_LIB} PRIVATE "screen.c")
endif()
