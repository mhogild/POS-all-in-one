/**
 * `src/staff` barrel. Named exports only; each unit adds its own lines (U-A1: PIN + pepper).
 */
export {
  CURRENT_SCRYPT_PARAMS,
  PIN_BLOCKLIST,
  PIN_LENGTH,
  MAX_PIN_INPUT_LENGTH,
  PIN_SCHEME_VERSION,
  PinCredentialFormatError,
  PinHashingError,
  PinInputError,
  SCRYPT_MAXMEM,
  checkPinPolicy,
  decodePinCredential,
  encodePinCredential,
  hashNewPin,
  needsRehash,
  verifyPin,
  type NewPinInput,
  type NewPinResult,
  type PinCredential,
  type PinPolicyRefusal,
  type PinPolicyResult,
  type PinRole,
  type PinVerification,
  type ScryptParams,
  type VerifyPinInput,
} from './pin';
export {
  DevPepperInProductionError,
  PEPPER_KEY_BYTES,
  PepperConfigurationError,
  PepperVersionUnavailableError,
  createDevTestPepperPort,
  generateDevTestPepperKey,
  type DevTestPepperOptions,
  type PepperKey,
  type PepperPort,
} from './pepper';
// U-A2b: PIN attempts and escalating locks. `clearLock` is deliberately NOT exported until U-A5 adds
// its `staff.manage` gate (D-478); `rehashVerifiedPin` is internal to `verifyEmployeePin`.
export {
  ACCOUNT_CHANGED_SCHEMA_VERSION,
  FAILURES_PER_LOCK,
  LOCK_MINUTES,
  StaffAuthError,
  lockMinutesFor,
  verifyEmployeePin,
  type EmployeePinResult,
  type StaffAuthErrorCode,
  type VerifyEmployeePinInput,
} from './pin-attempts';
