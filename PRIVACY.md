# Privacy & Data Handling Notice

**Last updated:** December 30, 2026

F.R.I.D.A.Y is built as a **zero-backend, local-first** application. Your resume, evidence ledger, job postings, tailored documents, and CRM pipeline are stored exclusively in your own browser (`IndexedDB`) on your device.

## Summary of Data Storage & Network Calls
- **Zero server storage:** F.R.I.D.A.Y does **not** operate a database that stores your resumes, credentials, or personal data.
- **No tracking or analytics:** No third-party cookies, ad trackers, or telemetry beacons are bundled.
- **External requests occur ONLY if you explicitly enable them:**
  1. **BYOK AI Providers** (Google Gemini, Groq, OpenRouter, or your Custom OpenAI-compatible endpoint) — prompts are sent directly from your browser using your own API key, with PII redaction applied before transmission.
  2. **Public ATS Watchlist Connectors** (Greenhouse, Lever, Ashby, Recruitee, Workable, Jobicy, Arbeitnow, Remotive) — read-only `GET` requests for public job listings.
  3. **Optional Encrypted Cloud Sync** — disabled unless explicitly configured by you.

## Encryption & Key Storage
- **BYOK API Keys:** Sealed at rest in `IndexedDB` using a non-extractable Web Crypto `AES-GCM-256` key stored in a dedicated keystore database.
- **Vault Backups:** Exported backups are encrypted client-side with `PBKDF2` (600,000 iterations) + `AES-GCM-256` using a passphrase only you know.

## Rights Under India DPDP Act 2023, GDPR & CCPA
Because all personal data remains on your device under your direct control:
- **Access & Portability:** Export your entire vault anytime from **Settings** (encrypted JSON) or export your CRM pipeline as CSV/JSON.
- **Erasure:** Clearing browser storage or deleting a persona permanently erases your data immediately with zero server copies left behind.
- **Purpose Limitation:** Data is only ever sent outside your device to the exact external API endpoint you choose to enable.

## Third-Party Data Attributions
- **O*NET 31.0 Database:** U.S. Department of Labor, Employment and Training Administration (USDOL/ETA), used under CC BY 4.0.
- **ESCO v1.2.1 Classification:** European Commission.
- **Self-Hosted Fonts:** Plus Jakarta Sans & JetBrains Mono via `@fontsource` (SIL Open Font License).
