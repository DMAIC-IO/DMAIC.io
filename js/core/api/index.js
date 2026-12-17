/**
 * D.Mike — API-Schicht, Barrel (index.js)
 *
 * Der einzige Einstieg für alles außerhalb von `core/api/`. Wer hier
 * importiert, bekommt die Laufzeit und die Einwilligungs-Helfer für die
 * Einstellungen — nicht die Innereien.
 */
export { createApiRuntime } from './api-runtime.js';
export { CONTRACT_VERSION, ERRORS } from './api-contract.js';
export { createConsentGate, readConsent, revokeConsent, grantConsent, CONSENT_PATH } from './api-consent.js';
export { API_REGISTRY, API_COVERAGE } from './api-registry.generated.js';
