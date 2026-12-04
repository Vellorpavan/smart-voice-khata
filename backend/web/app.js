const AUTH_KEY = "khata_web_auth";
const THEME_KEY = "khata_web_theme";

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme === "dark" ? "dark" : "light");
  localStorage.setItem(THEME_KEY, theme === "dark" ? "dark" : "light");
}
applyTheme(localStorage.getItem(THEME_KEY) || "light");

const I18N = {
  en: {
    appName: "Smart Voice Khata",
    signInGoogle: "Sign in with Google",
    devSignIn: "Dev Sign In",
    totalOutstanding: "TOTAL OUTSTANDING",
    totalDue: "TOTAL AMOUNT DUE",
    acrossCustomers: "Across connected customers",
    acrossBusinesses: "Across connected businesses",
    salesMonth: "Sales · This month",
    receivedMonth: "Received · Month",
    customers: "Customers",
    yourBusinesses: "Your businesses",
    connect: "+ Connect",
    home: "Home",
    analytics: "Analytics",
    history: "History",
    profile: "Profile",
    sharedBanner: "One ledger, both accounts.",
    confirmedHistory: "Confirmed history · INR",
    outstandingBalance: "OUTSTANDING BALANCE",
    amountDue: "Amount due",
    speakTx: "Speak a transaction",
    stopRec: "Stop recording",
    enterManual: "Enter manually ›",
    viewOnly: "View only",
    viewOnlySub: "Your business posts confirmed entries.",
    reviewTitle: "Review transaction",
    confirmSave: "Confirm & save",
    speakCorrection: "Speak a correction",
    discard: "Discard draft",
    signOut: "Sign out",
    deleteAccount: "Delete account",
  },
  te: {
    appName: "స్మార్ట్ వాయిస్ ఖాతా",
    signInGoogle: "Google తో సైన్ ఇన్ చేయండి",
    devSignIn: "డెవ్ సైన్ ఇన్",
    totalOutstanding: "మొత్తం బాకీ",
    totalDue: "చెల్లించాల్సిన మొత్తం",
    acrossCustomers: "కనెక్ట్ అయిన కస్టమర్లు",
    acrossBusinesses: "కనెక్ట్ అయిన వ్యాపారాలు",
    salesMonth: "అమ్మకాలు · ఈ నెల",
    receivedMonth: "వసూలు · ఈ నెల",
    customers: "కస్టమర్లు",
    yourBusinesses: "మీ వ్యాపారాలు",
    connect: "+ కనెక్ట్",
    home: "హోమ్",
    analytics: "విశ్లేషణ",
    history: "చరిత్ర",
    profile: "ప్రొఫైల్",
    sharedBanner: "ఒకే ఖాతా, రెండు వైపులా.",
    confirmedHistory: "ధృవీకరించబడిన చరిత్ర · INR",
    outstandingBalance: "మిగిలిన బాకీ",
    amountDue: "బాకీ మొత్తం",
    speakTx: "మాట్లాడి నమోదు చేయండి",
    stopRec: "రికార్డింగ్ ఆపండి",
    enterManual: "మాన్యువల్‌గా నమోదు చేయండి ›",
    viewOnly: "వీక్షణ మాత్రమే",
    viewOnlySub: "వ్యాపారి ధృవీకరించిన ఎంట్రీలు మాత్రమే ఇక్కడ కనిపిస్తాయి.",
    reviewTitle: "లావాదేవీని సరిచూడండి",
    confirmSave: "నిర్ధారించి సేవ్ చేయండి",
    speakCorrection: "మాట్లాడి సవరించండి",
    discard: "డ్రాఫ్ట్ తొలగించండి",
    signOut: "సైన్ అవుట్",
    deleteAccount: "ఖాతా తొలగించండి",
  },
};

const state = {
  mode: { authProvider: "google", voiceProvider: "none" },
  auth: loadAuth(),
  user: null,
  role: "owner", // "owner" | "customer"
  tab: "home", // "home" | "analytics" | "profile" | "connect" | "ledger" | "manual" | "voice-review" | "correct-event"
  businesses: [],
  activeBusinessId: null,
  analytics: null,
  homeAnalytics: null,
  analyticsPeriod: "this_month",
  analyticsMonth: new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 7),
  relationships: [],
  customerSummary: null,
  searchQuery: "",
  activeRelationship: null,
  ledgerSummary: null,
  ledgerEvents: [],
  expandedEventId: null,
  showSettledHistory: false,
  activeDraft: null,
  correctingEvent: null,
  inviteResult: null,
  pendingInviteToken: (() => {
    const u = new URLSearchParams(location.search).get("invite") || "";
    if (u) sessionStorage.setItem("khata_pending_invite", u);
    return u || sessionStorage.getItem("khata_pending_invite") || "";
  })(),
  recording: false,
  recorder: null,
  audioChunks: [],
  voiceConsentGranted: false,
  scanningQr: false,
  scanStream: null,
  syncStatus: "Idle",
  streamAbort: null,
  busy: false,
  error: null,
};

function t(key) {
  const lang = state.user?.language === "te" ? "te" : "en";
  return I18N[lang][key] || I18N.en[key] || key;
}

