'use strict';

/*
 * Firmware command allowlist for the v1 ClawCopter bridge.
 *
 * Only read-only commands registered by firmware/main/openclaw_adapter.c may
 * cross this bridge. There are intentionally no motion, arming, motor,
 * calibration, or firmware-update entries. Extend this list only alongside a
 * reviewed firmware command and a new contract revision.
 */
const ACTION_TO_COMMAND = Object.freeze({
  info: 'device.info',
  status: 'device.status',
  wifi: 'wifi.status',
  diagnostics: 'clawcopter.diagnostics',
  estimator: 'clawcopter.estimator',
});

const FIRMWARE_COMMAND_ALLOWLIST = Object.freeze({
  'device.info': Object.freeze({ action: 'info', readOnly: true }),
  'device.status': Object.freeze({ action: 'status', readOnly: true }),
  'wifi.status': Object.freeze({ action: 'wifi', readOnly: true }),
  'clawcopter.diagnostics': Object.freeze({ action: 'diagnostics', readOnly: true }),
  'clawcopter.estimator': Object.freeze({ action: 'estimator', readOnly: true }),
});

function isAllowedCommand(command) {
  return typeof command === 'string' && Object.prototype.hasOwnProperty.call(FIRMWARE_COMMAND_ALLOWLIST, command);
}

function commandForAction(action) {
  return typeof action === 'string' && Object.prototype.hasOwnProperty.call(ACTION_TO_COMMAND, action)
    ? ACTION_TO_COMMAND[action]
    : null;
}

module.exports = {
  ACTION_TO_COMMAND,
  FIRMWARE_COMMAND_ALLOWLIST,
  isAllowedCommand,
  commandForAction,
};
