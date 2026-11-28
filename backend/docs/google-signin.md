# Wiring real Google sign-in

The code is finished and tested (see `tests/google-signin.test.ts`, 15 tests).
What remains is creating an OAuth client in Google Cloud — that needs your
Google account, so it is the one step I cannot do for you.

Everything below is free. No billing account is required for OAuth.

---

## What already works

| Piece | Status |
|---|---|
| Authorization-code flow with PKCE (S256) | implemented, tested |
| `state` CSRF token, single-use, 10-minute expiry | implemented, tested |
| ID token signature, issuer and audience verification | implemented |
| Google identity → `users` row (stable `sub` mapping) | implemented, tested |
| Browser handoff via 60-second single-use code | implemented, tested |
| Tokens exchanged over POST, never in a URL | implemented, tested |
| Refresh-token rotation and logout | implemented, tested |
| Failed exchange creates no user, session or code | implemented, tested |

The only untested link is Google's own token endpoint, because it requires real
credentials.

---

## Step 1 — Create a project

1. Open <https://console.cloud.google.com/projectcreate>
2. Project name: `smart-voice-khata` (any name works)
3. Click **Create**, then make sure the project selector at the top shows it.

## Step 2 — Configure the OAuth consent screen

1. Go to **APIs & Services → OAuth consent screen**
2. User type: **External** → **Create**
3. Fill in:
   - App name: `Smart Voice Khata`
   - User support email: your email
   - Developer contact email: your email
4. **Save and continue** through Scopes (no changes needed) and Test users.
5. Under **Test users**, click **Add users** and add **every Google account you
   will sign in with** — including your own.

> While the app is in *Testing* mode only those accounts can sign in. That is
> fine for development. Publishing requires Google verification only if you use
> sensitive scopes; `openid email profile` are non-sensitive, so you can publish
> later without a review.

## Step 3 — Create the OAuth client

1. Go to **APIs & Services → Credentials**
2. **Create credentials → OAuth client ID**
3. Application type: **Web application**
4. Name: `Khata local dev`

> ⚠️ **There are two URI boxes and they take different things.** Putting the
> callback path in the first one produces
> *"Invalid Origin: URIs must not contain a path or end with /"*.
>
> | Box | Needs | Our value |
> |---|---|---|
> | **Authorized JavaScript origins** | bare origin — no path, no trailing slash | **leave empty** (not needed: our exchange is server-side) |
> | **Authorized redirect URIs** | full path | `http://localhost:8787/auth/google/callback` |
>
> If the console insists on an origin, enter `http://localhost:8787` — that is
> `scheme://host:port` and nothing more.

5. Under **Authorized redirect URIs**, click **Add URI** and paste exactly:

   ```
   http://localhost:8787/auth/google/callback
   ```

   It must match character for character — no trailing slash, no `127.0.0.1`
   unless you also use that in `GOOGLE_REDIRECT_URI`.

6. Click **Create**. Copy the **Client ID** and **Client secret**.

## Step 4 — Put them in `.env`

```bash
cd backend
cp .env.example .env
```

Edit `backend/.env`:

```ini
NODE_ENV=development
PORT=8787
DATABASE_URL=postgres://localhost:5432/khata_dev

# Generate your own: openssl rand -base64 48
JWT_SECRET=<paste 48 random bytes, base64>

AUTH_PROVIDER=google
GOOGLE_CLIENT_ID=<your client id>.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=<your client secret>
GOOGLE_REDIRECT_URI=http://localhost:8787/auth/google/callback

APP_ORIGIN=http://localhost:8787
```

`.env` is git-ignored. Never commit it and never paste the secret into a chat.

## Step 5 — Verify before trying

```bash
cd backend
bun run scripts/google-doctor.ts
```

It checks the credential format, the redirect URI, the JWT secret and that
Google's discovery and JWKS endpoints are reachable, then prints the URL to open.
Exit code 0 means sign-in can work.

## Step 6 — Try it

```bash
cd backend
bun run dev
```

Open <http://localhost:8787/auth/google/start>, sign in, and you should be sent to

```
http://localhost:8787/auth/callback?code=…
```

That `code` is the one-time handoff code. Redeem it:

```bash
curl -s -X POST localhost:8787/auth/exchange \
  -H 'content-type: application/json' \
  -d '{"code":"<the code from the URL>"}' | python3 -m json.tool
```

You get `accessToken` and `refreshToken`. Confirm with:

```bash
curl -s localhost:8787/me -H "authorization: Bearer <accessToken>" | python3 -m json.tool
```

Your real Google name, email and avatar come back.

---

## How the flow works

```
browser ──GET /auth/google/start──▶ server
                                     │ creates state + PKCE verifier (DB, 10 min)
                                     │ 302 to accounts.google.com
browser ──consent──▶ Google
Google ──302 ?code&state──▶ /auth/google/callback
                                     │ state deleted atomically (single use)
                                     │ POST token endpoint with code + verifier
                                     │ verify id_token: signature, iss, aud
                                     │ upsert user by (provider, sub)
                                     │ create session + refresh token
                                     │ 302 → APP_ORIGIN/auth/callback?code=<60s code>
app ──POST /auth/exchange {code}──▶ server
                                     │ consume code atomically
                                     └─▶ { accessToken, refreshToken }
```

Two separate one-time values are used on purpose:

- **`state`** protects the redirect from CSRF and is consumed by the callback.
- **handoff `code`** protects the token delivery; tokens never enter browser
  history, referrer headers or access logs.

## Security properties

- Only the **SHA-256 hash** of a handoff code is stored, exactly like refresh tokens.
- `state` and handoff codes are consumed with `UPDATE/DELETE … RETURNING`, so two
  concurrent redemptions cannot both succeed.
- The ID token is verified against Google's JWKS with the client id as audience —
  a token minted for another app is rejected.
- `AUTH_PROVIDER=dev` and the default JWT secret both throw at startup when
  `NODE_ENV=production`.
- The dev login stub is not even registered when `AUTH_PROVIDER=google`.

## Known limits

- **No rate limiting** on `/auth/google/start` or `/auth/exchange` yet. Add before
  any public deployment.
- **No nonce claim.** PKCE plus `state` covers the code-interception and CSRF
  cases; a `nonce` would additionally bind the ID token to the request.
- **Mobile clients are not wired.** Android needs a separate OAuth client with the
  app's SHA-1 fingerprint; iOS needs one with the bundle id. That happens when the
  Flutter app exists.

## Troubleshooting

| Symptom | Cause |
|---|---|
| *"Invalid Origin: URIs must not contain a path or end with /"* | The callback URL was pasted into **Authorized JavaScript origins**. Put the bare origin there (or leave it empty) and the full path in **Authorized redirect URIs**. |
| `redirect_uri_mismatch` | The URI in Google Cloud differs from `GOOGLE_REDIRECT_URI`. Compare exactly. |
| `invalid_client` | Client id/secret pair is wrong, or the client is not type *Web application*. |
| `access_denied` | The account is not in **Test users** on the consent screen. |
| `INVALID_STATE` | The attempt took over 10 minutes, or the URL was opened twice. Start again. |
| `GOOGLE_NOT_CONFIGURED` | `AUTH_PROVIDER` is not `google`, or a credential is empty. |
| `LOGIN_CODE_INVALID` | The handoff code expired (60 s) or was already redeemed. Start again. |