function loadAuth() {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveAuth(auth) {
  state.auth = auth;
  if (auth) localStorage.setItem(AUTH_KEY, JSON.stringify(auth));
  else localStorage.removeItem(AUTH_KEY);
}

function groupIndian(digits) {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  let rest = digits.slice(0, -3);
  const groups = [];
  while (rest.length > 2) {
    groups.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest.length > 0) groups.unshift(rest);
  return `${groups.join(",")},${last3}`;
}

function formatPaise(paiseStr) {
  const val = BigInt(paiseStr || "0");
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const rupees = abs / 100n;
  const rem = abs % 100n;
  const formatted = `₹${groupIndian(rupees.toString())}${rem === 0n ? "" : `.${rem.toString().padStart(2, "0")}`}`;
  return neg ? `−${formatted}` : formatted;
}

function formatQty(milliStr) {
  const val = BigInt(milliStr || "0");
  const whole = val / 1000n;
  const frac = (val % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

function formatTime(iso) {
  const d = new Date(iso);
  return d.toLocaleString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
}

function initials(name) {
  return (name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
}

function renderAvatar(url, name, large = false) {
  const safeUrl =
    typeof url === "string" && (url.startsWith("https://") || url.startsWith("http://") || url.startsWith("data:image/"))
      ? url
      : null;
  if (safeUrl) {
    return `<img class="avatar-img ${large ? "avatar-lg" : ""}" src="${esc(safeUrl)}" alt="${esc(name || "User")}" />`;
  }
  return `<div class="avatar ${large ? "avatar-lg" : ""}">${esc(initials(name))}</div>`;
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function apiFetch(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (!(opts.body instanceof FormData) && opts.body !== undefined && !headers["content-type"]) {
    headers["content-type"] = "application/json";
  }
  if (state.auth?.accessToken) {
    headers.authorization = `Bearer ${state.auth.accessToken}`;
  }

  let res = await fetch(path, { ...opts, headers });
  if (res.status === 401 && state.auth?.refreshToken && !opts._retried) {
    const refRes = await fetch("/auth/refresh", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: state.auth.refreshToken }),
    });
    if (refRes.ok) {
      const tokens = await refRes.json();
      saveAuth(tokens);
      return apiFetch(path, { ...opts, _retried: true });
    }
    saveAuth(null);
    state.user = null;
  }

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error(data?.message || data?.error || `HTTP ${res.status}`);
    err.code = data?.error;
    throw err;
  }
  return data;
}

async function acceptPendingInviteIfAny() {
  if (!state.pendingInviteToken || !state.user) return;
  const token = extractInviteToken(state.pendingInviteToken);
  try {
    const res = await apiFetch("/invitations/accept", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
    state.pendingInviteToken = "";
    sessionStorage.removeItem("khata_pending_invite");
    history.replaceState({}, "", "/");
    await loadDashboardData();
    state.role = "customer";
    const rel = state.relationships.find((r) => r.id === res.relationship?.id);
    if (rel) {
      await openLedger(rel);
    } else {
      state.tab = "home";
    }
  } catch (e) {
    state.pendingInviteToken = "";
    sessionStorage.removeItem("khata_pending_invite");
    history.replaceState({}, "", "/");
    state.error = e.message;
  }
}

async function bootstrap() {
  // Handle Supabase OAuth fallback redirect to `/` with `#access_token=...`
  if (location.hash && location.hash.includes("access_token=")) {
    const hashParams = new URLSearchParams(location.hash.replace(/^#/, ""));
    const supaToken = hashParams.get("access_token");
    if (supaToken) {
      try {
        const res = await fetch("/auth/supabase/exchange", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ accessToken: supaToken }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || data.error || "Google sign-in failed");
        saveAuth({ accessToken: data.accessToken, refreshToken: data.refreshToken });
      } catch (e) {
        state.error = e.message;
      }
      history.replaceState({}, "", location.pathname + location.search);
    }
  }

  try {
    state.mode = await apiFetch("/auth/mode");
  } catch {
    state.mode = { authProvider: "google", voiceProvider: "none" };
  }

  if (state.auth?.accessToken) {
    try {
      const me = await apiFetch("/me");
      state.user = me.user;
      await loadDashboardData();
      await acceptPendingInviteIfAny();
    } catch {
      saveAuth(null);
      state.user = null;
    }
  }
  render();
}

async function loadDashboardData() {
  const [bizRes, relRes, custRes] = await Promise.all([
    apiFetch("/businesses"),
    apiFetch("/relationships"),
    apiFetch("/me/customer-summary"),
  ]);
  state.businesses = bizRes.businesses || [];
  state.relationships = relRes.relationships || [];
  state.customerSummary = custRes.summary;

  if (!state.activeBusinessId && state.businesses.length > 0) {
    state.activeBusinessId = state.businesses[0].id;
  }
  if (state.businesses.length === 0 && (state.customerSummary?.businesses?.length || 0) > 0) {
    state.role = "customer";
  }
  if (state.activeBusinessId) {
    const anaQuery =
      state.analyticsPeriod === "custom_month" && state.analyticsMonth
        ? `month=${encodeURIComponent(state.analyticsMonth)}`
        : `period=${encodeURIComponent(state.analyticsPeriod)}`;
    const [homeAna, ana] = await Promise.all([
      apiFetch(`/businesses/${state.activeBusinessId}/analytics?period=this_month`),
      state.analyticsPeriod === "this_month"
        ? Promise.resolve(null)
        : apiFetch(`/businesses/${state.activeBusinessId}/analytics?${anaQuery}`),
    ]);
    state.homeAnalytics = homeAna.analytics;
    state.analytics = ana ? ana.analytics : homeAna.analytics;
  } else {
    state.homeAnalytics = null;
    state.analytics = null;
  }
}

function stopStream() {
  if (state.streamAbort) {
    state.streamAbort.abort();
    state.streamAbort = null;
  }
}

function stopQrScan() {
  state.scanningQr = false;
  if (state.scanStream) {
    state.scanStream.getTracks().forEach((tr) => tr.stop());
    state.scanStream = null;
  }
}

function extractInviteToken(raw) {
  const s = String(raw || "").trim();
  try {
    const url = new URL(s);
    const inv = url.searchParams.get("invite");
    if (inv) return inv;
  } catch {
    // Not a full URL; treat as raw token
  }
  return s;
}

async function startQrScan() {
  state.error = null;
  state.tab = "connect";
  if (!("BarcodeDetector" in window)) {
    state.scanningQr = false;
    state.error = "Live camera QR scanning is not supported in this browser. Paste the invitation link or token below.";
    render();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
    });
    state.scanStream = stream;
    state.scanningQr = true;
    render();

    const video = document.getElementById("qr-video");
    if (!video) return;
    video.srcObject = stream;
    await video.play();

    const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
    const tick = async () => {
      if (!state.scanningQr || !state.scanStream) return;
      try {
        const codes = await detector.detect(video);
        if (codes.length > 0 && codes[0].rawValue) {
          const token = extractInviteToken(codes[0].rawValue);
          stopQrScan();
          state.pendingInviteToken = token;
          render();
          return;
        }
      } catch {
        // Ignore transient frame decode errors
      }
      if (state.scanningQr) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  } catch (err) {
    stopQrScan();
    state.error = `Camera unavailable: ${err.message}. Paste the invitation link or token below.`;
    render();
  }
}

async function openLedger(rel) {
  stopStream();
  state.activeRelationship = rel;
  state.showSettledHistory = false;
  state.tab = "ledger";
  state.error = null;
  state.syncStatus = "Syncing…";
  render();

  await refreshLedger();
  startLedgerStream(rel.ledgerId);
}

async function refreshLedger() {
  if (!state.activeRelationship) return;
  const id = state.activeRelationship.ledgerId;
  const [sumRes, evRes] = await Promise.all([
    apiFetch(`/ledgers/${id}/summary`),
    apiFetch(`/ledgers/${id}/events?after_sequence=0&limit=100`),
  ]);
  state.ledgerSummary = sumRes.summary;
  state.ledgerEvents = evRes.events || [];
  state.syncStatus = "Synced";
  render();
}

async function startLedgerStream(ledgerId) {
  stopStream();
  if (!state.auth?.accessToken) return;
  const abort = new AbortController();
  state.streamAbort = abort;

  // On serverless hosts (e.g. Vercel), use lightweight periodic sync instead of holding an SSE lambda open.
  if (location.hostname.endsWith(".vercel.app")) {
    state.syncStatus = "Synced";
    render();
    const timer = setInterval(() => {
      if (abort.signal.aborted || state.tab !== "ledger") {
        clearInterval(timer);
        return;
      }
      void refreshLedger().catch(() => {});
    }, 12_000);
    abort.signal.addEventListener("abort", () => clearInterval(timer), { once: true });
    return;
  }

  const afterSeq = state.ledgerSummary?.version ?? 0;

  try {
    const res = await fetch(`/ledgers/${ledgerId}/stream?after_sequence=${afterSeq}`, {
      headers: { authorization: `Bearer ${state.auth.accessToken}` },
      signal: abort.signal,
    });
    if (!res.ok || !res.body) return;
    state.syncStatus = "Synced · Live";
    render();

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      if (buf.includes("event: invalidate")) {
        buf = "";
        await refreshLedger();
      }
    }
  } catch {
    if (!abort.signal.aborted) {
      state.syncStatus = "Reconnecting…";
      render();
    }
  }
}

function playMicChime(mode = "start") {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    const now = ctx.currentTime;
    if (mode === "start") {
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.11);
    } else {
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(440, now + 0.11);
    }
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
    setTimeout(() => { void ctx.close().catch(() => {}); }, 250);
  } catch {
    // Ignore audio context errors on restricted devices
  }
}

function speakEntryText(text) {
  if (!("speechSynthesis" in window)) {
    state.error = "Speech playback is not supported in this browser.";
    render();
    return;
  }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = /[\u0C00-\u0C7F]/.test(text) ? "te-IN" : "en-IN";
  utter.rate = 0.95;
  window.speechSynthesis.speak(utter);
}

async function parseTextToDraft(transcript, isCorrection = false) {
  const text = (transcript || "").trim();
  if (!text) {
    state.error = "Type or dictate a transaction first (e.g. 20 rice bags 300).";
    render();
    return;
  }
  state.busy = true;
  state.error = null;
  render();
  try {
    const endpoint = state.mode.voiceProvider === "none" ? "/drafts/parse-text" : "/drafts/interpret";
    const interp = await apiFetch(endpoint, {
      method: "POST",
      body: JSON.stringify({
        ledgerId: state.activeRelationship.ledgerId,
        transcript: text,
        ...(isCorrection && state.draft ? { draftId: state.draft.id } : {}),
      }),
    });
    state.draft = interp.draft;
    state.transcript = text;
    state.tab = "voice-review";
  } catch (e) {
    state.error = e.message;
  } finally {
    state.busy = false;
    render();
  }
}

async function toggleRecording(isCorrection = false) {
  state.error = null;
  if (state.recording && state.recorder) {
    playMicChime("stop");
    state.recorder.stop();
    state.recording = false;
    render();
    return;
  }

  if (state.mode.voiceProvider === "none") {
    state.error =
      "External speech AI (SARVAM_API_KEY) is not configured. Use the Wispr Flow / Text box below or 'Enter manually'.";
    render();
    return;
  }

  if (!state.voiceConsentGranted) {
    const ok = confirm(
      "Allow Smart Voice Khata to record your voice and send the audio clip (max 60s) to Sarvam AI for transcription?",
    );
    if (!ok) return;
    state.voiceConsentGranted = true;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4";
    const recorder = new MediaRecorder(stream, { mimeType });
    state.audioChunks = [];
    state.recorder = recorder;
    state.recording = true;
    const recStartedAt = Date.now();

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) state.audioChunks.push(e.data);
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach((tr) => tr.stop());
      const durationSeconds = Math.max(1, Math.min(60, Math.ceil((Date.now() - recStartedAt) / 1000)));
      const blob = new Blob(state.audioChunks, { type: mimeType });
      if (blob.size === 0) {
        state.error = "No audio recorded. Please hold/speak for at least 1 second.";
        render();
        return;
      }
      await processVoiceBlob(blob, mimeType, isCorrection, durationSeconds);
    };
    recorder.start();
    playMicChime("start");
    render();
  } catch (err) {
    state.recording = false;
    state.error = `Microphone unavailable: ${err.message}. You can enter manually.`;
    render();
  }
}

async function processVoiceBlob(blob, mimeType, isCorrection, durationSeconds) {
  state.busy = true;
  state.error = null;
  render();
  try {
    const form = new FormData();
    form.append("consent", "true");
    if (durationSeconds) form.append("durationSeconds", String(durationSeconds));
    form.append("audio", blob, "recording.webm");
    const tr = await apiFetch("/voice/transcribe", { method: "POST", body: form });

    const interp = await apiFetch("/drafts/interpret", {
      method: "POST",
      body: JSON.stringify({
        ledgerId: state.activeRelationship.ledgerId,
        transcript: tr.transcript,
        ...(isCorrection && state.activeDraft ? { draftId: state.activeDraft.id } : {}),
      }),
    });
    state.activeDraft = interp.draft;
    state.tab = "voice-review";
  } catch (err) {
    state.error = err.message;
  } finally {
    state.busy = false;
    render();
  }
}

