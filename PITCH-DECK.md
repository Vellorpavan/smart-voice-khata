# Smart Voice Khata — Pitch Deck
**Round 2 Submission · Wispr Flow Hackathon**  
**Live App:** https://smart-voice-khata.vercel.app  
**GitHub:** https://github.com/Vellorpavan/smart-voice-khata  

---

## 1. Problem and Solution

### The Problem
Across India, millions of local shopkeepers, rice/flour mills, and wholesale merchants still track daily customer credit (*khata* / *udhaar*) in paper notebooks or single-device apps.
- **Unilateral & Dispute-Prone:** Only the shopkeeper holds the notebook; customers cannot see their running balance or itemized history until settlement, causing frequent disputes.
- **High Friction for Busy & Low-Literacy Users:** Typing item names, quantities, rates, and payment methods in English on small phone keyboards is slow during peak hours and inaccessible for many rural merchants and customers.
- **No Audit Trail:** Paper edits, crossed-out prices, and forgotten partial payments erode trust on both sides.

### Our Solution: Smart Voice Khata
A **voice-first, shared, deterministic credit ledger** where the shop owner and customer see the exact same chronological history in real time:
- **Speak in Your Own Language:** Record transactions naturally in **Telugu, English, or code-mixed speech** (or dictate via **Wispr Flow**), e.g., *"20 rice bags ₹300"* or *"Paid 3,000 through PhonePe"*.
- **Preview & Correct Before Saving:** AI extracts structured fields into a draft (`20 × ₹300 = ₹6,000`), lets the owner correct prices verbally or by text (`"Actually 250 per bag"` → `₹5,000`), and **only commits when the owner explicitly confirms**.
- **Deterministic Money Math:** All totals, running balances, and reversal-based corrections are computed by deterministic server-side integer-paise (`BigInt`) logic — **never by an LLM**.
- **Built for Low-Literacy Clarity:**
  - **Profile Photos** on customer cards and ledger headers so users recognize people by face, not just names.
  - **One-Tap Speaker (`🔊`)** on every transaction card and balance to read entries aloud.
  - **WhatsApp-Style Shared Timeline:** Item/qty/rate/date/time on the left, signed amount (`+₹6,000` / `−₹3,000`) on the right, running balance at the bottom, and automatic settled-history collapse when balance hits `₹0`.
  - **Instant QR & Share Invite:** Customers scan a QR or tap a shared WhatsApp link to auto-connect to their shared ledger.

---

## 2. Who It Is For

### Target Users
1. **Primary Payers / Creators (Merchants):** Kirana (grocery) store owners, rice and flour mills, agricultural input dealers, hardware shops, and local wholesalers who sell on recurring credit.
2. **End Users (Customers):** Households, farmers, small contractors, and repeat buyers who buy on credit throughout the month and settle via cash or UPI/PhonePe.

### Market Size
- **India Total Addressable Market (TAM):** Over **63 million MSMEs** in India, including **12–15 million kirana stores and local retail/agri-mill merchants** where informal credit (*khata*) drives daily repeat business.
- **Customer Network Multiplier:** Each active merchant serves **30–150 regular credit customers**, representing **300M+ repeat credit relationships** nationwide.
- **Initial Beachhead (SOM):** Regional-language merchants in **Andhra Pradesh & Telangana** (Telugu + English code-mixed speakers, ~80M+ Telugu speakers), expanding later to Hindi, Tamil, Kannada, and Marathi.

---

## 3. What It Depends On (Dependencies & Fallback Strategy)

### Core Dependencies
| Layer | Dependency | Purpose |
|---|---|---|
| **Voice & Speech AI** | **Sarvam AI** (`saaras:v4` STT + `sarvam-105b-conversations`) | Transcribing & structuring Telugu, English, and mixed-language audio clips |
| **OS-Level Dictation** | **Wispr Flow** | Hands-free voice-to-text dictation directly into transaction & correction inputs |
| **Database & Auth** | **Supabase** (PostgreSQL 17 + Google OAuth) | Canonical ledger storage, ACID transactions, and user authentication |
| **Hosting** | **Vercel** (production) & **Docker** (portable) | Serverless web/API hosting and 1-command self-hosted deployment |

### What Happens If External Services Get Costly or Stop Working?
Smart Voice Khata is engineered with **strict provider isolation** so no single external vendor can halt business operations or corrupt money math:
1. **If Sarvam AI gets costly or goes down:**
   - The `VoiceProviderBundle` adapter can be swapped to any STT/LLM provider without touching ledger or UI code.
   - **Zero-downtime offline fallback:** Users can immediately dictate via **Wispr Flow** (or type) into the built-in **local deterministic rule parser** (`POST /drafts/parse-text`) or use the **full manual entry form** — both work with **zero external AI keys**.
2. **If an AI model hallucinates numbers or prompt-injection occurs:**
   - Every AI response must pass `.strict()` Zod schema validation, cannot write to `ledger_events`, and never computes totals. Missing or ambiguous fields force human review.
3. **If Vercel or Supabase pricing/limits change:**
   - Standard PostgreSQL SQL migrations (`001`–`003`) and our `Dockerfile` + `docker-compose.yml` allow moving the entire stack to any VPS, Render, Railway, or self-hosted server in minutes with `docker compose up --build`.

---

## 4. Launch Plan

### Phase 1: Local Merchant Seeding (Weeks 1–4)
- **Direct Field Onboarding:** Visit 25–50 rice mills, kirana stores, and agri-traders in local markets (starting in Andhra Pradesh/Telangana) and set up their shop profile + photo in under 2 minutes.
- **Built-in B2B → B2C Viral Loop:** Each shop owner shares their **QR code or WhatsApp invite link** with 10–30 regular credit customers. Every customer who joins sees their live shared balance and becomes an organic advocate requesting other local shops to use the same khata.

### Phase 2: Retention & Regional Expansion (Months 2–3)
- **Habit Loops:** Monthly Analytics with historical month-picker, settled-cycle archiving, and Telugu voice read-aloud (`🔊`) make daily reconciliation faster than paper.
- **Community & Merchant Associations:** Partner with local trader associations and mill cooperatives to distribute printable QR counter standees (`Download QR`).

### Phase 3: Sustainable Growth & Monetization (Months 4–6)
- **Freemium Model:** Keep core shared ledger, QR connect, and manual/Wispr Flow entry **100% free** for both owners and customers to maximize network density.
- **Pro Merchant Tier (₹99–₹199/month):** Unlimited Sarvam AI regional voice minutes, multi-staff permissions, downloadable PDF/WhatsApp monthly statements, and automated payment due reminders.
