// Guardrails for untrusted file inputs.
//
// These are not strict guarantees: browsers can still run out of memory on large
// inputs, but these caps let us fail fast with a user-visible error.

export const MAX_ZIP_BYTES = 200 * 1024 * 1024; // 200 MB

// Caps for individual uncompressed zip entries.
export const MAX_JSON_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_CSV_BYTES = 100 * 1024 * 1024; // 100 MB

// Parsed CSV shape limits.
export const MAX_ROWS = 1_000_000;
export const MAX_COLS = 1_000;

export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserFacingError";
  }
}