function render() {
  const root = document.getElementById("app");
  if (!state.user) {
    root.innerHTML = renderWelcome();
    bindWelcome();
    return;
  }

  let bodyHtml = "";
  if (state.tab === "home") {
    bodyHtml = state.role === "owner" ? renderOwnerHome() : renderCustomerHome();
  } else if (state.tab === "analytics") {
    bodyHtml = renderAnalytics();
  } else if (state.tab === "profile") {
    bodyHtml = renderProfile();
  } else if (state.tab === "connect") {
    bodyHtml = renderConnect();
  } else if (state.tab === "ledger") {
    bodyHtml = renderLedger();
  } else if (state.tab === "voice-review") {
    bodyHtml = renderVoiceReview();
  } else if (state.tab === "manual") {
    bodyHtml = renderManualEntry();
  } else if (state.tab === "correct-event") {
    bodyHtml = renderCorrectEvent();
  }

  const showNav = ["home", "analytics", "profile"].includes(state.tab);
  root.innerHTML = `
    ${state.error ? `<div class="error-banner" role="alert">${esc(state.error)}</div>` : ""}
    ${state.recording ? `<div class="status-banner row" role="status"><span>🔴 Listening… Speak now</span><button id="banner-stop-btn" class="btn-danger" style="min-height:36px;padding:6px 12px;">Stop</button></div>` : ""}
    ${state.busy ? `<div class="status-banner" role="status"><span>⏳</span><span>Processing with Sarvam AI…</span></div>` : ""}
    ${bodyHtml}
    ${showNav ? renderBottomNav() : ""}
  `;
  bindEvents();
}

function renderWelcome() {
  const isDev = state.mode.authProvider === "dev";
  const isTe = state.lang === "te";
  const authHref = state.mode.authProvider === "supabase" ? "/auth/supabase/start" : "/auth/google/start";
  return `
    <div class="welcome-wrap">
      <div class="stack" style="gap: 16px;">
        <div class="welcome-top">
          <span class="brand-pill">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg>
            ${esc(t("appName"))}
          </span>
          <div class="lang-toggle" role="group" aria-label="Language">
            <button type="button" data-welcome-lang="en" class="${!isTe ? "active" : ""}">EN</button>
            <button type="button" data-welcome-lang="te" class="${isTe ? "active" : ""}">తెలుగు</button>
          </div>
        </div>

        <div class="welcome-hero">
          <div class="welcome-emblem">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M12 7v5"/><path d="M9.5 9.5h5"/></svg>
          </div>
          <h1>${isTe ? "మాటతో మీ ఖాతా రాయండి" : "Your voice-first shared khata"}</h1>
          <p>${isTe ? "తెలుగు లేదా ఇంగ్లీష్‌లో మాట్లాడి కొనుగోళ్లు & చెల్లింపులు నమోదు చేయండి. వ్యాపారి & కస్టమర్ ఇద్దరికీ ఒకే ఖాతా." : "Speak purchases & payments in Telugu or English. Both shop owner and customer see the exact same balance."}</p>
        </div>

        ${state.error ? `<div class="error-banner">${esc(state.error)}</div>` : ""}
        ${
          state.pendingInviteToken
            ? `<div class="accent-card"><strong>Invitation ready</strong><div class="small muted">Sign in to accept and open your shared ledger.</div></div>`
            : ""
        }

        <div class="feature-list">
          <div class="feature-item">
            <div class="feature-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
            </div>
            <div>
              <div class="feature-title">${isTe ? "తెలుగు & ఇంగ్లీష్ వాయిస్" : "Speak in Telugu, English, or Mixed"}</div>
              <div class="feature-desc">${isTe ? "“6 కిలోల బియ్యం 1200” లేదా “ఫోన్‌పే 2000 ఇచ్చారు”" : "“20 bags rice ₹1,300” or “Paid ₹2,000 via PhonePe”"}</div>
            </div>
          </div>

          <div class="feature-item">
            <div class="feature-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            </div>
            <div>
              <div class="feature-title">${isTe ? "ఒకే ఖాతా, ఫోటో గుర్తింపు" : "Shared Ledger & Photo ID"}</div>
              <div class="feature-desc">${isTe ? "ప్రొఫైల్ ఫోటోలు & 1-ట్యాప్ QR కనెక్ట్" : "Recognize people by photo and connect with 1 QR scan"}</div>
            </div>
          </div>

          <div class="feature-item">
            <div class="feature-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
            </div>
            <div>
              <div class="feature-title">${isTe ? "నెలవారీ విశ్లేషణ & వాయిస్ రీడ్" : "Monthly Totals & Read-Aloud"}</div>
              <div class="feature-desc">${isTe ? "ప్రతి ఎంట్రీ దగ్గర స్పీకర్ బటన్ & నెలల వారీ లెక్కలు" : "Tap 🔊 to hear any entry read aloud & pick any month"}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="stack" style="gap: 10px;">
        ${
          !isDev
            ? `<a class="google-btn" href="${authHref}">
                <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.7-.4-3.9z"/>
                  <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
                  <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
                  <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.7-.4-3.9z"/>
                </svg>
                <span>${esc(t("signInGoogle"))}</span>
              </a>`
            : `<div class="stack" style="gap:10px;">
                <div class="accent-card stack" style="gap:8px;">
                  <div style="font-weight:700;font-size:14px;">Quick Demo Accounts (Zero-Secret Sandbox)</div>
                  <div class="muted small">Explore synchronized owner & customer ledgers with synthetic demo data.</div>
                  <div class="grid-2">
                    <button id="demo-owner-btn" class="btn-primary" style="font-size:14px;">Demo: Shop Owner</button>
                    <button id="demo-cust-btn" class="btn-secondary" style="font-size:14px;">Demo: Customer</button>
                  </div>
                </div>
                <div class="card stack">
                  <label class="small muted">Or sign in with custom local email (Dev Mode)</label>
                  <input id="dev-email" type="email" value="owner@example.com" />
                  <label class="small muted">Display Name</label>
                  <input id="dev-name" type="text" value="Sri Lakshmi Mill" />
                  <button id="dev-login-btn" class="btn-secondary">${esc(t("devSignIn"))}</button>
                </div>
              </div>`
        }
        <div class="trust-note">
          ${isTe ? "సురక్షితం • బ్యాంకు యాక్సెస్ లేదు • ఖాతా నమోదుకు మాత్రమే" : "Secure via Google & Supabase · Records transactions only · No bank access"}
        </div>
      </div>
    </div>
  `;
}

function bindWelcome() {
  document.querySelectorAll("[data-welcome-lang]").forEach((el) => {
    el.onclick = () => {
      state.lang = el.getAttribute("data-welcome-lang");
      render();
    };
  });

  const handleDemoSeed = async (role) => {
    try {
      state.busy = true;
      state.error = null;
      render();
      const res = await apiFetch("/auth/demo/seed", {
        method: "POST",
        body: JSON.stringify({ role }),
      });
      saveAuth({ accessToken: res.accessToken, refreshToken: res.refreshToken });
      state.user = res.user;
      state.role = role;
      await loadDashboardData();
      if (state.pendingInviteToken) state.tab = "connect";
      render();
    } catch (e) {
      state.error = e.message;
      render();
    } finally {
      state.busy = false;
    }
  };
  const demoOwnerBtn = document.getElementById("demo-owner-btn");
  if (demoOwnerBtn) demoOwnerBtn.onclick = () => handleDemoSeed("owner");
  const demoCustBtn = document.getElementById("demo-cust-btn");
  if (demoCustBtn) demoCustBtn.onclick = () => handleDemoSeed("customer");

  const btn = document.getElementById("dev-login-btn");
  if (!btn) return;
  btn.onclick = async () => {
    try {
      state.busy = true;
      const email = document.getElementById("dev-email").value.trim();
      const name = document.getElementById("dev-name").value.trim();
      const res = await apiFetch("/auth/dev/login", {
        method: "POST",
        body: JSON.stringify({ email, name }),
      });
      saveAuth({ accessToken: res.accessToken, refreshToken: res.refreshToken });
      state.user = res.user;
      await loadDashboardData();
      if (state.pendingInviteToken) state.tab = "connect";
      render();
    } catch (e) {
      state.error = e.message;
      render();
    } finally {
      state.busy = false;
    }
  };
}

const ICON_MIC = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="8" y1="21" x2="16" y2="21"/></svg>`;
const ICON_SPEAKER = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
const ICON_SCAN = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="4" height="4"/><rect x="13" y="7" width="4" height="4"/><rect x="7" y="13" width="4" height="4"/></svg>`;
const ICON_HOME = `<svg viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>`;
const ICON_CHART = `<svg viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg>`;
const ICON_USER = `<svg viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="10" r="3"/></svg>`;

