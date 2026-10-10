/**
 * `src/staff` barrel. Named exports only; each unit adds its own lines (U-A1: PIN + pepper).
 */
export {
  CURRENT_SCRYPT_PARAMS,
  PIN_BLOCKLIST,
  PIN_LENGTH,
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
