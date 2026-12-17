# Los Gauchos Judíos

A public web archive of the Jewish agricultural-colony cemetery of Basavilbaso,
Entre Ríos, Argentina (Cementerio Israelita, Colonia N.º 1). It holds
photographs of all 788 gravestones in the women’s and children’s sections,
about 2,600 field photographs taken by a team of Princeton students in
January 2026, transcribed in Spanish and Hebrew and placed on an aerial map
of the cemetery.

**Live site:** https://gauchosjudios.onrender.com

Built for COS 333 (Advanced Programming Techniques) at Princeton University.

## What it does

- **Find a relative by name** in Spanish or Hebrew letters, in either order,
  even when the spelling differs from the stone’s (“Hannah Weissman” finds
  Juana de Vaisman). Filter by year of birth, year of death, section and row.
- **Explore the cemetery** on a drone aerial: every grave is outlined, search
  results light up, and clicking a grave opens its record.
- **Read a full record:** names in both scripts, dates (with ranges worked out
  from the Hebrew date or the age at death), parents and spouse, the epitaph,
  and zoomable photographs. Every record has a link that can be shared.
- **Remember someone** (with Google sign-in): place a virtual pebble with a
  message, light a candle that burns for 30 days, and get an email reminder
  before each yahrzeit, the Hebrew-calendar anniversary of the death.
- **Moderate and correct** (administrators): fix any field of a record, add a
  person to a stone that has only photographs, and remove pebbles.

The whole site is in English and Spanish and works on phones. Messages left
with pebbles are checked by Claude Haiku before they appear, and writes are
protected from bots by Cloudflare Turnstile.

## How it is built

```
Browser ── React app (Render static site) ── photos from Cloudinary
   │
   └── JSON over HTTPS ── Flask API (Render web service) ── PostgreSQL + pgvector (Neon)
                                                       └── Google OAuth, Anthropic, Turnstile
Render cron job ── send_reminders.py ── Neon ── Resend (reminder emails)
```

| Part | Technology |
| --- | --- |
| Frontend | React 19, Vite, react-bootstrap, react-leaflet (Leaflet `CRS.Simple`), i18next |
| Backend | Flask 3.1 on gunicorn, psycopg 3 |
| Database | PostgreSQL with pgvector, on Neon |
| Name search | E1, a byte-level name encoder, with a Spanish–Hebrew name dictionary, scored in memory |
| Services | Cloudinary (photos), Google OAuth (sign-in), Anthropic (message checks), Cloudflare Turnstile (bot checks), Resend (email) |
| Hosting | Render: static site, web service and cron job |

## Repository layout

| Folder | Contents |
| --- | --- |
| [`frontend/`](frontend/) | The website (see [frontend/README.md](frontend/README.md)) |
| [`backend/`](backend/) | The Flask API, the database schema and loader, the name search, the reminder emails and the photo upload |
| [`ocr_pipeline/`](ocr_pipeline/) | Notebooks that sort the field photographs by grave and transcribe them with Gemini |
| [`search_algorithm/`](search_algorithm/) | The eight experiments that chose the name-search method, run in order |
| [`stone_mapping/`](stone_mapping/) | Placing every grave on the aerial image, and cutting the map tiles |
| [`database_revisions/`](database_revisions/) | One-off notebooks that revise the loaded database |
| [`render.yaml`](render.yaml) | Render Blueprint for the reminder cron job |
| [`CLAUDE.md`](CLAUDE.md) | The project design, code style and running notes on decisions |

## Running it locally

You need Python 3.14, Node.js 26 (the version in `frontend/.node-version`) and
a PostgreSQL database with the pgvector extension.

**Backend** (port 5001):

```bash
cd backend
pip install -r requirements.txt
python app.py
```

**Frontend** (port 5173), in a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Then open http://localhost:5173. Check that the API is up at
http://localhost:5001/health.

### Settings

The API reads its settings from the environment, or from `backend/.env`, which
is never committed. Only `DATABASE_URL` is required. Each feature that is not
configured switches itself off, and `/health` reports which are on.

| Variable | What it is for |
| --- | --- |
| `DATABASE_URL` | The PostgreSQL database (required) |
| `CORS_ORIGINS` | Web origins allowed to call the API (default `http://localhost:5173`) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_SECRET_KEY`, `FRONTEND_URL` | Google sign-in |
| `ANTHROPIC_API_KEY` | Checking pebble messages |
| `TURNSTILE_SECRET_KEY` | Bot checks on writes |
| `RESEND_API_KEY`, `REMINDER_FROM`, `REMINDER_REPLY_TO` | Reminder emails (cron job only) |

The frontend reads `VITE_API_URL` and `VITE_TURNSTILE_SITE_KEY`;
`frontend/.env.development` sets both for local development.

### Setting up a new database

The live database is already loaded, and admins now correct it through the
site, so these steps are only for a new, empty database. Reloading the live one
would overwrite their corrections.

```bash
cd backend
python import.py --photos photos_manifest.csv --placements ../stone_mapping/placements.json
python tributes_db.py    # tables for sign-in, pebbles, candles and reminders
```

## Before changing code

- Python passes `pylint` with no warnings (`pylint --rcfile=/dev/null <file>`).
- The frontend passes `npm run lint`, and `npm run build` succeeds.
- New interface text goes into both `frontend/src/locales/en.json` and
  `es.json`.
- Changes are made on a branch and merged into `main`, which Render deploys.

[CLAUDE.md](CLAUDE.md) has the full code style and the reasons behind the
design.

## Acknowledgements

With thanks to the Jewish community of Basavilbaso and the cemetery’s
caretakers, and with support from the Princeton Institute for International
and Regional Studies (PIIRS), the Effron Center, and the Department of Spanish
and Portuguese.

## Licence

[GNU General Public License v3.0](LICENSE)