function renderOwnerHome() {
  const biz = state.businesses.find((b) => b.id === state.activeBusinessId);
  if (!biz) {
    return `
      <div class="topbar">
        <h1>${esc(t("appName"))}</h1>
        <button id="switch-role-btn" class="btn-ghost">Customer view</button>
      </div>
      <div class="card stack">
        <div class="row" style="justify-content:flex-start;gap:14px;">
          ${renderAvatar(state.user.avatarUrl, state.user.displayName || state.user.email, true)}
          <div class="stack" style="gap:6px;flex:1;">
            <div style="font-weight:700;">${esc(state.user.displayName || "Your Profile Photo")}</div>
            <div class="muted small">${state.user.avatarUrl ? "Photo ready · Customers will see your face" : "Add your photo so customers recognize you"}</div>
            <label class="btn btn-secondary" style="min-height:38px;padding:6px 12px;font-size:13px;width:fit-content;">
              ${state.user.avatarUrl ? "Change Photo" : "Upload / Take Photo"}
              <input id="avatar-file-input" type="file" accept="image/*" capture="user" hidden />
            </label>
          </div>
        </div>
        <h2>Create your business</h2>
        <p class="muted">Set up your shop or mill to connect customers and record ledgers.</p>
        <input id="new-biz-name" placeholder="e.g. Sri Lakshmi Rice Mill" />
        <button id="create-biz-btn" class="btn-primary">Create business</button>
      </div>
    `;
  }

  const ownerRels = state.relationships.filter((r) => r.businessId === biz.id);
  const filtered = ownerRels.filter((r) =>
    (r.customerName || r.customerId || "").toLowerCase().includes(state.searchQuery.toLowerCase()),
  );

  return `
    <div class="topbar">
      <div>
        <h1>${esc(t("appName"))}</h1>
        <div class="muted small">BUSINESS / ${esc(biz.displayName || biz.display_name || "My Business")}</div>
      </div>
      <div class="row" style="gap:4px;">
        <button id="home-scan-btn" class="btn-ghost" aria-label="Scan QR">${ICON_SCAN}<span>Scan</span></button>
        <button id="goto-connect-btn" class="btn-ghost">${esc(t("connect"))}</button>
      </div>
    </div>

    <div class="hero-card">
      <div class="label">${esc(t("totalOutstanding"))}</div>
      <div class="amount tabular">${formatPaise(state.homeAnalytics?.totalOutstandingPaise || "0")}</div>
      <div class="sub">${esc(t("acrossCustomers"))} (${state.homeAnalytics?.connectedCustomersCount ?? 0})</div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="muted small">${esc(t("salesMonth"))}</div>
        <div class="tabular" style="font-size:22px;font-weight:700;margin-top:4px;">
          ${formatPaise(state.homeAnalytics?.salesPaise || "0")}
        </div>
      </div>
      <div class="card">
        <div class="muted small">${esc(t("receivedMonth"))}</div>
        <div class="tabular" style="font-size:22px;font-weight:700;margin-top:4px;">
          ${formatPaise(state.homeAnalytics?.receivedPaise || "0")}
        </div>
      </div>
    </div>

    <div class="row">
      <h2>${esc(t("customers"))}</h2>
      <button id="goto-connect-btn-2" class="btn-ghost">${esc(t("connect"))}</button>
    </div>

    <input id="cust-search" placeholder="Search customers" value="${esc(state.searchQuery)}" />

    <div class="stack">
      ${
        filtered.length === 0
          ? `<div class="card stack">
              <div class="muted">No connected customers yet. Connect a customer to open a shared ledger and record voice or manual transactions.</div>
              <button id="empty-connect-btn" class="btn-primary">+ Connect a customer</button>
            </div>`
          : filtered
              .map(
                (r) => `
          <button class="list-item" data-open-rel="${esc(r.id)}">
            <div class="row">
              ${renderAvatar(r.customerAvatarUrl, r.customerName || "Customer")}
              <div>
                <div style="font-weight:700;">${esc(r.customerName || "Customer")}</div>
                <div class="muted small">${esc(r.status === "revoked" ? "Disconnected" : "Shared ledger")}</div>
              </div>
            </div>
            <div class="tabular" style="font-weight:700;">${formatPaise(r.balancePaise || "0")}</div>
          </button>
        `,
              )
              .join("")
      }
    </div>
    ${
      ownerRels.length > 0
        ? `<div class="card row">
            <button id="home-mic-btn" class="mic-btn" aria-label="Speak a transaction">${ICON_MIC}</button>
            <div style="flex:1;">
              <div style="font-weight:700;">${esc(t("speakTx"))}</div>
              <div class="muted small">Opens ${esc(ownerRels[0].customerName || "customer")}'s ledger to speak</div>
            </div>
          </div>`
        : ""
    }
  `;
}

function renderCustomerHome() {
  const sum = state.customerSummary || { totalDuePaise: "0", businesses: [] };
  return `
    <div class="topbar">
      <div>
        <h1>Your Khata</h1>
        <div class="muted small">CUSTOMER / ${esc(state.user.displayName || state.user.email)}</div>
      </div>
      <div class="row" style="gap:4px;">
        <button id="home-scan-btn" class="btn-ghost" aria-label="Scan QR">${ICON_SCAN}<span>Scan</span></button>
        <button id="goto-connect-btn" class="btn-ghost">${esc(t("connect"))}</button>
      </div>
    </div>
    ${state.user?.email?.endsWith("@demo.khata.local") ? `<div class="accent-card small"><strong>DEMO ACCOUNT (Synthetic)</strong> · Local sandbox data. Sign out anytime to use your own account.</div>` : ""}
    ${
      !state.user.avatarUrl
        ? `<div class="card row" style="justify-content:space-between;gap:12px;">
            <div class="row" style="gap:12px;">
              ${renderAvatar(null, state.user.displayName || state.user.email)}
              <div>
                <div style="font-weight:700;font-size:14px;">Add your profile photo</div>
                <div class="muted small">Helps shop owners recognize you</div>
              </div>
            </div>
            <label class="btn btn-secondary" style="min-height:38px;padding:6px 12px;font-size:13px;white-space:nowrap;">
              Upload Photo
              <input id="avatar-file-input" type="file" accept="image/*" capture="user" hidden />
            </label>
          </div>`
        : ""
    }

    <div class="hero-card">
      <div class="label">${esc(t("totalDue"))}</div>
      <div class="amount tabular">${formatPaise(sum.totalDuePaise)}</div>
      <div class="sub">${esc(t("acrossBusinesses"))}</div>
    </div>

    <div class="row">
      <h2>${esc(t("yourBusinesses"))}</h2>
    </div>

    <div class="stack">
      ${
        sum.businesses.length === 0
          ? `<div class="card muted">No connected businesses yet. Tap + Connect to accept an invitation.</div>`
          : sum.businesses
              .map(
                (b) => `
          <button class="list-item" data-open-cust-ledger="${esc(b.relationshipId)}">
            <div class="row">
              ${renderAvatar(b.ownerAvatarUrl, b.businessName)}
              <div>
                <div style="font-weight:700;">${esc(b.businessName)}</div>
                <div class="muted small">${esc(b.status === "revoked" ? "Disconnected" : "Synced")}</div>
              </div>
            </div>
            <div class="tabular" style="font-weight:700;">${formatPaise(b.balancePaise)}</div>
          </button>
        `,
              )
              .join("")
      }
    </div>

    <div class="accent-card">
      <strong>Your records stay shared.</strong>
      <div class="muted small">Open a business to view purchases, payments and balance history.</div>
    </div>
  `;
}

function renderConnect() {
  const biz = state.businesses.find((b) => b.id === state.activeBusinessId);
  const inviteLink = state.inviteResult
    ? state.inviteResult.inviteUrl || `${location.origin}/?invite=${encodeURIComponent(state.inviteResult.token)}`
    : "";
  return `
    <div class="topbar">
      <button id="back-home-btn" class="back-btn" aria-label="Back">← Back</button>
      <h2>Connect</h2>
      <span style="width:64px;"></span>
    </div>

    ${
      biz
        ? `
      <div class="card stack">
        <h3>Invite a customer (${esc(biz.displayName || biz.display_name || "Business")})</h3>
        <p class="muted small">Single-use invitation · expires in 48h. Customer must accept before a shared ledger is created.</p>
        <button id="gen-invite-btn" class="btn-primary">Generate invitation QR & link</button>
        ${
          state.inviteResult
            ? `
          <div class="accent-card stack" style="text-align:center;">
            ${state.inviteResult.qrSvg ? `<div class="qr-box"><img src="data:image/svg+xml;utf8,${encodeURIComponent(state.inviteResult.qrSvg)}" alt="Invitation QR code" width="220" height="220" /></div>` : ""}
            <div class="small muted">Share this link or QR with your customer:</div>
            <input id="invite-link-input" readonly value="${esc(inviteLink)}" />
            <div class="grid-2">
              <button id="share-invite-btn" class="btn-primary">Share link</button>
              <button id="download-qr-btn" class="btn-secondary">Download QR</button>
            </div>
            <button id="copy-invite-btn" class="btn-ghost">Copy invite link</button>
            <div class="small muted">Token: <code>${esc(state.inviteResult.token)}</code></div>
          </div>
        `
            : ""
        }
      </div>
    `
        : ""
    }

    <div class="card stack">
      <div class="row">
        <h3>Accept an invitation</h3>
        <button id="toggle-scan-btn" class="btn-ghost">${state.scanningQr ? "Stop scan" : `${ICON_SCAN}<span>Scan QR</span>`}</button>
      </div>
      ${
        state.scanningQr
          ? `<video id="qr-video" class="scan-video" autoplay playsinline muted></video>`
          : ""
      }
      <p class="muted small">Scan a business QR code or paste an invitation link/token to connect.</p>
      <input id="accept-token-input" placeholder="Paste invitation link or token" value="${esc(state.pendingInviteToken)}" />
      <button id="accept-invite-btn" class="btn-secondary">Accept invitation</button>
    </div>
  `;
}

