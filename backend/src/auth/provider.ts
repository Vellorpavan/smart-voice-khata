export interface AuthIdentity {
  provider: "google" | "dev";
  /** Stable provider-side subject. */
  subject: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
}

export interface AuthProvider {
  readonly id: "google" | "dev";
  buildAuthorizationUrl(input: { state: string; codeChallenge: string }): string;
  exchange(input: { code: string; codeVerifier: string }): Promise<AuthIdentity>;
}
