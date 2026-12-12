# Quantum-Learn-A-Thon — OD attendance

Static site (`docs/`, served by GitHub Pages at https://quantum-learn-a-thon.github.io/attendance/) where VIT Chennai participants log in with their team credentials, pick their name and list the classes they miss on 14 Dec 2026 (FFCS slots + faculty details).

- `docs/` — the site (plain HTML/CSS/JS). Backend URL: `ENDPOINT` in `docs/app.js`. Add `?demo` to the URL to try it without the backend (login `QLT-DEMO01` / `ABCD-EFGH-JKLM`).
- `backend/Code.gs` — Apps Script bound to its own OD Google Sheet. Reads logins live from the registration Sheet's `Registrations` tab and writes to `OD - by student` (faculty format) and `OD - by course`.