function renderLedgerCards(items, reversedIds, isOwner, rev) {
  let lastDay = "";
  return items
    .map(({ ev, beforePaise, afterPaise }, idx) => {
      const nextItem = items[idx + 1];
      const dayLabel = new Date(ev.effectiveAt).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      });
      const dayHeader =
        dayLabel !== lastDay ? `<div class="date-divider">${esc(dayLabel)}</div>` : "";
      lastDay = dayLabel;
      const isPayment = ev.kind === "payment";
      const isReversal = ev.kind === "reversal";
      const isReversed = reversedIds.has(ev.id);
      const expanded = state.expandedEventId === ev.id;
      const lines = ev.lines || ev.purchaseLines || [];
      const title =
        ev.kind === "purchase"
          ? lines.map((l) => l.description).join(", ") || "Purchase"
          : ev.kind === "payment"
            ? "Payment received"
            : "Reversal";
      const sub =
        ev.kind === "purchase" && lines.length
          ? lines
              .map((l) => `${l.quantity ?? formatQty(l.quantityMilli)} ${l.unit} × ${formatPaise(l.unitPricePaise)}`)
              .join(" · ")
          : ev.kind === "payment"
            ? `${ev.paymentMethod || "other"} · Recorded`
            : ev.reason || "Correction reversal";

      const showPurchaseSubtotal =
        !isPayment && (!nextItem || nextItem.ev.kind === "payment");
      const summaryPill = showPurchaseSubtotal
        ? `<div class="subtotal-pill">Total: ${formatPaise(afterPaise.toString())}</div>`
        : isPayment
          ? `<div class="subtotal-pill">${formatPaise(beforePaise.toString())} − ${formatPaise((-BigInt(ev.signedDeltaPaise)).toString())} = ${afterPaise === 0n ? "Settled ₹0" : `Balance ${formatPaise(afterPaise.toString())}`}</div>`
          : "";

      const speakSummary =
        ev.kind === "purchase" && lines.length
          ? `${lines.map((l) => `${l.description}, ${l.quantity ?? formatQty(l.quantityMilli)} ${l.unit}, ${formatPaise(l.unitPricePaise)} each`).join(", ")}, total ${formatPaise(ev.signedDeltaPaise)}`
          : ev.kind === "payment"
            ? `Payment received, ${formatPaise(ev.signedDeltaPaise).replace("−", "")}, via ${ev.paymentMethod || "other"}, remaining ${formatPaise(afterPaise.toString())}`
            : `Reversal, ${formatPaise(ev.signedDeltaPaise)}`;

      return `
        ${dayHeader}
        <div class="card stack" data-toggle-ev="${esc(ev.id)}" style="cursor:pointer;">
          <div class="row">
            <div>
              <div style="font-weight:700;">${esc(title)} ${isReversed ? '<span class="badge reversal">Reversed</span>' : ""}</div>
              <div class="muted small">${esc(sub)}</div>
              <div class="muted small">${esc(formatTime(ev.effectiveAt))} · #${ev.sequence}</div>
            </div>
            <div class="row" style="gap:8px;">
              <button class="speak-btn" data-speak-ev="${esc(speakSummary)}" aria-label="Read entry aloud" title="Read aloud">${ICON_SPEAKER}</button>
              <div style="text-align:right;">
                <div class="tabular ${isReversal ? "delta-rev" : isPayment ? "delta-neg" : "delta-pos"}">
                  ${BigInt(ev.signedDeltaPaise) >= 0n ? "+" : ""}${formatPaise(ev.signedDeltaPaise)}
                </div>
                <span class="badge ${isPayment ? "payment" : isReversal ? "reversal" : ""}">${esc(ev.kind)}</span>
              </div>
            </div>
          </div>
          ${
            expanded
              ? `
            <div class="muted small" style="border-top:1px solid var(--border);padding-top:8px;">
              <div>Event ID: <code>${esc(ev.id)}</code></div>
              <div>Effective: ${esc(ev.effectiveAt)}</div>
              <div>Recorded: ${esc(ev.recordedAt)}</div>
              ${
                isOwner && !rev && !isReversal && !isReversed
                  ? `<button class="btn-secondary" style="margin-top:8px;" data-correct-ev="${esc(ev.id)}">Correct entry (reversal + replacement)</button>`
                  : ""
              }
            </div>
          `
              : ""
          }
        </div>
        ${summaryPill}
      `;
    })
    .join("");
}

function renderLedger() {
  const rel = state.activeRelationship;
  const isOwner =
    rel.myRole === "owner" ||
    rel.myRole === "staff" ||
    state.businesses.some((b) => b.id === rel.businessId && rel.customerUserId !== state.user?.id);
  const rev = rel.status === "revoked";
  const reversedIds = new Set(
    state.ledgerEvents.filter((e) => e.reversesEventId).map((e) => e.reversesEventId),
  );

  let running = 0n;
  const enriched = state.ledgerEvents.map((ev) => {
    const beforePaise = running;
    running += BigInt(ev.signedDeltaPaise);
    return { ev, beforePaise, afterPaise: running };
  });

  let lastSettledIdx = -1;
  for (let i = enriched.length - 1; i >= 0; i -= 1) {
    if (enriched[i].afterPaise === 0n) {
      lastSettledIdx = i;
      break;
    }
  }
  const settledEvents = lastSettledIdx >= 0 ? enriched.slice(0, lastSettledIdx + 1) : [];
  const activeEvents = lastSettledIdx >= 0 ? enriched.slice(lastSettledIdx + 1) : enriched;

  return `
    <div class="topbar">
      <button id="back-home-btn" class="back-btn" aria-label="Back to Home">← Back</button>
      <div class="row" style="flex:1;justify-content:flex-start;">
        ${renderAvatar(isOwner ? rel.customerAvatarUrl : null, isOwner ? rel.customerName || "Customer" : rel.businessName || "Business")}
        <div>
          <h2>${esc(isOwner ? rel.customerName || "Customer" : rel.businessName || "Business")}</h2>
          <div class="muted small">Shared ledger · ${esc(state.syncStatus)}</div>
        </div>
      </div>
      ${isOwner && !rev ? `<button id="disconnect-rel-btn" class="btn-ghost" style="color:var(--error);">Disconnect</button>` : ""}
    </div>

    <div class="accent-card">
      <strong>${esc(t("sharedBanner"))}</strong>
      <div class="muted small">${esc(t("confirmedHistory"))}</div>
    </div>

    ${
      settledEvents.length > 0
        ? `
      <div class="stack">
        <button id="toggle-settled-btn" class="list-item" style="background:var(--canvas);">
          <div>
            <div style="font-weight:700;">Settled history (${settledEvents.length} ${settledEvents.length === 1 ? "entry" : "entries"})</div>
            <div class="muted small">Previous cleared balance · Tap to ${state.showSettledHistory ? "hide" : "view date-by-date"}</div>
          </div>
          <span class="badge">${state.showSettledHistory ? "Hide ▴" : "History ▾"}</span>
        </button>
        ${state.showSettledHistory ? renderLedgerCards(settledEvents, reversedIds, isOwner, rev) : ""}
      </div>
    `
        : ""
    }

    <div class="stack">
      ${
        enriched.length === 0
          ? `<div class="card muted">No entries yet.</div>`
          : activeEvents.length === 0
            ? `<div class="card muted">All settled · ₹0 balance due. Tap History above to view previous entries, or record a new transaction below.</div>`
            : renderLedgerCards(activeEvents, reversedIds, isOwner, rev)
      }
    </div>

    <div class="accent-card row">
      <div>
        <div class="small muted" style="font-weight:700;">${esc(t("outstandingBalance"))}</div>
        <div class="tabular" style="font-size:28px;font-weight:800;">${formatPaise(state.ledgerSummary?.balancePaise || "0")}</div>
      </div>
      <div class="row" style="gap:8px;">
        <button class="speak-btn" data-speak-ev="Outstanding balance is ${esc(formatPaise(state.ledgerSummary?.balancePaise || "0"))}" aria-label="Read balance aloud">${ICON_SPEAKER}</button>
        <div class="muted small">${esc(t("amountDue"))}</div>
      </div>
    </div>

    ${
      isOwner && !rev
        ? `
      <div class="card stack" style="gap:12px;">
        <div class="row">
          <button id="mic-tx-btn" class="mic-btn ${state.recording ? "recording" : ""}" aria-label="Speak a transaction">${ICON_MIC}</button>
          <div style="flex:1;">
            <div style="font-weight:700;">${esc(state.recording ? t("stopRec") : t("speakTx"))}</div>
            <div class="muted small">${state.mode.voiceProvider === "none" ? "Offline mode · Use Wispr Flow or text below" : "Telugu · English · Mixed"}</div>
            <button id="goto-manual-btn" class="btn-ghost" style="padding-left:0;">${esc(t("enterManual"))}</button>
          </div>
        </div>
        <div class="stack" style="gap:6px;border-top:1px solid var(--border);padding-top:10px;">
          <label class="small muted" for="wispr-text-input">Wispr Flow / Text entry (${state.mode.voiceProvider === "none" ? "local parser" : "AI parser"})</label>
          <div class="row" style="gap:8px;">
            <input id="wispr-text-input" type="text" placeholder="e.g. 20 rice bags ₹300 or Paid 3000 PhonePe" style="flex:1;min-width:0;" />
            <button id="wispr-parse-btn" class="btn-secondary" style="white-space:nowrap;">Preview</button>
          </div>
        </div>
      </div>
    `
        : `
      <div class="card stack">
        <div style="font-weight:700;">${esc(t("viewOnly"))}</div>
        <div class="muted small">${esc(rev ? "This relationship is disconnected. History remains readable." : t("viewOnlySub"))}</div>
        ${
          isOwner && rev
            ? `<div class="grid-2" style="margin-top:4px;">
                <button id="reconnect-rel-btn" class="btn-primary">Reconnect</button>
                <button id="delete-rel-btn" class="btn-danger" ${BigInt(state.ledgerSummary?.balancePaise || "0") !== 0n ? "disabled" : ""}>Delete chat</button>
              </div>`
            : ""
        }
      </div>
    `
    }
  `;
}

