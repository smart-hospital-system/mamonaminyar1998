export type LicenseSecretResolutionOptions = {
  envSecret?: string | null;
  storedSecret?: string | null;
  createSecret: () => string;
  /**
   * Persist the new secret and return the canonical stored value.
   * Returning the canonical value makes concurrent first-startup safe.
   */
  persistSecret: (secret: string) => string;
};

/**
 * Resolve a signing key without ever substituting a source-controlled default.
 *
 * A missing key is generated once and must be persisted before it can be used.
 * A failed write is a hard failure: using a public fallback would make licence
 * signatures forgeable by anyone who can read the application source.
 */
export function resolveLicenseSecret(options: LicenseSecretResolutionOptions): string {
  const configured = options.envSecret?.trim();
  if (configured) {
    if (configured.length < 32) {
      throw new Error("Configured license signing secret is too short; use at least 32 characters.");
    }
    return configured;
  }

  if (options.storedSecret !== null && options.storedSecret !== undefined) {
    const stored = options.storedSecret.trim();
    if (stored.length < 32) {
      throw new Error("Stored license signing secret is invalid; restore it or configure AYBEK_LICENSE_SECRET.");
    }
    return stored;
  }

  const fresh = options.createSecret();
  if (typeof fresh !== "string" || fresh.length < 32) {
    throw new Error("Generated license signing secret is invalid.");
  }

  try {
    const canonical = options.persistSecret(fresh);
    if (typeof canonical !== "string" || canonical.trim().length < 32) {
      throw new Error("Persistence did not return a valid stored key.");
    }
    return canonical.trim();
  } catch {
    throw new Error(
      "License secret could not be persisted. Configure AYBEK_LICENSE_SECRET or make the installation data directory writable.",
    );
  }
}
