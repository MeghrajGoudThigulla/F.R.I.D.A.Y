# F.R.I.D.A.Y Job Clipper (Manifest V3)

Standalone, **user-click only** browser extension for Chrome / Edge / Brave.

## Privacy & ToS Guarantees
- Minimal permissions: `activeTab`, `scripting`, `clipboardWrite` only.
- **No** `<all_urls>` host permission.
- **No** background service worker crawling, **no** cookie access, **no** automated scraping.
- Strips hidden DOM nodes (`display:none`, `visibility:hidden`, `opacity:0`, `font-size:0`, `aria-hidden="true"`, white-on-white text) and zero-width characters **inside the active tab** before copying sanitized JSON to your clipboard.

## Load Unpacked (Developer Mode)
1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select `extensions/friday-clipper/`.
4. Open any job posting tab, click the **F.R.I.D.A.Y Job Clipper** icon, and press **Clip Active Tab**.
5. Paste the copied JSON into F.R.I.D.A.Y's Job Matcher tab.