function renderVoiceReview() {
  const d = state.activeDraft;
  if (!d) return `<div class="card">No draft selected.</div>`;
  const hasUnclear = (d.uncertainties || []).length > 0;
  const lines = d.payload.kind === "purchase" ? (d.payload.lines || []) : [];

  return `
    <div class="topbar">
      <button id="back-ledger-btn" class="back-btn" aria-label="Back to Ledger">← Back</button>
      <div style="flex:1;">
        <h2>${esc(t("reviewTitle"))}</h2>
        <div class="muted small">Draft rev ${d.revision} · Not saved</div>
      </div>
    </div>

    <div class="accent-card stack">
      <div class="small muted" style="font-weight:700;">TRANSCRIPT</div>
      <textarea id="draft-transcript" rows="2">${esc(d.transcript || "")}</textarea>
    </div>

    ${
      hasUnclear
        ? `<div class="error-banner">${d.uncertainties.map((u) => `<div><strong>${esc(u.field)}:</strong> ${esc(u.reason)}</div>`).join("")}</div>`
        : ""
    }

    <div class="card stack">
      ${
        d.payload.kind === "purchase" && lines.length
          ? lines
              .map(
                (line, idx) => `
        <div class="stack" data-draft-line="${idx}" style="${idx > 0 ? "border-top:1px solid var(--border);padding-top:12px;margin-top:4px;" : ""}">
          ${lines.length > 1 ? `<div class="small muted" style="font-weight:700;">Item ${idx + 1}</div>` : ""}
          <label class="small muted">Item / Product</label>
          <input id="draft-desc-${idx}" value="${esc(line.description)}" />
          <div class="grid-2">
            <div>
              <label class="small muted">Quantity</label>
              <input id="draft-qty-${idx}" value="${esc(line.quantity)}" />
            </div>
            <div>
              <label class="small muted">Unit</label>
              <input id="draft-unit-${idx}" value="${esc(line.unit)}" />
            </div>
          </div>
          <label class="small muted">Buying price per ${esc(line.unit)} (₹)</label>
          <input id="draft-price-rs-${idx}" value="${esc((Number(line.unitPricePaise) / 100).toString())}" />
          <div class="muted small">Preview: ${esc(line.quantity)} ${esc(line.unit)} × ₹${esc((Number(line.unitPricePaise) / 100).toString())}${line.lineTotalPaise ? ` = <strong>${formatPaise(line.lineTotalPaise)}</strong>` : ""}</div>
        </div>
      `,
              )
              .join("")
          : `
        <label class="small muted">Payment amount (₹)</label>
        <input id="draft-pay-rs" value="${esc((Number(d.calculatedTotalPaise) / 100).toString())}" />
        <label class="small muted">Method</label>
        <select id="draft-method">
          ${["cash", "phonepe", "bank_transfer", "other"]
            .map((m) => `<option value="${m}" ${d.payload.method === m ? "selected" : ""}>${m}</option>`)
            .join("")}
        </select>
      `
      }
      <button id="update-draft-btn" class="btn-secondary">Recalculate preview</button>
    </div>

    <div class="card stack">
      <div class="row"><span class="muted">Calculated total</span><strong class="tabular" style="font-size:22px;">${formatPaise(d.calculatedTotalPaise)}</strong></div>
      <div class="row"><span class="muted">Projected outstanding</span><strong class="tabular">${formatPaise(d.projectedBalancePaise)}</strong></div>
    </div>

    <div class="stack">
      <div class="card row" style="gap:8px;padding:10px 12px;">
        <input id="wispr-correct-input" type="text" placeholder="Type/dictate correction (e.g. Actually 250 per bag)" style="flex:1;min-width:0;" />
        <button id="wispr-correct-btn" class="btn-secondary" style="white-space:nowrap;">Apply</button>
      </div>
      <button id="mic-correct-btn" class="btn-secondary">${esc(state.recording ? t("stopRec") : t("speakCorrection"))}</button>
      <button id="confirm-draft-btn" class="btn-primary" ${hasUnclear || state.busy ? "disabled" : ""}>${esc(t("confirmSave"))}</button>
      <button id="discard-draft-btn" class="btn-ghost">${esc(t("discard"))}</button>
    </div>
  `;
}

function renderManualEntry() {
  return `
    <div class="topbar">
      <button id="back-ledger-btn" class="back-btn" aria-label="Back to Ledger">← Back</button>
      <h2>Manual entry</h2>
      <span style="width:64px;"></span>
    </div>

    <div class="card stack">
      <label class="small muted">Type</label>
      <select id="manual-type">
        <option value="purchase">Purchase</option>
        <option value="payment">Payment</option>
        <option value="settle_all">Settle all (${formatPaise(state.ledgerSummary?.balancePaise || "0")})</option>
      </select>

      <div id="manual-purchase-fields" class="stack">
        <input id="man-desc" placeholder="Item (e.g. Rice bags)" value="Rice bags" />
        <div class="grid-2">
          <input id="man-qty" placeholder="Quantity (e.g. 10)" value="10" />
          <input id="man-unit" placeholder="Unit (bag, kg...)" value="bag" />
        </div>
        <input id="man-price" placeholder="Price per unit in ₹ (e.g. 250)" />
      </div>

      <div id="manual-payment-fields" class="stack" hidden>
        <input id="man-pay-amt" placeholder="Amount in ₹ (e.g. 3000)" />
        <select id="man-pay-method">
          <option value="cash">Cash</option>
          <option value="phonepe">PhonePe</option>
          <option value="bank_transfer">Bank transfer</option>
          <option value="other">Other</option>
        </select>
      </div>

      <button id="submit-manual-btn" class="btn-primary">Confirm & save</button>
    </div>
  `;
}

function renderCorrectEvent() {
  const ev = state.correctingEvent;
  if (!ev) return "";
  const firstLine = (ev.lines || ev.purchaseLines || [])[0];
  return `
    <div class="topbar">
      <button id="back-ledger-btn" class="back-btn" aria-label="Back to Ledger">← Back</button>
      <h2>Correct entry #${ev.sequence}</h2>
      <span style="width:64px;"></span>
    </div>
    <div class="card stack">
      <p class="muted small">Creates an atomic reversal of #${ev.sequence} (${formatPaise(ev.signedDeltaPaise)}) plus a replacement entry.</p>
      <input id="corr-reason" placeholder="Reason for correction (required)" />
      <input id="corr-desc" placeholder="Replacement item description" value="${esc(firstLine?.description || "Rice bags")}" />
      <div class="grid-2">
        <input id="corr-qty" placeholder="Quantity" value="${esc(firstLine ? (firstLine.quantity ?? formatQty(firstLine.quantityMilli)) : "1")}" />
        <input id="corr-unit" placeholder="Unit" value="${esc(firstLine?.unit || "bag")}" />
      </div>
      <input id="corr-price" placeholder="Replacement price per unit in ₹" />
      <button id="submit-corr-btn" class="btn-primary">Post reversal + replacement</button>
    </div>
  `;
}

function renderAnalytics() {
  const ana = state.analytics;
  const maxVal = Math.max(
    1,
    ...(ana?.dailySeries || []).map((d) => Math.max(Number(d.salesPaise), Number(d.receivedPaise))),
  );
  return `
    <div class="topbar">
      <h1>${esc(t("analytics"))}</h1>
    </div>
    <div class="card grid-2" style="gap: 10px;">
      <select id="ana-period" style="width:100%;min-width:0;">
        <option value="this_month" ${state.analyticsPeriod === "this_month" ? "selected" : ""}>This month</option>
        <option value="last_30_days" ${state.analyticsPeriod === "last_30_days" ? "selected" : ""}>Last 30 days</option>
        <option value="all_time" ${state.analyticsPeriod === "all_time" ? "selected" : ""}>All time</option>
        <option value="custom_month" ${state.analyticsPeriod === "custom_month" ? "selected" : ""}>Pick month</option>
      </select>
      <input id="ana-month" type="month" value="${esc(state.analyticsMonth)}" style="width:100%;min-width:0;" aria-label="Pick month" />
    </div>
    ${
      !ana
        ? `<div class="card muted">Create a business to view analytics.</div>`
        : `
      <div class="grid-2">
        <div class="card"><div class="muted small">Sales</div><div class="tabular" style="font-size:22px;font-weight:700;">${formatPaise(ana.salesPaise)}</div></div>
        <div class="card"><div class="muted small">Received</div><div class="tabular" style="font-size:22px;font-weight:700;">${formatPaise(ana.receivedPaise)}</div></div>
      </div>
      <div class="card stack">
        <h3>Daily breakdown${ana.month ? ` (${esc(ana.month)})` : ""}</h3>
        ${
          ana.dailySeries.length === 0
            ? `<div class="muted small">No recorded transactions in this period.</div>`
            : `<div class="bar-chart">${ana.dailySeries
                .map(
                  (d) => `
              <div class="bar-row">
                <span class="small muted">${esc(d.date)}</span>
                <div class="bar-track"><div class="bar-fill-sales" style="width:${Math.round((Number(d.salesPaise) / maxVal) * 100)}%"></div></div>
                <span class="tabular small" style="text-align:right;">+${formatPaise(d.salesPaise)} / −${formatPaise(d.receivedPaise)}</span>
              </div>
            `,
                )
                .join("")}</div>`
        }
      </div>
    `
    }
  `;
}

