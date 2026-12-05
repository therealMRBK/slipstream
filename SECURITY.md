# Security
Slipstream shows location history, so it is built to be safe by default.
- Read-only: every database connection runs with `default_transaction_read_only=on`; the browser can only request named queries, never SQL. A read-only DB role is recommended (the wizard shows the SQL).
- First-run takeover protection: the wizard needs a one-time code printed in the server log; afterwards it needs an admin session.
- Passwords: scrypt. Sessions: signed, HttpOnly, SameSite=Strict, Secure behind HTTPS. Login is rate-limited (5 failures / 10 min / IP).
- Strict CSP (no inline script/style, no third-party origins except the map tile server you choose), no CDN, no analytics, no WebSockets.
- Config in `/data/config.json` (chmod 600) holds the DB password: protect the volume.
Run it behind HTTPS (reverse proxy) and set `TRUST_PROXY=1` only if the proxy sets `X-Forwarded-*`. Report issues privately via GitHub security advisories.
