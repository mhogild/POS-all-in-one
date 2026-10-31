/**
 * `src/staff` barrel. Named exports only; each unit adds its own lines (U-A1: PIN + pepper; S-U1b:
 * employees + errors; U-A2b: PIN attempts + locks).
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
// S-U1b: the in-process employee API (PLAN §3.1). `updateEmployee`/`deactivateEmployee` are ungated
// until U-A5 and must never be exposed through a route (D-107, D-478).
export {
  FIRST_NAME_MAX,
  SUR_NAME_MAX,
  createEmployee,
  deactivateEmployee,
  getEmployee,
  listEmployees,
  updateEmployee,
  type CreateEmployeeInput,
  type Employee,
  type EmployeeRole,
  type UpdateEmployeeInput,
} from './employees';
export { StaffError, type StaffErrorCode } from './errors';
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
// U-A2c: the per-register throttle's constants only. `reserveAttempt`, `settleAttempt` and
// the test-only reset are internal and NOT exported (source-scan test, D-535).
export {
  REGISTER_THROTTLE_DELAY_MS,
  REGISTER_THROTTLE_DURATION_MS,
  REGISTER_THROTTLE_FAILURES,
  REGISTER_THROTTLE_WINDOW_MS,
} from './register-throttle';
// U-A3: operator sessions (AUTH-DESIGN §3). `createOperatorSessionRegistryWithClock` is test-only and NOT
// exported (D-499 g). Throttled per register before any transaction or scrypt (`register-throttle.ts`, U-A2c).
// Exposure only through a reviewed route unit meeting PLAN-AUTH-UNITS §5 (D-499 (h) retired 2026-10-31, merge-queue row 35, D-582; D-499 (a)–(g) stay).
export {
  DEFAULT_IDLE_SECONDS,
  MAX_IDLE_SECONDS,
  MIN_IDLE_SECONDS,
  OperatorSessionError,
  SESSION_EVENT_SCHEMA_VERSION,
  attributionFrom,
  createOperatorSessionRegistry,
  endSessionsForEmployee,
  isOperatorContext,
  resolveOperator,
  signIn,
  signOut,
  sweepOperatorSessions,
  type EmployeeSessionEndReason,
  type OperatorContext,
  type OperatorRefusal,
  type OperatorResolution,
  type OperatorRole,
  type OperatorSessionErrorCode,
  type OperatorSessionRegistry,
  type ResolveOperatorInput,
  type SignInInput,
  type SignInResult,
  type SignedOutReason,
} from './session';