function renderProfile() {
  return `
    <h1>${esc(t("profile"))}</h1>
    <div class="card stack">
      <div class="row" style="justify-content:flex-start;gap:16px;">
        ${renderAvatar(state.user.avatarUrl, state.user.displayName || state.user.email, true)}
        <div class="stack" style="gap:6px;flex:1;">
          <div style="font-weight:700;">${esc(state.user.displayName || "Your Photo")}</div>
          <div class="muted small">${esc(state.user.email)}</div>
          <label class="btn btn-secondary" style="min-height:40px;padding:8px 12px;font-size:13px;width:fit-content;">
            Upload / Take Photo
            <input id="avatar-file-input" type="file" accept="image/*" capture="user" hidden />
          </label>
        </div>
      </div>
      <label class="small muted">Display name</label>
      <input id="prof-name" value="${esc(state.user.displayName || "")}" />
      <label class="small muted">Language</label>
      <select id="prof-lang">
        <option value="en" ${state.user.language === "en" ? "selected" : ""}>English</option>
        <option value="te" ${state.user.language === "te" ? "selected" : ""}>తెలుగు (Telugu)</option>
      </select>
      <button id="save-prof-btn" class="btn-primary">Save profile</button>
    </div>

    <div class="card stack">
      <label class="small muted">Active role view</label>
      <div class="grid-2">
        <button id="role-owner-btn" class="${state.role === "owner" ? "btn-primary" : "btn-secondary"}">Business Owner</button>
        <button id="role-cust-btn" class="${state.role === "customer" ? "btn-primary" : "btn-secondary"}">Customer</button>
      </div>
      <label class="small muted">Theme</label>
      <button id="toggle-theme-btn" class="btn-secondary">Toggle Light / Dark theme</button>
    </div>

    <div class="stack">
      <button id="logout-btn" class="btn-secondary">${esc(t("signOut"))}</button>
      <button id="delete-acct-btn" class="btn-danger">${esc(t("deleteAccount"))}</button>
    </div>
  `;
}

function renderBottomNav() {
  return `
    <nav class="bottom-nav">
      <button class="${state.tab === "home" ? "active" : ""}" data-nav="home">${ICON_HOME}<span>${esc(t("home"))}</span></button>
      <button class="${state.tab === "analytics" ? "active" : ""}" data-nav="analytics">${ICON_CHART}<span>${esc(state.role === "owner" ? t("analytics") : t("history"))}</span></button>
      <button class="${state.tab === "profile" ? "active" : ""}" data-nav="profile">${ICON_USER}<span>${esc(t("profile"))}</span></button>
    </nav>
  `;
}

function rupeesToPaiseStr(rupeesStr) {
  const cleaned = rupeesStr.replace(/[,\s]/g, "").trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) throw new Error("Enter a valid rupee amount.");
  const [w, f = ""] = cleaned.split(".");
  return (BigInt(w) * 100n + BigInt(f.padEnd(2, "0"))).toString();
}

