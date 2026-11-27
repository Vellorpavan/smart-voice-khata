import { createRemoteJWKSet, jwtVerify } from "jose";
import type { AuthIdentity, AuthProvider } from "./provider";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

interface GoogleTokenResponse {
  id_token?: string;
  access_token?: string;
  error?: string;
  error_description?: string;
}

/**
 * Google OpenID Connect authorization-code flow with PKCE.
 * Not exercised without real client credentials; see STATE.md D03.
 */
export class GoogleAuthProvider implements AuthProvider {
  readonly id = "google" as const;

  constructor(
    private readonly options: {
      clientId: string;
      clientSecret: string;
      redirectUri: string;
    },
  ) {}

  buildAuthorizationUrl(input: { state: string; codeChallenge: string }): string {
    const url = new URL(GOOGLE_AUTH_URL);
    url.searchParams.set("client_id", this.options.clientId);
    url.searchParams.set("redirect_uri", this.options.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", input.state);
    url.searchParams.set("code_challenge", input.codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "select_account");
    return url.toString();
  }

  async exchange(input: { code: string; codeVerifier: string }): Promise<AuthIdentity> {
    const response = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: input.code,
        client_id: this.options.clientId,
        client_secret: this.options.clientSecret,
        redirect_uri: this.options.redirectUri,
        grant_type: "authorization_code",
        code_verifier: input.codeVerifier,
      }),
    });

    const body = (await response.json()) as GoogleTokenResponse;
    if (!response.ok || !body.id_token) {
      throw new Error(
        `Google token exchange failed: ${body.error ?? response.status} ${body.error_description ?? ""}`.trim(),
      );
    }

    const { payload } = await jwtVerify(body.id_token, GOOGLE_JWKS, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: this.options.clientId,
    });

    if (typeof payload.sub !== "string" || typeof payload.email !== "string") {
      throw new Error("Google identity token is missing sub or email");
    }

    return {
      provider: "google",
      subject: payload.sub,
      email: payload.email,
      emailVerified: payload.email_verified === true,
      ...(typeof payload.name === "string" ? { name: payload.name } : {}),
      ...(typeof payload.picture === "string" ? { picture: payload.picture } : {}),
    };
  }
}
