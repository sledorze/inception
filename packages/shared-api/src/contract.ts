// Auth contract keys — safe to import in Node (e2e, tests) and browsers.
export const TOKEN_KEY = 'auth_token'
export const TENANT_ID_KEY = 'tenant_id'
export const AUTH_HEADER = 'Authorization'
export const TENANT_HEADER = 'X-Tenant-Id'

// LLM fake-mode trigger — the seed phrase that causes RecordReplayLlmProvider (fake mode)
// to return a clarify tool call instead of a plain reply. Import here in e2e rather than
// from the adapter, so test files do not cross the host adapter boundary.
export const FAKE_CLARIFY_TRIGGER = 'help me'

// SYNTHETIC VIOLATION: shared-api must not import @app/host (purePackage rule).

// SYNTHETIC VIOLATION: shared-api → host violates purePackage rule.
