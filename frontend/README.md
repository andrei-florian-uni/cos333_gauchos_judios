# Gauchos Judíos · frontend

The public website of the archive: a React 19 single-page app built with Vite
and styled with react-bootstrap (Bootstrap 5.3).

| Route | Page |
| --- | --- |
| `/` | Landing page (`src/LandingPage.jsx`) |
| `/explore?q=…` | The cemetery explorer: the aerial map, the name search with its filters, and the results (`src/ExplorePage.jsx`) |
| `/record/:ref` | The explorer with a grave's record open, e.g. `/record/W-12-4` (`?person=<id>` on a shared stone), the link Share gives |
| `/privacy` | What the site collects and why (`src/PrivacyPage.jsx`) |
| `/unsubscribe/:token` | Stopping yahrzeit reminders, from the link in their email (`src/UnsubscribePage.jsx`) |
| `/logout` | Where signing out ends (`src/LogoutPage.jsx`) |
| any other address | A short page saying it was not found, with a link to the archive (`src/NotFoundPage.jsx`) |

The explorer, with Leaflet and the map, is loaded only when it is opened.

Every page is in English and Spanish, and the language toggle (🇦🇷 ES |
🇺🇸 EN) sits at the right of the navigation bar on every page (in its menu on
a phone). `?lang=es` in the URL picks Spanish (no `lang` means English), and
links within the site keep it. Hebrew is not an interface language; Hebrew
names and dates are part of the archive and show on every page. The texts
are in `src/locales/en.json` and `src/locales/es.json`, which hold the same
keys; add any new text to both.

## Running it

```bash
npm install
npm run dev      # http://localhost:5173
npm run lint     # before every change
npm run build    # production bundle in dist/
```

Searches go to the Flask API through `src/api.js`, at the address in
`VITE_API_URL`:

- `npm run dev` reads `.env.development`, which points at a local API
  (`python app.py` from `backend/`, port 5001). That API uses the database in
  `backend/.env` (the shared one) unless `DATABASE_URL` is set in the shell.
- The API accepts browser requests only from the origins in its `CORS_ORIGINS`
  setting, by default `http://localhost:5173`. If Vite starts on another port,
  searches fail until that port is added.
- `npm run build` does not read `.env.development`: set `VITE_API_URL` for the
  build (Render does so from its environment settings), or the built site
  sends its searches to itself and every search fails.
