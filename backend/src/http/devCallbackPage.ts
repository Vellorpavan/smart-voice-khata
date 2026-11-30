/**
 * OAuth callback landing page: redeems the 60-second single-use handoff code
 * via POST /auth/exchange, stores tokens in localStorage for the web app,
 * and redirects to `/` without leaving the code in browser history.
 */
export function renderDevCallbackPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Signing in — Smart Voice Khata</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #F5F4EF; color: #142F2A; display: grid; place-items: center; min-height: 100vh; margin: 0; }
    .card { background: #fff; padding: 24px; border-radius: 16px; max-width: 400px; width: 90%; box-shadow: 0 2px 12px rgba(20,47,42,0.08); }
    .err { color: #A83231; margin-top: 12px; }
    a { color: #166C59; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <h2>Completing sign-in…</h2>
    <p id="status">Exchanging one-time handoff code securely.</p>
    <p id="err" class="err" hidden></p>
  </div>
  <script>
    (async () => {
      const params = new URLSearchParams(location.search);
      const code = params.get("code");
      const errEl = document.getElementById("err");
      const statusEl = document.getElementById("status");
      if (!code) {
        statusEl.textContent = "Missing sign-in code.";
        errEl.hidden = false;
        errEl.innerHTML = '<a href="/">Return to Smart Voice Khata</a>';
        return;
      }
      try {
        const res = await fetch("/auth/exchange", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || data.error || "Exchange failed");
        localStorage.setItem("khata_web_auth", JSON.stringify({
          accessToken: data.accessToken,
          refreshToken: data.refreshToken
        }));
        location.replace("/");
      } catch (e) {
        statusEl.textContent = "Could not complete sign-in.";
        errEl.hidden = false;
        errEl.textContent = e && e.message ? e.message : String(e);
      }
    })();
  </script>
</body>
</html>`;
}

/**
 * Supabase OAuth callback landing page: reads #access_token from the URL
 * fragment, verifies it server-side via POST /auth/supabase/exchange, stores
 * app tokens in localStorage, and redirects to `/`.
 */
export function renderSupabaseCallbackPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Signing in — Smart Voice Khata</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #F5F4EF; color: #142F2A; display: grid; place-items: center; min-height: 100vh; margin: 0; }
    .card { background: #fff; padding: 24px; border-radius: 16px; max-width: 400px; width: 90%; box-shadow: 0 2px 12px rgba(20,47,42,0.08); }
    .err { color: #A83231; margin-top: 12px; }
    a { color: #166C59; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <h2>Completing Google sign-in…</h2>
    <p id="status">Verifying your Supabase session.</p>
    <p id="err" class="err" hidden></p>
  </div>
  <script>
    (async () => {
      const hashParams = new URLSearchParams(location.hash.replace(/^#/, ""));
      const queryParams = new URLSearchParams(location.search);
      const accessToken = hashParams.get("access_token");
      const errDesc = hashParams.get("error_description") || queryParams.get("error_description");
      const errEl = document.getElementById("err");
      const statusEl = document.getElementById("status");
      if (errDesc || !accessToken) {
        statusEl.textContent = errDesc || "Missing Supabase access token.";
        errEl.hidden = false;
        errEl.innerHTML = '<a href="/">Return to Smart Voice Khata</a>';
        return;
      }
      try {
        const res = await fetch("/auth/supabase/exchange", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ accessToken })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || data.error || "Sign-in failed");
        localStorage.setItem("khata_web_auth", JSON.stringify({
          accessToken: data.accessToken,
          refreshToken: data.refreshToken
        }));
        location.replace("/");
      } catch (e) {
        statusEl.textContent = "Could not complete sign-in.";
        errEl.hidden = false;
        errEl.textContent = e && e.message ? e.message : String(e);
      }
    })();
  </script>
</body>
</html>`;
}