function bindEvents() {
  document.querySelectorAll("[data-nav]").forEach((el) => {
    el.onclick = () => {
      stopStream();
      state.tab = el.getAttribute("data-nav");
      state.error = null;
      render();
    };
  });

  const bindClick = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.onclick = fn;
  };

  bindClick("switch-role-btn", () => {
    state.role = "customer";
    render();
  });

  bindClick("create-biz-btn", async () => {
    try {
      const displayName = document.getElementById("new-biz-name").value.trim();
      await apiFetch("/businesses", { method: "POST", body: JSON.stringify({ displayName }) });
      await loadDashboardData();
      render();
    } catch (e) {
      state.error = e.message;
      render();
    }
  });

  const searchEl = document.getElementById("cust-search");
  if (searchEl) {
    searchEl.oninput = (e) => {
      state.searchQuery = e.target.value;
      render();
    };
  }

  bindClick("goto-connect-btn", () => {
    stopQrScan();
    state.tab = "connect";
    render();
  });
  bindClick("home-scan-btn", () => {
    void startQrScan();
  });
  bindClick("toggle-scan-btn", () => {
    if (state.scanningQr) {
      stopQrScan();
      render();
    } else {
      void startQrScan();
    }
  });
  bindClick("goto-connect-btn-2", () => {
    stopQrScan();
    state.tab = "connect";
    render();
  });
  bindClick("empty-connect-btn", () => {
    stopQrScan();
    state.tab = "connect";
    render();
  });
  bindClick("home-mic-btn", async () => {
    const biz = state.businesses.find((b) => b.id === state.activeBusinessId);
    const first = state.relationships.find((r) => r.businessId === biz?.id);
    if (first) {
      await openLedger(first);
      await toggleRecording(false);
    }
  });
  bindClick("back-home-btn", async () => {
    stopStream();
    stopQrScan();
    state.tab = "home";
    await loadDashboardData();
    render();
  });
  bindClick("back-ledger-btn", () => {
    state.tab = "ledger";
    render();
  });

  bindClick("gen-invite-btn", async () => {
    try {
      const res = await apiFetch(`/businesses/${state.activeBusinessId}/invitations`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      state.inviteResult = res.invitation;
      render();
    } catch (e) {
      state.error = e.message;
      render();
    }
  });

  bindClick("share-invite-btn", async () => {
    const input = document.getElementById("invite-link-input");
    if (!input) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Smart Voice Khata",
          text: "Join my shared Smart Voice Khata ledger:",
          url: input.value,
        });
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(input.value);
      const btn = document.getElementById("share-invite-btn");
      if (btn) btn.textContent = "Copied link!";
    }
  });

  bindClick("download-qr-btn", async () => {
    const svg = state.inviteResult?.qrSvg;
    if (!svg) return;
    const img = new Image();
    const svgUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 440;
      canvas.height = 440;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, 440, 440);
      ctx.drawImage(img, 20, 20, 400, 400);
      const a = document.createElement("a");
      a.download = "khata-invite-qr.png";
      a.href = canvas.toDataURL("image/png");
      a.click();
    };
    img.src = svgUrl;
  });

  bindClick("copy-invite-btn", async () => {
    const input = document.getElementById("invite-link-input");
    if (input && navigator.clipboard) {
      await navigator.clipboard.writeText(input.value);
      const btn = document.getElementById("copy-invite-btn");
      if (btn) btn.textContent = "Copied!";
    }
  });

  bindClick("disconnect-rel-btn", async () => {
    if (!confirm("Disconnect this customer? New entries will be blocked, while confirmed history remains readable.")) return;
    try {
      await apiFetch(`/relationships/${state.activeRelationship.id}/disconnect`, { method: "POST" });
      await loadDashboardData();
      state.activeRelationship = state.relationships.find((r) => r.id === state.activeRelationship.id) || state.activeRelationship;
      render();
    } catch (e) {
      state.error = e.message;
      render();
    }
  });

  bindClick("reconnect-rel-btn", async () => {
    try {
      await apiFetch(`/relationships/${state.activeRelationship.id}/reconnect`, { method: "POST" });
      await loadDashboardData();
      state.activeRelationship = state.relationships.find((r) => r.id === state.activeRelationship.id) || state.activeRelationship;
      render();
    } catch (e) {
      state.error = e.message;
      render();
    }
  });

  bindClick("delete-rel-btn", async () => {
    if (!confirm("Delete this disconnected chat permanently?")) return;
    try {
      await apiFetch(`/relationships/${state.activeRelationship.id}`, { method: "DELETE" });
      state.activeRelationship = null;
      state.tab = "home";
      await loadDashboardData();
      render();
    } catch (e) {
      state.error = e.message;
      render();
    }
  });

  bindClick("toggle-theme-btn", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    applyTheme(cur === "dark" ? "light" : "dark");
  });

  bindClick("accept-invite-btn", async () => {
    try {
      const token = extractInviteToken(document.getElementById("accept-token-input").value);
      await apiFetch("/invitations/accept", { method: "POST", body: JSON.stringify({ token }) });
      state.pendingInviteToken = "";
      history.replaceState({}, "", "/");
      await loadDashboardData();
      state.role = "customer";
      state.tab = "home";
      render();
    } catch (e) {
      state.error = e.message;
      render();
    }
  });

  document.querySelectorAll("[data-open-rel]").forEach((el) => {
    el.onclick = () => {
      const id = el.getAttribute("data-open-rel");
      const rel = state.relationships.find((r) => r.id === id);
      if (rel) void openLedger(rel);
    };
  });
  document.querySelectorAll("[data-open-cust-ledger]").forEach((el) => {
    el.onclick = () => {
      const id = el.getAttribute("data-open-cust-ledger");
      const rel = state.relationships.find((r) => r.id === id);
      if (rel) void openLedger(rel);
    };
  });

  bindClick("toggle-settled-btn", () => {
    state.showSettledHistory = !state.showSettledHistory;
    render();
  });

  document.querySelectorAll("[data-speak-ev]").forEach((el) => {
    el.onclick = (e) => {
      e.stopPropagation();
      speakEntryText(el.getAttribute("data-speak-ev") || "");
    };
  });

  document.querySelectorAll("[data-toggle-ev]").forEach((el) => {
    el.onclick = (e) => {
      if (e.target.closest("[data-correct-ev]") || e.target.closest("[data-speak-ev]")) return;
      const id = el.getAttribute("data-toggle-ev");
      state.expandedEventId = state.expandedEventId === id ? null : id;
      render();
    };
  });

  document.querySelectorAll("[data-correct-ev]").forEach((el) => {
    el.onclick = () => {
      const id = el.getAttribute("data-correct-ev");
      state.correctingEvent = state.ledgerEvents.find((x) => x.id === id) || null;
      state.tab = "correct-event";
      render();
    };
  });

  bindClick("mic-tx-btn", () => toggleRecording(false));
  bindClick("banner-stop-btn", () => toggleRecording(false));
  bindClick("mic-correct-btn", () => toggleRecording(true));
  bindClick("wispr-correct-btn", () => {
    const val = document.getElementById("wispr-correct-input")?.value || "";
    void parseTextToDraft(val, true);
  });
  bindClick("wispr-parse-btn", () => {
    const val = document.getElementById("wispr-text-input")?.value || "";
    void parseTextToDraft(val, false);
  });
  const wisprInput = document.getElementById("wispr-text-input");
  if (wisprInput) {
    wisprInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void parseTextToDraft(wisprInput.value, false);
      }
    };
  }
  bindClick("goto-manual-btn", () => {
    state.tab = "manual";
    render();
  });

  const manType = document.getElementById("manual-type");
  if (manType) {
    manType.onchange = () => {
      const p = document.getElementById("manual-purchase-fields");
      const pay = document.getElementById("manual-payment-fields");
      p.hidden = manType.value !== "purchase";
      pay.hidden = manType.value === "purchase";
      document.getElementById("man-pay-amt").hidden = manType.value === "settle_all";
    };
  }

  bindClick("submit-manual-btn", async () => {
    if (state.busy) return;
    state.busy = true;
    render();
    try {
      const type = document.getElementById("manual-type").value;
      const effectiveAt = new Date().toISOString();
      let body;
      if (type === "purchase") {
        body = {
          type: "purchase",
          effectiveAt,
          lines: [
            {
              description: document.getElementById("man-desc").value.trim(),
              quantity: document.getElementById("man-qty").value.trim(),
              unit: document.getElementById("man-unit").value.trim(),
              unitPricePaise: rupeesToPaiseStr(document.getElementById("man-price").value),
            },
          ],
        };
      } else if (type === "payment") {
        body = {
          type: "payment",
          effectiveAt,
          amountPaise: rupeesToPaiseStr(document.getElementById("man-pay-amt").value),
          method: document.getElementById("man-pay-method").value,
        };
      } else {
        body = {
          type: "settle_all",
          effectiveAt,
          method: document.getElementById("man-pay-method").value,
          assertedAmountPaise: state.ledgerSummary.balancePaise,
        };
      }
      await apiFetch(`/ledgers/${state.activeRelationship.ledgerId}/commands`, {
        method: "POST",
        headers: { "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify(body),
      });
      state.tab = "ledger";
      await refreshLedger();
    } catch (e) {
      state.error = e.message;
      render();
    } finally {
      state.busy = false;
      render();
    }
  });

  bindClick("update-draft-btn", async () => {
    try {
      const d = state.activeDraft;
      const transcript = document.getElementById("draft-transcript").value;
      let payload;
      if (d.payload.kind === "purchase") {
        payload = {
          kind: "purchase",
          effectiveAt: d.payload.effectiveAt,
          lines: (d.payload.lines || []).map((_, idx) => ({
            description: document.getElementById(`draft-desc-${idx}`).value.trim(),
            quantity: document.getElementById(`draft-qty-${idx}`).value.trim(),
            unit: document.getElementById(`draft-unit-${idx}`).value.trim(),
            unitPricePaise: rupeesToPaiseStr(document.getElementById(`draft-price-rs-${idx}`).value),
          })),
        };
      } else {
        payload = {
          kind: "payment",
          effectiveAt: d.payload.effectiveAt,
          amountPaise: rupeesToPaiseStr(document.getElementById("draft-pay-rs").value),
          method: document.getElementById("draft-method").value,
        };
      }
      const remainingUncertainties = (d.uncertainties || []).filter((u) => u.field === "customerRef");
      const res = await apiFetch(`/drafts/${d.id}`, {
        method: "PATCH",
        body: JSON.stringify({ transcript, payload, uncertainties: remainingUncertainties }),
      });
      state.activeDraft = res.draft;
      state.error = null;
      render();
    } catch (e) {
      state.error = e.message;
      render();
    }
  });

  bindClick("confirm-draft-btn", async () => {
    try {
      const d = state.activeDraft;
      await apiFetch(`/drafts/${d.id}/confirm`, {
        method: "POST",
        headers: { "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({
          revision: d.revision,
          expectedVersion: state.ledgerSummary?.version ?? d.currentLedgerVersion,
        }),
      });
      state.activeDraft = null;
      state.tab = "ledger";
      await refreshLedger();
    } catch (e) {
      state.error = e.message;
      render();
    } finally {
      state.busy = false;
      render();
    }
  });

  bindClick("discard-draft-btn", async () => {
    if (state.activeDraft) {
      await apiFetch(`/drafts/${state.activeDraft.id}`, { method: "DELETE" });
      state.activeDraft = null;
    }
    state.tab = "ledger";
    render();
  });

  bindClick("submit-corr-btn", async () => {
    try {
      const ev = state.correctingEvent;
      await apiFetch(`/ledgers/${state.activeRelationship.ledgerId}/corrections`, {
        method: "POST",
        headers: { "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({
          targetEventId: ev.id,
          reason: document.getElementById("corr-reason").value.trim(),
          effectiveAt: new Date().toISOString(),
          replacement: {
            type: "purchase",
            effectiveAt: ev.effectiveAt,
            lines: [
              {
                description: document.getElementById("corr-desc").value.trim(),
                quantity: document.getElementById("corr-qty").value.trim(),
                unit: document.getElementById("corr-unit").value.trim(),
                unitPricePaise: rupeesToPaiseStr(document.getElementById("corr-price").value),
              },
            ],
          },
        }),
      });
      state.correctingEvent = null;
      state.tab = "ledger";
      await refreshLedger();
    } catch (e) {
      state.error = e.message;
      render();
    } finally {
      state.busy = false;
      render();
    }
  });

  const anaPeriod = document.getElementById("ana-period");
  if (anaPeriod) {
    anaPeriod.onchange = async () => {
      state.analyticsPeriod = anaPeriod.value;
      await loadDashboardData();
      render();
    };
  }

  const anaMonth = document.getElementById("ana-month");
  if (anaMonth) {
    anaMonth.onchange = async () => {
      if (!anaMonth.value) return;
      state.analyticsMonth = anaMonth.value;
      state.analyticsPeriod = "custom_month";
      await loadDashboardData();
      render();
    };
  }

  const avatarInput = document.getElementById("avatar-file-input");
  if (avatarInput) {
    avatarInput.onchange = async () => {
      const file = avatarInput.files?.[0];
      if (!file) return;
      try {
        state.busy = true;
        render();
        const img = await createImageBitmap(file);
        const canvas = document.createElement("canvas");
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext("2d");
        const size = Math.min(img.width, img.height);
        const sx = (img.width - size) / 2;
        const sy = (img.height - size) / 2;
        ctx.drawImage(img, sx, sy, size, size, 0, 0, 256, 256);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
        const form = new FormData();
        form.append("photo", blob, "avatar.jpg");
        const res = await apiFetch("/me/avatar", { method: "POST", body: form });
        state.user = res.user;
      } catch (e) {
        state.error = e.message;
      } finally {
        state.busy = false;
        render();
      }
    };
  }

  bindClick("save-prof-btn", async () => {
    try {
      const displayName = document.getElementById("prof-name").value.trim();
      const language = document.getElementById("prof-lang").value;
      const res = await apiFetch("/me", {
        method: "PATCH",
        body: JSON.stringify({ displayName, language }),
      });
      state.user = res.user;
      render();
    } catch (e) {
      state.error = e.message;
      render();
    }
  });

  bindClick("role-owner-btn", () => {
    state.role = "owner";
    state.tab = "home";
    render();
  });
  bindClick("role-cust-btn", () => {
    state.role = "customer";
    state.tab = "home";
    render();
  });

  bindClick("logout-btn", async () => {
    stopStream();
    if (state.auth?.refreshToken) {
      await fetch("/auth/logout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: state.auth.refreshToken }),
      }).catch(() => {});
    }
    saveAuth(null);
    state.user = null;
    render();
  });

  bindClick("delete-acct-btn", async () => {
    if (!confirm("Delete your account and anonymize personal details? Ledger history remains immutable.")) return;
    await apiFetch("/me", { method: "DELETE" });
    saveAuth(null);
    state.user = null;
    render();
  });
}

bootstrap();
