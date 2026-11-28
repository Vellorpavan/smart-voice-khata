/**
 * Development-only landing page for the OAuth redirect.
 *
 * The callback sends the browser here with a 60-second handoff code. This page
 * redeems it over POST and shows who signed in, so the flow can be verified
 * without a mobile app. Never served when NODE_ENV=production.
 *
 * The code is read from `location.search` in the browser rather than
 * interpolated into the HTML, so no request value reaches the markup.
 */
export function renderDevCallbackPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Signing in — Smart Voice Khata</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center;
    background: #f6f5f1; color: #1c1b18;
    font: 16px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    padding: 24px;
  }
  .card {
    width: 100%; max-width: 460px; background: #fff; border-radius: 16px;
    padding: 28px; box-shadow: 0 1px 2px rgba(28,27,24,.06), 0 12px 32px -12px rgba(28,27,24,.18);
    border: 1px solid #e8e6e0;
  }
  h1 { font-size: 19px; margin: 0 0 4px; letter-spacing: -.01em; }
  .sub { margin: 0 0 22px; color: #6b6a64; font-size: 14px; }
  .row { display: flex; align-items: center; gap: 14px; }
  .avatar {
    width: 52px; height: 52px; border-radius: 50%; background: #eceae4;
    object-fit: cover; flex: none;
  }
  .name { font-weight: 600; }
  .email { color: #6b6a64; font-size: 14px; }
  .ok { color: #16653f; background: #e8f5ee; border: 1px solid #bfe3cf;
        border-radius: 10px; padding: 10px 12px; font-size: 14px; margin-bottom: 20px; }
  .bad { color: #8a1c1c; background: #fdeaea; border: 1px solid #f3c4c4;
         border-radius: 10px; padding: 10px 12px; font-size: 14px; margin-bottom: 20px; }
  details { margin-top: 22px; border-top: 1px solid #eceae4; padding-top: 16px; }
  summary { cursor: pointer; font-size: 14px; color: #6b6a64; }
  pre {
    background: #f6f5f1; border: 1px solid #e8e6e0; border-radius: 10px;
    padding: 12px; overflow-x: auto; font-size: 12px; line-height: 1.5;
    margin: 12px 0 0;
  }
  .warn { margin-top: 14px; font-size: 12px; color: #8a6d1c; }
  a { color: #16653f; }
  .spin {
    width: 18px; height: 18px; border-radius: 50%; flex: none;
    border: 2px solid #d8d5cc; border-top-color: #16653f;
    animation: spin .7s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
</style>
</head>
<body>
<div class="card">
  <h1>Smart Voice Khata</h1>
  <p class="sub">Google sign-in</p>

  <div id="status" class="row">
    <div class="spin" aria-hidden="true"></div>
    <div>Completing sign-in…</div>
  </div>

  <div id="result" hidden></div>

  <details id="tokens" hidden>
    <summary>Issued tokens (development only)</summary>
    <pre id="tokenBody"></pre>
    <p class="warn">Access tokens expire in 1 hour. Never show tokens like this in production.</p>
  </details>
</div>

<script>
(function () {
  var statusEl = document.getElementById('status');
  var resultEl = document.getElementById('result');
  var tokensEl = document.getElementById('tokens');
  var tokenBody = document.getElementById('tokenBody');

  function fail(message) {
    statusEl.hidden = true;
    resultEl.hidden = false;
    resultEl.innerHTML = '';
    var box = document.createElement('div');
    box.className = 'bad';
    box.textContent = message;
    resultEl.appendChild(box);
    var again = document.createElement('a');
    again.href = '/auth/google/start';
    again.textContent = 'Start again';
    resultEl.appendChild(again);
  }

  var code = new URLSearchParams(location.search).get('code');
  var oauthError = new URLSearchParams(location.search).get('error');
  if (oauthError) { fail('Google returned: ' + oauthError); return; }
  if (!code) { fail('No sign-in code in this URL. Open /auth/google/start to begin.'); return; }

  fetch('/auth/exchange', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: code })
  })
    .then(function (response) {
      return response.json().then(function (body) { return { ok: response.ok, body: body }; });
    })
    .then(function (outcome) {
      if (!outcome.ok) {
        throw new Error(outcome.body.message || outcome.body.error || 'Sign-in failed');
      }
      return fetch('/me', {
        headers: { authorization: 'Bearer ' + outcome.body.accessToken }
      }).then(function (response) {
        return response.json().then(function (body) {
          return { tokens: outcome.body, me: body };
        });
      });
    })
    .then(function (data) {
      statusEl.hidden = true;
      resultEl.hidden = false;
      resultEl.innerHTML = '';

      var okBox = document.createElement('div');
      okBox.className = 'ok';
      okBox.textContent = 'Signed in. This is a real Google identity.';
      resultEl.appendChild(okBox);

      var row = document.createElement('div');
      row.className = 'row';

      if (data.me.user.avatarUrl) {
        var img = document.createElement('img');
        img.className = 'avatar';
        img.src = data.me.user.avatarUrl;
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        row.appendChild(img);
      }

      var text = document.createElement('div');
      var name = document.createElement('div');
      name.className = 'name';
      name.textContent = data.me.user.displayName || '(no name)';
      var email = document.createElement('div');
      email.className = 'email';
      email.textContent = data.me.user.email;
      text.appendChild(name);
      text.appendChild(email);
      row.appendChild(text);

      resultEl.appendChild(row);

      tokensEl.hidden = false;
      tokenBody.textContent = JSON.stringify(
        { userId: data.me.user.id, accessToken: data.tokens.accessToken.slice(0, 24) + '…' },
        null,
        2
      );
    })
    .catch(function (error) {
      fail(error.message || 'Sign-in failed');
    });
})();
</script>
</body>
</html>`;
}
