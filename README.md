<p align="center"><img src="docs/banner.svg" alt="Slipstream" width="720"></p>

<p align="center">
<b>Everything your TeslaMate knows, on one calm page.</b><br>
Self-hosted, read-only, light and dark, English and German. No cloud, no tracking, no build step.
</p>

<p align="center">
<a href="LICENSE">MIT</a> · Node 20+ · one dependency (<code>pg</code>) · <a href="SECURITY.md">Security</a> · <a href="COVERAGE.md">Coverage</a>
</p>

---

Slipstream reads the PostgreSQL database that [TeslaMate](https://github.com/teslamate-org/teslamate) already fills, and shows what its 22 Grafana dashboards show, on one fast, responsive site. It never writes to your TeslaMate data and needs no Grafana token.

<p align="center">
<img src="docs/wizard-dark.png" alt="Setup wizard, dark" width="49%">
<img src="docs/wizard-light.png" alt="Setup wizard, light" width="49%">
</p>

## What you get

| | |
|---|---|
| **Overview** | Live status, period stats, state timeline |
| **Drives** | List, drive detail with map, speed, power, elevation, tyre pressure |
| **Charging** | Sessions, charge detail, cost, AC vs DC, heat map, DC charging curve |
| **Efficiency** | Consumption by speed, temperature and trip, gross and net |
| **Battery** | Health, projected range, standby drain, charge level |
| **Places** | Visited map, geofences, most-visited |
| **Trip report** | Pick any date range, get one summary |
| **Statistics** | Per day, week, month and year, drive statistics |
| **Activity** | Timeline, software updates, state history |
| **System** | Database health |

Every chart has a table view. Units (km/mi, °C/°F, bar/psi, Wh/km) are a setting. [COVERAGE.md](COVERAGE.md) maps each Grafana dashboard to its page.

## Install

Add the service from [`docker-compose.example.yml`](docker-compose.example.yml) to your TeslaMate compose file, so it shares TeslaMate's network:

```sh
docker compose up -d
docker compose logs slipstream      # prints a one-time setup code
```

Open `http://localhost:3000`, enter the code, and follow the wizard: database, car and units, map privacy, admin account. The wizard can show you the SQL for a **read-only database user**, which is what you should connect with.

Without Docker: Node 20+, `npm ci --omit=dev`, `DATA_DIR=./data node server/index.js`.

### Configuration

All optional. `PORT`, `HOST`, `DATA_DIR`, `SETUP_TOKEN`, `TRUST_PROXY=1` (behind a reverse proxy), `COOKIE_SECURE`, and `DATABASE_HOST/PORT/USER/PASS/NAME/SSL_MODE` to skip the database step.

## Privacy and security

- The browser can only ask for named queries, never send SQL. The connection is read-only.
- Passwords are hashed with scrypt, logins are rate limited, the session cookie is `HttpOnly` and `SameSite=Strict`, and a strict Content-Security-Policy allows nothing but itself.
- The first run is protected by a one-time setup code, so nobody can claim an exposed fresh install.
- Map tiles reveal the area you look at to the tile server. Pick *no base map* in the wizard to avoid that, or point it at your own tile server.
- Put it behind HTTPS if you expose it beyond your LAN. Details and how to report a problem: [SECURITY.md](SECURITY.md).

## Status

Early (0.1). It was built and tested against one real TeslaMate database. Other cars, older TeslaMate versions and very small installs may show gaps; please open an issue with what you see.

## Develop

`npm test` checks translation completeness and the HTTP security behaviour. Vanilla ES modules, hand-written SVG charts, no bundler.

## Credits

[TeslaMate](https://github.com/teslamate-org/teslamate) collects the data. Fonts: Geist (OFL). Icons: Phosphor (MIT). Maps: Leaflet (BSD-2). See [NOTICE.md](NOTICE.md).

*Independent project, not affiliated with or endorsed by Tesla, Inc. or TeslaMate. "Tesla" is a trademark of Tesla, Inc.*
