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
// U-A3: operator sessions (AUTH-DESIGN §3). `createOperatorSessionRegistryWithClock` is test-only and NOT
// exported (D-499 g). No route, IPC, UI or CLI may expose `signIn` before the §2.2 throttle (D-499 h).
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
// U-A4a: manager authorisation (AUTH-DESIGN §4). `authoriseActionAt` is test-only and NOT exported (D-499 g).
// No route, IPC, UI or CLI may expose corrections before U-A5 is merged (D-478), nor this before §2.2 (D-499 h).
export {
  authoriseAction,
  type AuthoriseActionDeps,
  type AuthoriseActionInput,
  type AuthoriseActionResult,
} from './authority';
export {
  AUTHORITY_ACTIONS,
  AUTHORITY_GRANT_TTL_MS,
  isIssuedAuthorityGrant,
  type AuthorityAction,
  type AuthorityBind,
  type AuthorityGrant,
} from '../core/authority';
