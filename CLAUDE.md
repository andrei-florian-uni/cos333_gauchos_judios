# CLAUDE.md

## 1. How to Use This Document

This file gives Claude (and anyone else working in the repository) the context needed to work on the project. It has four sections:

1. **How to Use This Document** (this section): the structure of the file and the rules for editing it.
2. **Project Design**: the agreed design of the project, mirrored from the *Project Design* callout on the team's Notion "Semester Project" page. Treat it as the reference for what to build. Notion is the source of truth: this section changes only through the sync rules below.
3. **Code Style**: the rules all code in the repository must follow, including the checks to run before shipping any change, and the Notebook Style that every Jupyter notebook follows.
4. **Additional Context**: a running set of notes that anyone can read and add to. Conventions, decisions, gotchas and other things learned while building go here.

When adding to **Additional Context**:

- Add notes under the existing subsection that fits, or start a new `###` subsection if none does.
- Keep each note short and factual, and date it (`YYYY-MM-DD`) when it records a decision or a change.
- Update or remove a note when it stops being true, rather than adding a new note that contradicts it.
- Don't repeat what the code, git history or the Project Design section already says.

### Syncing Project Design with Notion

Section 2 mirrors exactly one Notion block: the **Project Design** callout in the right column of the [Semester Project](https://app.notion.com/p/3d21903c4ad280eb9cf7ee5c50f0b5ac) page. The rest of that page (Documents & Links, Project Tasks, Class Deliverables, Actions, Notes) and every other Notion page are out of scope: never sync them into this file and never edit them. The comment under the Section 2 heading records the sync state:

```
<!-- notion: <page URL> (<location>) | notion-edited: <page last-edited time, UTC> | synced: <time of the last sync, UTC> -->
```

**Pull: at the start of every session**, before any other work:

1. Fetch the Semester Project page with the Notion connector and read its `page_last_edited_at`.
2. If it equals `notion-edited`, Section 2 is current. Say nothing and carry on.
3. If it is later, compare the Project Design callout with Section 2. The timestamp covers the whole page, so an edit elsewhere on it (a ticked task, say) also moves it.
   - If the callout's content differs, rewrite Section 2 to match it, following the mirroring rules below, and tell the user in a few lines what changed.
   - Whether or not it differs, set `notion-edited` to the fetched time and `synced` to now.
4. If Notion can't be reached, tell the user and work from the local copy. Never rewrite Section 2 from memory.

**Push: when development forces a design change.** If work shows the design must change (a different library, table, column, route, process step, or a feature moved between `mvp` and `stretch`), do not edit Section 2 or Notion on your own:

1. Raise it with the user: what has to change, why, and the exact wording proposed for the Notion callout.
2. Only once the user approves, run the pull steps first, so the edit applies to the current Notion text. Then edit only the affected blocks inside the Project Design callout with the Notion connector.
3. Re-fetch the page, mirror the result into Section 2 and update both timestamps.
4. If the user declines, keep the implementation within the current design.

Minor implementation details that don't contradict the design go in Additional Context, not Notion.

**Mirroring rules**

- Copy the text verbatim, including British spelling and typographic quotes. Don't paraphrase or "improve" it locally.
- The callout's opening summary becomes the paragraph under the Section 2 heading. Each toggle becomes a `###` subsection with the same title, and bold lines inside toggles stay bold lines.
- Notion's coloured `mvp`/`stretch` tags become plain code spans. Tables become Markdown tables. Mentions and links keep their Notion URLs.
- Images (the design figures) are not copied. When Notion adds, removes or replaces a figure, mention it to the user.
- Text that exists only locally, such as reading aids for agents, goes in a block that starts with a `<!-- local-only: ... -->` comment. Local-only blocks are kept across syncs and never written to Notion.

---

## 2. Project Design

<!-- notion: https://app.notion.com/p/3d21903c4ad280eb9cf7ee5c50f0b5ac (Semester Project › right column › "Project Design" callout) | notion-edited: 2026-12-07T03:42:10Z | synced: 2026-12-07T15:43Z -->

Gauchos Judíos is a public web archive of the Jewish agricultural-colony cemetery in Entre Ríos, Argentina, with complete photographic coverage of its women’s and children’s sections, built from roughly 2,600 field photographs of 788 gravestones taken with the Effron Center and PIIRS. Visitors arrive on a landing page that introduces the community and the fieldwork, then explore the cemetery on an interactive aerial map, finding relatives by name even where Spanish and Hebrew spellings diverge. The MVP is read-only and open to everyone; stretch goals add Google sign-in, virtual pebbles and candles with AI-checked messages, yahrzeit reminders, an admin interface, and a trilingual, mobile-friendly interface. An offline pipeline prepares the data beforehand, transcribing the photographs with Gemini, measuring accuracy on a hand-checked sample and loading the results into PostgreSQL. In the figures below, solid outlines mark MVP elements and dashed ochre outlines mark stretch goals.

<!-- local-only: reading aid for agents; never write it to Notion. -->
> The figures are on the Notion page and are not copied here. Items marked `stretch` are stretch goals, and everything else is MVP.

### OCR and DB Ingestion

**Ingestion deliverables**

- **Populated archive database:** the five MVP tables in PostgreSQL, holding every grave and person, an E1 vector for every name spelling for search, photo references and map placements.
  - *Process:* `import.py`, the single loader, validates the checked CSV and upserts it keyed on each grave’s section, row label and stone number, so a corrected CSV reloads safely. The loader then encodes with E1 every first-name and surname spelling, from the archive and the name dictionary, that `name_vectors` does not yet hold.
- **Photo library:** web-sized copies of every photograph (≤ 2,048 px, within Cloudinary’s 10 MB and 25 MP upload limits), each identified by a public ID, with thumbnails generated on request.
  - *Process:* `media.py` resizes and uploads the originals, and the returned public IDs pass to `import.py`.
- **Aerial map tiles:** a tile pyramid of the aerial image for Leaflet (CRS.Simple), served as static files under `/tiles`.
  - *Process:* `stone_mapping/make_tiles.py` cuts the tiles with Pillow, and they deploy with the app on the Render static site.
- **Grave placements:** the centroid and outline of every grave in image pixels (`placements.json`), which draw the outlines on the map. Plots with no gravestone photographs are not placed yet; the map labels the area still to be documented, and a plot placed later loads as a grave row with no photos, drawn as a missing record.
  - *Process:* `stone_mapping/` traces each row’s graves on the drone aerial and counts the stones along it from the end where the field log says photographing began; the scattered graves on the outskirts are placed from the team’s marked-up aerial and the photos. Two independent reviews check each step, and `update_database.py` writes the outlines to the database.
- **Derived date ranges:** a civil range for the date of death of every person whose stone carves only a Hebrew date, and a range for the birth date of every person with an age at death but no birth date.
  - *Process:* `import.py` works out both ranges as it loads each person, converting the Hebrew dates with pyluach, and `database_revisions/derive_date_ranges.ipynb` applies the same rules to a database loaded before the loader did, checking them against the stones that carve both dates.
- `stretch` **Yahrzeit calendar:** ten years of Hebrew-calendar anniversaries for every person, which drive the reminder emails.
  - *Process:* pyluach converts each carved Hebrew date of death, or else a full carved civil date of death, during import, and the table is kept ten Hebrew years ahead.
- The pipeline runs offline, before deployment, and takes no part in the live application.
  - `stretch` The E1 encoding and yahrzeit functions sit in a module shared with the admin routes, which, when an admin saves an edit, encode any new name spelling into `name_vectors`, recompute the person’s yahrzeit rows and refresh the search index. CSV reloads end once admin editing is live, because a reload would overwrite admin corrections.

**Transcription deliverables**

- **Checked transcription (CSV):** one row per person commemorated, with first name and surname in Latin and Hebrew script, maiden name, father’s name and husband’s name in both scripts, birth date and civil death date as day, month and year, the Hebrew date of death as carved, age at death and the epitaph, accompanied by a field-level accuracy report.
  - *Process:* the index card photographed at the start of each grave groups the ≈2,600 photos into a manifest of photo → grave, section, row label and stone number, merged from three download batches by `merge_batches.ipynb`.
  - *Process:* Gemini reads each grave’s full set of photos in one call constrained by a JSON schema, and responses are cached per grave and prompt version.
  - *Process:* accuracy is measured on a ≈10% sample, stratified by legibility, transcribed by hand and compared field by field; an unacceptable score sends the batch back to extraction with a revised prompt.
- **Photo-only records:** the ≈15% of stones too worn to read, which enter the archive as grave rows with their photographs and no person row.
  - *Process:* `import.py` gives a stone with no legible name no person row, and splits each Hebrew date of death into day, month and year.

### Application Data Structure

- PostgreSQL holds all tabular data except the name dictionary, which ships with the API as a file, and photographs stay on Cloudinary, referenced by public ID.
- **MVP archive:** five read-only tables that the application runs on alone.
  - `cemetery`: name and location, aerial-image size in pixels, and tile path.
  - `grave`: section (women or children, and men once documented), row label and stone number (unique within a cemetery, and the key on which the import matches graves), and centroid and outline polygon in pixels for the map. The map state of a grave is derived when the map loads: a person row means documented, photos alone mean an incomplete record, and neither means a missing record.
  - `person`: first name and surname in Latin and Hebrew script; maiden name, father’s name and husband’s name, each in both scripts; birth date and civil and Hebrew death dates, each stored as day, month and year so that a partial date leaves the missing parts empty; where the stone carves no civil date, a civil date of death worked out from the Hebrew one and a birth date worked out from the age at death, each stored as a range whose earliest day fills the date’s own columns and whose latest fills `death_day_upper`, `death_month_upper` and `death_year_upper` or `birth_day_upper`, `birth_month_upper` and `birth_year_upper`; age at death; one epitaph field holding the inscription in both languages; notes; and OCR confidence.
  - `photo`: kind (main or other), Cloudinary public ID, dimensions and display order.
  - `name_vectors`: each spelling of a first name or surname, from the archive and the name dictionary, with its E1 vector for search, stored as a pgvector `vector(256)`. It has no foreign key, since one spelling is shared by many people.
- One cemetery has many graves, and each grave has zero or more people (none for photo-only stones, several for shared stones) and several photos.
- `stretch` **Interaction layer:** five tables for sign-in, tributes and reminders.
  - `app_user`: Google subject ID, email, display name (the Google given name, shown beside the user’s pebbles) and admin flag.
  - `login_nonce`: the single-use code that sign-in hands back to the page, with its user and creation time, exchanged for the tokens within two minutes.
  - `tribute`: pebble or candle, its signed-in author (required), an optional relation and an optional message of up to 500 characters on a pebble, and status (approved, rejected, removed), and when its author last edited it. A moderator removes a tribute by setting its status to removed.
  - `subscription`: a user’s subscription to a person, with an unsubscribe token.
  - `yahrzeit`: each person’s anniversary per Hebrew year, as a Hebrew month and day and its civil date, with the time its reminder was sent.
- `stretch` Tribute rules, enforced by the API on each post: one pebble per user per person every 30 days, and one burning candle per user per person. A candle burns for 30 days from its creation and cannot be put out early by its author. Both rules derive from `created_at`, and a rejected pebble does not count towards the limit; a removed one does, and a deleted one is gone, so its author can place another at once.
- No MVP table references a stretch table, so the interaction layer sits alongside the archive without altering it.

### Application Architecture

**Presentation tier**

- React 19 single-page app built with Vite and styled with react-bootstrap (Bootstrap 5.3), running in the visitor’s browser.
- react-leaflet 5 and Leaflet 1.9.4 (CRS.Simple) draw the aerial map with grave outlines.
- `stretch` react-i18next for English (default), Spanish and Hebrew, with Bootstrap’s RTL build for Hebrew.
- `stretch` Interface for sign-in, pebbles and candles, subscriptions and admin mode.
- Render Static Site (flow 1) serves the app bundle, the hero video and the aerial tiles through a CDN and rewrites every path to `index.html`.
- Cloudinary (flow 2) serves gravestone photos, with thumbnails and full views generated on request.

**Processing tier**

- Flask 3.1 API on gunicorn, running as a Render web service and exchanging JSON with the app over HTTPS (flow 3).
- MVP routes: `/api/search`, `/api/map/graves`, `/api/graves/:ref` and `/health`.
  - `/api/search` matches names in Python, never in SQL. At start-up each gunicorn worker builds an index in memory from the four name columns of `person`, the `name_vectors` rows and two files that ship with the service: the name dictionary and the weights of E1, the byte-level name encoder selected by the name-search experiments. A search encodes only the query’s words with E1 and scores each person on the full name, adding the best match of one query word to a first name and of another to a surname, in about 30 ms.
  - `/api/map/graves` returns, for every grave in cemetery order (section, then row, then stone), its outline, derived state, section, row label, stone number, main photo and the names and years of birth and death of its people, which serves the hover tooltips, the shared-stone chooser and the explorer’s full results list in one request.
  - `/api/graves/:ref` takes a section, row and stone reference such as `W-12-4` and returns that grave with its people and photos. The one endpoint serves photo-only records and each person on a shared stone, picked out by id, and resolves shared links of the form `/record/W-12-4`.
- `stretch` Routes: `/login` and `/login/callback` (Google sign-in, returning the visitor to the page they started from), `/api/gettokens` and `/api/refreshaccesstoken` (JWT access and refresh tokens, kept in the tab’s session storage), `/logoutapp`, `/api/getuserinfo` (first name, masked email and admin flag of the signed-in user), the tributes and subscriptions APIs, `/api/unsubscribe/:token` (public, for the link in reminder emails), and `/admin/*` for editing records and removing tributes. Every write carries the signed-in user’s access token in a header, which a cross-site request cannot forge. Every tribute and subscription write requires a valid access token and is refused without one. Users can edit and delete their own pebbles.
- `stretch` External services: Google OAuth for sign-in, first name and verified email; the Anthropic API for Claude Haiku’s pass-or-fail verdict on messages, called inside the request that posts or edits the message, so that a passing message is published at once and a failing one is refused (a call that errors or times out counts as a fail, and the verdict itself is not stored); Cloudflare Turnstile in its invisible mode for bot checks on writes; and Resend for email over HTTPS.
- `stretch` Render cron job: runs twice a day, at 12:00 and 18:00 UTC (09:00 and 15:00 in Argentina), so that a failed email is retried the same day, finds the next day’s yahrzeits and sends reminders through Resend. Each reminder carries its text in English and Spanish together.

**Data tier**

- PostgreSQL ≥ 16 on Neon, with the pgvector extension, queried by Flask with psycopg 3 (flow 4) and by the cron job.
- Five MVP tables and five stretch tables, described under Application Data Structure.

### Application Interface

The interface ships in English; Spanish and Hebrew arrive with the `stretch` language toggle.

**Navigation bar:** public, on both pages; MVP apart from the language toggle and the phone menu

- A bar that stays at the top of the window as the page scrolls, with the site name on the left and five buttons: “Home”, “History”, “Princeton Delegation”, “Timeline” and “Explore the archive”. On the landing page the first four scroll to the hero (H1), the historical background and the Princeton project (H3) and the timeline (H4), and the site name returns to the top; on the cemetery explorer they lead back to those places on the landing page, and “Explore the archive” is marked as the current page.
- The language toggle (`stretch`) sits at the right of the bar. On a phone the buttons fold into a menu (`stretch`).

**Landing page:** public; MVP

- **H1** Hero over a video or drone background, whose headline says how many of the cemetery’s graves are photographed and searchable by name, and that a future trip will document the rest.
- **H2** “Explore the cemetery map” and “Learn more” buttons, a name search box, and a pause control for the background video.
- **H3** The community’s history and the team’s fieldwork, in two parts:
  - Historical background: two passages, “Jewish Farmers Arrive in the Pampas of Argentina” and “The Founding of Cementerio Israelita, Colonia N.º 1”, each under its own title.
  - Princeton’s student-led project, under the title “Los Gauchos Judíos – Remembering Argentina’s Jewish Farming Communities” and the subtitle “Princeton University, student-led project”: the account of the fieldwork, with the photo carousel at full width beneath it and a caption under each photo, in one block, since every photo comes from the project.
- **H4** A two-sided timeline.
- **H5** Footer with privacy and contact links, and credits to the community, collaborators and funders. Contact is a plain email link; the site has no contact form.

**Cemetery explorer**

- The aerial map fills the page; the search and record panels float over its left two-thirds, and the map stays visible in the right third.
- The header is the navigation bar, whose language toggle (`stretch`) keeps its choice in the URL (e.g. `?lang=he`) so shared links open in the sender’s language.
- **N2** A name search box that takes first and last names together, in either order and in either script, with a Filters button for birth-year range, death-year range, section and row. Active filters show as removable chips. Until a name is searched or a filter is set, the panel holds only the search box and the Filters button, with a short note under them on how to search: by a relative’s name, or with the filters for year of birth, year of death and location in the cemetery.
- **N3** Results list showing name, Hebrew name, dates and row, and for a name search how well each matched (Exact, Close or Possible), with the selected result highlighted. It opens once a name is searched or a filter is set; filters alone list everyone who passes, in cemetery order. A list shows 50 people at first, and “Show more” adds 50 at a time.
- **N4** Map outlines show each grave’s state (missing record, incomplete record, documented, search match, selected), with a legend and zoom control. Missing records are not clickable. The map opens on the whole aerial, beside the floating panels, and cannot be panned or zoomed out far beyond it: it keeps a small margin around it, wide enough to bring each corner clear of the panels.
- **N5** Share button on the record panel, which copies a link of the form `/record/W-12-4` that reopens the map with that grave selected.
- **N6** `stretch` “+ Pebble” and “Light a candle” buttons over a pebble feed that shows each author’s Google first name and, when given, their relationship to the person. Candles show as a count of those burning, with the first names of those who lit them.
- **N7** `stretch` Next yahrzeit date, with “Remind me” to subscribe to an email the day before each anniversary. Unsubscribing removes the subscription; the email’s link opens a page that asks first, because mail scanners open links.
- **N8** Record panel with portrait, name, dates and the Hebrew name set right to left, followed by photos and additional details (birth date, civil and Hebrew death dates, age at death, father’s name, husband’s name, maiden name, epitaph and location), which are shown at first and fold away with “Show less” and return with “Show more”. The name and the panel’s controls stay at the top of the panel as it scrolls. Every grave uses the same layout, and a field with no value on record reads “Not on record” on a coloured bar; a date worked out rather than carved is shown as a range and says so.
- **N9** `stretch` “Sign in” with Google at the top right. A Google sign-in is required to place a pebble, light a candle or set a reminder, and a signed-out visitor sees, in place of those buttons, a note with a sign-in link.

**Admin page:** `stretch`

- Appears after an admin signs in: the explorer with editing and moderation added.
- **A1** “Admin mode” badge and the admin’s session menu with sign-out.
- **A3** Every person field is editable: first name and surname in both scripts, maiden name, father’s name and husband’s name, birth and death dates, age at death and the epitaph. A grave’s section, row label and stone number are shown and cannot be changed.
- **A4** “Save changes” and “Discard”. Edits are not logged, and the interface offers no history view, restore or undo.
- **A5** Tribute moderation: remove any pebble or candle. Removed items keep the status “removed”. Admins do not approve messages.

### Application Features

| Feature | Type | Description |
| --- | --- | --- |
| **Landing Page** | `mvp` | Public homepage with a hero section introducing the project, followed by the history of the community and the cemetery, the team's fieldwork and a timeline, under a navigation bar shared with the cemetery map. |
| **Interactive Cemetery Map** | `mvp` | Aerial photograph of the cemetery rendered with Leaflet, with every grave outlined and synchronised with search results and the record view. |
| **Records Navigator** | `mvp` | Search and record panes that sit on top of the cemetery map, pairing a results list with a detail view of the selected gravestone. |
| **Fuzzy Name Search** | `mvp` | Name search that tolerates typos, transliteration variants and imperfect Spanish–Hebrew spellings, matching each query word with E1, a byte-level name encoder, and a Spanish–Hebrew name dictionary. |
| **Search Filters** | `mvp` | Filters on dates of birth and death, including ranges worked out from Hebrew dates and ages at death, and other record attributes that narrow the search results or the full list. |
| **Gravestone Record View** | `mvp` | Detail panel showing a person's names, dates, age at death, father's and husband's names, maiden name and inscription in Spanish and Hebrew, alongside the grave's photographs. |
| **Multilingual Interface** | `stretch` | Interface toggle between English (default), Spanish and Hebrew, with a right-to-left layout for Hebrew. |
| **Google Authentication** | `stretch` | Google sign-in, required to place a pebble, light a candle or set a reminder, and supplying users' first names and email addresses, with the rest of the site staying public. |
| **Pebble and Candle Lighting Feature** | `stretch` | Signed-in users can place a virtual pebble or light a virtual candle on a person's record. A pebble can carry the user's relationship to the person and a message, and appears under the user's Google first name; a candle burns for 30 days. |
| **AI Comment Checker** | `stretch` | Every message left with a pebble passes through Claude Haiku via the Anthropic API as it is posted or edited. A message that passes is published at once, and one that fails is refused. |
| **Yahrzeit Reminders** | `stretch` | Users subscribe to a person's record and receive an annual email the day before the Hebrew-calendar anniversary of the death, inviting them to light a candle. |
| **Admin Interface** | `stretch` | Authenticated moderator interface with write access to the database for removing harmful contributions the AI checker misses. |
| **Mobile-Friendly Layout** | `stretch` | Responsive layout that makes the full site usable on phones. |
| **Bot Prevention** | `stretch` | Cloudflare Turnstile verification on interactive actions to stop automated spam. |

---

## 3. Code Style

Every piece of code written for this project, by Claude Code or by a team member, must follow these rules.

1. **Readable by a student.** Code must be fully understandable by a person reading it, and in particular by a student who did not write it. Prefer simple, explicit code over clever or compact code: use descriptive names, short functions that each do one thing, and straightforward control flow.
2. **Commented.** All code must be commented. Every module, class and function has a docstring (or the equivalent in other languages) saying what it does, what it takes and what it returns, and comments explain the reasoning behind any step that isn't obvious from the code itself.
3. **Pylint-clean Python 3.14.** Python code must comply with Python 3.14 standards and pass pylint with no warnings. Run pylint on every edited Python file before shipping a change, and fix any issues it reports. For a notebook, export its code cells in order to a single `.py` file outside the repository and lint that file with `--disable=missing-module-docstring`, since the notebook's opening markdown cell takes the place of a module docstring.
4. **Unit tested, tests not saved.** All code must be checked by unit tests that are run and pass before any change is shipped, and new or changed behaviour needs new or updated tests. The tests are written and run outside the repository (Claude uses its session scratchpad) and are never saved or committed: the repository holds no test files. To test a notebook, load its functions without running its cells, for example by executing only the function, class and import definitions of each code cell, so that tests never touch real data.

### Notebook Style

Every Jupyter notebook in the repository follows this style, modelled on the team's earlier analysis notebooks.

**Structure**

- The notebook is self-contained: all of its logic is defined in its own cells, and it imports no helper module from the repository.
- It opens with one markdown cell: a bold title (`**Title**`, not a `#` heading), then a paragraph saying what the notebook does, what it reads, what it outputs and what it never modifies, then a numbered list of its outputs.
- Every code cell is preceded by a markdown cell titled with its bold section number and name (`**1. Configuration and Helpers**`). The prose says what the cell takes, naming variables and paths in backticks, and what it does, followed by a numbered list of what it produces or checks.
- The first code cell holds all the imports, the configuration and the shared helper functions, and ends by printing a `✓ ... loaded (...)` line.
- The last code cell is a consistency check that rebuilds the expected result independently and compares it with what the notebook produced. It ends with a `✓ ... complete (...)` line followed by the check's result.
- Notebooks are saved with the outputs of a full top-to-bottom run.

**Code cells**

- Each code cell opens with a header comment framed by `# ───` rules, 79 characters wide. Its first line is `Name  —  short description`, followed by a blank comment line and an explanation of the method and the reasoning behind it, with `•` bullets where useful.
- Longer cells are divided by `# ═══` double rules with an UPPERCASE heading, e.g. `GLOBAL CONFIG` or `MERGE  —  copy keyed on relative path`. Smaller divisions use `# ── Name ───` single rules.
- Configuration is UPPER_CASE constants at the top of the cell that owns them, with the `=` signs aligned and a trailing comment giving each one's meaning or unit.
- A cell that depends on an earlier cell starts with a guard: `if "name" not in globals(): raise RuntimeError("Run the '<Section Name>' cell first.")`.
- Results kept for later cells get descriptive lower-case names (`merge_report`). Throwaway module-level names, such as loop variables, start with an underscore (`_batch`) so they never shadow function parameters.
- The Code Style rules above apply in full: every function has a docstring with its arguments and return value, and the exported code cells pass pylint.

**Printed output**

- Notebooks report in plain text. Each report is framed by `─` rules 72 characters wide, with a title line between the first two rules.
- Report rows are indented two spaces with aligned columns. Rows start with an `OK ` or `!! ` status marker where a check applies, `[WARN]` flags a skipped input, and problem details are listed below their row as `- ...` items.
- A summary line follows the closing rule, e.g. `2628 of 2628 photos in the output  (consistent)`.
- Prose uses British spelling (`normalise`, `colour`), as the rest of the project does.

---

## 4. Additional Context

> Readable and writable. Add notes here as the project evolves; see section 1 for the conventions.

### Workflow

- All changes are made on individual branches, which are merged every week.

### OCR pipeline

- Photo layout (2026-10-03): `ocr_pipeline/data/{Women,Children}/Row N/Stone M/<photo>`, merged from the three Google Drive download batches in `data/raw/` by `merge_batches.ipynb`. Photo names describe the view (`front`, `text`, `text2`, `portrait`, `back`, ...), and about 480 are HEIC/HEIF rather than JPEG. `ocr_pipeline/data/` is git-ignored.
- Drive photos (2026-11-15): the team Drive folder `data` (https://drive.google.com/drive/folders/1wWJrErAuCcd5XRdRygqJWWdlYeBeoYKv), the source for the Cloudinary upload, now matches `ocr_pipeline/data` path for path: 2,620 photos, one file per path. The stone folders of the six graves recorded twice (women MISC2 3, 4, 5, 7; children 0 8; women 34 11) were trashed on Drive and moved out of the local copy, along with 16 same-name extra copies and the `.DS_Store` files on Drive. 135 photos trashed by mistake were copied back from the Drive trash the same day, so they have new IDs and a 2026-11-15 creation date, and their originals sit in the trash until it is emptied. Drive's paged search repeats some files across pages (and so leaves others out): deduplicate a listing by file ID before counting or comparing it.
- Tooling (2026-10-03): a Python 3.14 conda environment at `ocr_pipeline/.conda`, git-ignored and created from `ocr_pipeline/` with `conda env create -p .conda -f environment.yml` (conda-forge). It provides pylint, pytest and nbconvert for the checks in Code Style. Run a notebook end to end with `.conda/bin/python -m jupyter nbconvert --to notebook --execute --inplace <notebook>`, or select `.conda` as the kernel in an editor.
- Extraction (2026-10-04): `extract_text_gemini.ipynb` sends each stone folder to `gemini-3.1-pro-preview` as one Batch API request, with the photos uploaded to the Gemini File API, and writes `extracted_text.csv` (one row per person). Its git-ignored working folder `ocr_pipeline/extraction/` holds the upload record, the job awaiting collection (`active_job.json`) and the answer cache under `cache/<prompt version>/`; the prompt version hashes the model, thinking level, prompt and schema, so editing any of them re-extracts every grave. `google-genai` was added to `environment.yml`; update an existing environment with `conda env update -p .conda -f environment.yml`.
- Secrets (2026-10-04): API keys never appear in code or notebooks. They live in `ocr_pipeline/.env` (git-ignored), as lines such as `GEMINI_API_KEY=<key>`, loaded with python-dotenv's `load_dotenv`; a variable already set in the shell takes precedence.
- Notebook size (2026-10-06): pylint's 1,000-line module limit applies to a notebook's exported code, so a long notebook needs concise docstrings; `extract_text_gemini.ipynb` exports to 998 lines, so any addition must be offset by a trim.
- Accuracy check (2026-12-06): the hand-checked ≈10% sample and the field-level accuracy report that Section 2 describes were made outside the repository (the user's answer in the design review).

### Name search experiments

- Layout (2026-10-30): `search_algorithm/` holds `experiments/` (the eight notebooks, `step_1_prepare_evaluation_set` to `step_8_evaluate_on_test`, run in numeric order) and its conda environment; the selected search now lives in `backend/search.py` (see Name search service). Each notebook reads `inputs/` (the curated dictionary D1) and earlier steps' files in `outputs/`, and writes its own files there prefixed `step_<n>_`. Only the notebooks, `inputs/`, `outputs/` (except step 4's large `.npz` arrays) and `search_algorithm/environment.yml` are tracked; the specification read from a local `docs/`, the downloaded models in `assets/` and the PostgreSQL cluster in `cache/` stay outside git.
- Shared engine (2026-10-11): steps 5–8 open with the same two cells, Configuration and Data and the Search Engine. An edit to one must be copied to all four, so the experiments and the test run keep scoring identically.
- Tooling (2026-10-10): a separate conda environment at `search_algorithm/.conda`, created from `search_algorithm/` with `conda env create -p .conda -f environment.yml`, then `.conda/bin/pip install --no-deps abydos==0.5.0`. Run a notebook from `search_algorithm/experiments/` with `../.conda/bin/python -m nbconvert --to notebook --execute --inplace --ExecutePreprocessor.timeout=-1 <notebook>`: `python -m jupyter nbconvert` dispatches to whichever `jupyter-nbconvert` is first on `PATH` (Anaconda's) and runs the notebook in the wrong kernel.
- Evaluation (2026-10-11): steps 5–7 tune and select on the validation split only, and step 8 is the one notebook that answers test queries. Metric: R@5, the share of a query's correct answers among the first five persons (out of at most five), macro-averaged over QS1–QS5. The selected configuration is the best of Experiments 1–3 on validation, and step 8 reports bootstrap confidence intervals on the test results only.
- PostgreSQL (2026-10-10): the experiments run a private cluster in `search_algorithm/experiments/cache/pgdata`, listening only on a Unix socket in a temporary folder. Its `en_US.UTF-8` locale is required: under the builtin `C.UTF-8` locale `pg_trgm` finds no trigrams in Hebrew text.
- Unicode (2026-10-10): some Hebrew names in `extracted_text.csv` use presentation forms (`וּ`, U+FB35); `normalise_hebrew` decomposes them with NFKD before removing points, or the letter would be lost.
- Models (2026-10-10): Symphonym v7's own `inference.py` cannot load its weights (its attention pooling differs from theirs). The notebooks swap in the maintainer's v8 definition of that layer.

### Name search service

- Module (2026-10-30): `backend/search.py` runs the search the experiments selected (P3 + E1 + D3) and holds no database code. `app.py` reads the person rows and `name_vectors` through `db.py`, and each worker builds one `SearchIndex` at start-up; `index.search(query, keep=…)` applies the filters before the result limit. On the experiments' 1,004 query texts it ranks exactly as the earlier CSV-based search did. `backend/docs/search_walkthrough.pdf` explains the method (it predates the move and gives the old path).
- Data files (2026-10-30): `backend/data/` holds the name dictionary (D3, copied from `experiments/outputs/step_3_dictionary_d3.csv`) and E1's weights (19 MB); both are committed because they ship with the service. `python backend/search.py --download-weights` restores the weights from the experiments' pinned commit, checked by SHA-256.
- E1 (2026-10-11): E1 is case-sensitive ("rebeca"–"Rebeca" cosine 0.86), so `display_spelling` capitalises archive and query words alike. Encoding the query with E1 takes nearly all of a search's time; matching and scoring take under 1 ms.

### Backend and database

- Layout (2026-10-30, updated 2026-11-11): `backend/` holds the Flask API (`app.py`), database access (`db.py`), the loader (`import.py`, with `schema.sql`, `hebrew_dates.py` and `date_ranges.py`) and the search (`search.py`); module docstrings explain each. Install with `pip install -r backend/requirements.txt` (pinned, tested on Python 3.14); pyluach was added on 2026-11-11 and anthropic (with its dependencies) on 2026-12-02, so an existing environment needs the install again.
- Settings (2026-10-30): `DATABASE_URL` and `CORS_ORIGINS` come from the environment, else from `backend/.env`. The default `CORS_ORIGINS` is Vite's `http://localhost:5173`, so production must set the static site's origin.
- Loading (2026-10-30, updated 2026-11-11): Neon (the dev database in `backend/.env`) holds the current schema, the six `_upper` columns included. A load that would delete more than 2% of the graves, people or photos stops unless `--allow-deletions` is given; it usually means a wrong or partial input file.
- API reads (2026-11-11): each worker reads the search rows and `/api/map/graves` (`db.fetch_map_graves`: every grave with its state, centroid and outline, main photo and its people's names and years) once at start-up, so the API must restart after a load. Cemetery order is `db.grave_sort_key`: women, children, men; rows by `db.row_sort_key` (0, 1, 2, 2B … 5C, 5.5C, 6 … 49, MISC, MISC2); stones by number; people on a shared stone by name. `/api/search` takes an optional `limit` (1–1000, default 10).
- Person ids (2026-10-30): derived from the stone's key and the person's place among its names in the CSV. A corrected name keeps the id; adding, removing or reordering people on a shared stone moves the others' ids, and the loader warns about it.
- Row labels (2026-10-30): `db.normalise_row_label` drops spaces and the word "row" and upper-cases letters (`Misc row 2` → `MISC2`, `7c` → `7C`), for the loader and the API filter alike; the loader refuses any other character.
- Photo-only stones (2026-10-30): a CSV row with no name in either script gets no person row, as the design says; 17 of the 122 such rows carry other details (a date, a father's name) that are therefore not loaded.
- Hebrew dates (2026-10-30): `hebrew_dates.py` reads 488 of the 537 dates on loaded people fully (pyluach month numbering). A plain "Adar" in a leap year is left out as ambiguous. The carved text is always kept in `person.notes`, so misreads can be found.
- Tests (2026-10-30): kept outside the repository, per Code Style. The loader and API tests need a local PostgreSQL with pgvector (e.g. conda-forge `postgresql pgvector`) and must set `DATABASE_URL` explicitly, or they would reach the shared database through `backend/.env`.

### Google sign-in

- Flow (2026-11-29): sign-in follows Bob Dondero's PennyReactViteGoogle (nonce, then JWT access and refresh tokens in `sessionStorage`); `backend/auth.py` explains it. Differences from Penny: `originalurl` must be a path of our site, a random `state` is checked through the session cookie, the email must be verified, nonces last two minutes and are read and deleted in one statement, and a returning user's `app_user` row is updated in place. Tokens cannot be revoked early, and each tab signs in separately.
- Design (2026-11-29, on Notion since 2026-12-06): the user approved these changes to the design, now in Section 2: the routes are `/login`, `/login/callback`, `/api/gettokens`, `/api/refreshaccesstoken`, `/logoutapp` and `/api/getuserinfo` (not `/auth/google` and `/api/me`); tokens replace the session cookie, so a write requires a valid access token; `login_nonce` is a fifth stretch table; and sign-in returns to the page it started from (not the record and action); since 2026-11-30 the open record is in the URL (see Pebbles, candles and reminders › Record links), so that page is the record.
- Settings (2026-11-29): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_SECRET_KEY` (at least 32 characters) and `FRONTEND_URL`, in `backend/.env` or Render's environment. While one is missing only sign-in is off: its routes answer 503, `/health` says `"sign_in": false` and the site hides the button. Google's redirect URIs are `http://localhost:5001/login/callback` and the same path on the Render web service.
- Tables (2026-11-29): `python backend/auth_db.py` creates `app_user` and `login_nonce` (`auth_schema.sql`) in the database named by `DATABASE_URL`; run it once per database before turning sign-in on (`tributes_db.py` runs it too). Neon has both tables (found on 2026-12-01).
- Use (2026-11-29): protect a Flask route with `@jwt_required()`, read the user's id with `get_jwt_identity()`, and call the route from the site with `auth.js › authorizedFetch`. `SignInButton.jsx` is self-contained; since 2026-11-30 it sits at the far right of `SiteNav.jsx` on the explore page only (see Frontend › Navigation bar).

### Pebbles, candles and reminders

- Layout (2026-11-30): the backend's `tributes.py` (routes), `tributes_db.py` (queries, and `python backend/tributes_db.py` to create the tables), `tributes_schema.sql` (`tribute`, `subscription`, `yahrzeit`), `yahrzeit.py` (dates), `message_check.py` (the AI Comment Checker; see AI comment checker) and `send_reminders.py` (the daily emails); the site's `RememberBlock.jsx` (in `RecordPane.jsx`), `PebbleDialog.jsx`, `ReminderDialog.jsx`, `UnsubscribePage.jsx`, `TributeIcons.jsx` (the pebble and candle pictures), `tributes.js` (requests and wording) and `recordLinks.js`. `interactive_features_summary.pdf` (local only, at the repository root) explains the whole with figures.
- Tables (2026-11-30): `tributes_db.py` creates the sign-in tables and the three of `tributes_schema.sql` and fills in the yahrzeit dates; it is safe to run again. Run on Neon on 2026-12-01, before the branch was merged (6,330 yahrzeit dates for 633 people); the API on `main` ignores the tables, and the new code switches the features on when it starts. While the tables are missing the API's tribute routes answer 503 (`/health` says `"tributes": false`) and the record shows no Remember block; while sign-in is off the reads work and the writes answer 503.
- Rules (2026-11-30): each write locks the user's `app_user` row first (`tributes_db.lock_user`), so two clicks at once cannot both pass a rule. A rejected pebble does not count towards the 30 days; a removed one does, so a moderator's removal is no way round the rule; a deleted one is gone, so its author can place another at once (the user's decision). Editing keeps `created_at`. Candles have no route to put them out.
- AI checker (2026-11-30, built 2026-12-02): `message_check.py › message_passes` is called for every message, when placed and when edited; a refused message is answered 422, and a new pebble is then kept with the status `rejected`. See AI comment checker.
- Relations (2026-11-30): a fixed list with "Other" (the user's decision); `tributes.py › RELATIONS` and `tributes.js › RELATIONS` hold the same keys and must agree.
- Pictures (2026-12-01): `TributeIcons.jsx` draws the pebble and the candle as small SVGs in one style, after photos the user chose: the same 24-unit grid, light from the top left, the same ground shadow, no outlines, muted colours with the flame as the only warm accent. Each copy's gradient ids come from `useId`, since a shared id would leave copies unpainted when the first sits in a folded-away part. Keep any new tribute picture in that style.
- Candles (2026-11-30): the record names who lit those burning, like a like ("lit by Ana, Marcos and 22 others", the user's choice), with the visitor's own first ("you").
- Yahrzeit (2026-11-30): from the carved Hebrew date when its day, month and year are all on record, else from a full carved civil date, converted as if the death came before sunset (the user's decision); 633 of the 703 people have one. The anniversary follows Reingold and Dershowitz's rules (see `yahrzeit.py`'s docstring). The table holds ten Hebrew years from the current one; `import.py`, `tributes_db.py` and `send_reminders.py` each refresh it, so it never runs out.
- Reminder emails (2026-11-30, updated 2026-12-07): `send_reminders.py` emails, through Resend, every subscriber of the yahrzeits falling tomorrow (Argentina's date), in English and Spanish, and marks each yahrzeit once all its subscribers are emailed; idempotency keys keep a repeated run from emailing twice. Without `RESEND_API_KEY` and `REMINDER_FROM` it prints the emails; `--dry-run` and `--date` are for checking. The Render cron job is not set up yet (its settings are in the script's docstring); it is to run twice a day (`0 12,18 * * *`, 09:00 and 15:00 in Argentina, the user's decision, 2026-12-01), because a yahrzeit whose email failed for anyone stays unmarked and only a run the same day retries it; the idempotency key, which Resend keeps 24 hours, stops the retry from emailing anyone twice. Resend sends only from a domain verified in the account, so it cannot send from a Gmail address; a Gmail address can be `REMINDER_REPLY_TO`. Since 2026-12-07 the reminders come from `Los Gauchos Judíos <recordatorios@mail.gauchosjudios.com>` (`REMINDER_FROM`, quoted in `backend/.env` only, not on Render), with replies to `judiosgauchos@gmail.com`: `mail.gauchosjudios.com` was verified that day in the team's Resend account `judiosgauchos` (signed up with `judiosgauchos@gmail.com`), in the São Paulo region (sa-east-1), with open and click tracking off, since the privacy page mentions no tracking. Its DNS records (a DKIM TXT and two CNAMEs) are at GoDaddy, and the domain's DMARC record (`p=quarantine`), which was there already, was kept. There is one key for the site, `render-cron` (sending only, limited to that domain), for the Render cron job, whose value is on the team's Notion page of API keys, and `local-testing`, in Andrei's `backend/.env`; no key value is ever committed. A test send marks its yahrzeit as reminded on the shared database, so undo it with `UPDATE yahrzeit SET reminder_sent_at = NULL WHERE person_id = … AND hebrew_year = …` (done after the real test on 2026-12-07).
- Unsubscribing (2026-11-30): the email's link opens `/unsubscribe/<token>`, which asks first and stops the reminders only on "Stop reminders", because mail scanners open links.
- Loader guard (2026-11-30): `import.py` stops a load that would change the people on a shared stone carrying pebbles, candles or reminders (person ids follow the order on the stone, so they would move to someone else; `--allow-moved-tributes` once checked), or that would delete a person carrying any (`--allow-deletions`).
- Record links (2026-11-30): `/record/W-12-4` renders `ExplorePage.jsx` with that record open, adding `?person=<id>` on a shared stone and keeping the search in the query; opening and closing a record replace the history entry. The two routes share one element, so the map is not reloaded.
- Design (2026-11-30, on Notion since 2026-12-06): the user approved these changes to the design, now in Section 2: pebbles can be edited (`tribute.edited_at`) and deleted by their authors; a signed-out visitor sees a note with a sign-in link instead of a prompt on clicking (N9); candles show who lit them, not only a count; reminders also come from a carved civil date; `yahrzeit` also stores the anniversary's Hebrew month and day; the routes are those in `tributes.py`'s docstring; unsubscribing takes two steps.
- Lint (2026-11-30): a `~/.pylintrc` on the user's machine sets 72-character lines; the repository follows pylint's defaults, so lint with an empty rcfile.

### AI comment checker

- Decisions (2026-12-02): the user's annotations of the review `ai_comment_checker_review.pdf` (local only, kept outside the repository): Claude Haiku 5.5 at medium effort; the six refusal rules in `message_check.py › RULES`, passing a message when unsure; the 503 and 429 answers below; the check before any lock; four threads per worker; refused messages kept as now; the refusal wording unchanged. None of it changes Section 2.
- Module (2026-12-02): `backend/message_check.py` sends each message, with the chosen relationship but never the writer's name or email, to `claude-haiku-5-5` and reads a JSON-schema answer, a one-sentence reason then `pass` or `fail`. A safety decline (`stop_reason: "refusal"`) counts as a fail. The model, effort, rules and limits are constants at its top. Neither the verdict nor the reason is stored or logged, and no message reaches the log.
- No verdict (2026-12-02): no key, a timeout (5 s per attempt, one retry), an API or network error or an answer cut short or off the schema raises `CheckerUnavailable`, which the pebble routes answer 503 ("Messages can't be checked right now…") saving nothing, so nothing unchecked is published; pebbles without a message always work. `/health` reports `message_check` (whether `ANTHROPIC_API_KEY` is set).
- Key (2026-12-02): `ANTHROPIC_API_KEY` is in `backend/.env` locally; Render's web service needs it too, or every message is answered 503.
- Block (2026-12-02): five refused messages within 24 hours block that account's messages, new or edited, for 24 hours from the fifth (`tributes_db.block_end`), answered 429 without asking Claude; bare pebbles, candles and reminders still work. Only a new pebble's refusal is saved, so refused edits do not count.
- Order (2026-12-02): `place_pebble` asks Claude before opening the transaction that locks the user's row, applies the 30-day rule and saves; `change_pebble` checks ownership and the block, asks Claude, then edits in a second connection.
- Threads (2026-12-02): `backend/gunicorn.conf.py` gives each worker 4 threads, so other visitors are answered during a check; gunicorn reads it whenever `gunicorn app:app` starts in `backend/`, so Render's start command needs no change.
- Evaluation (2026-12-02): 60 hand-written messages (40 that should pass, in Spanish, Hebrew, Yiddish, English, Portuguese and French, on grief, prayers, pogroms and the Holocaust; 20 that should fail, two or more per rule, two with prompt injections) all got the right verdict; median 1.4 s and at most 2.6 s per check; about 835 tokens in and 85 out, roughly $0.13 per thousand messages. Both messages published before the checker pass. The set and script stay outside the repository.
- Dialog (2026-12-02): while a message is checked, `PebbleDialog.jsx` locks its fields and its button reads "Checking your message…"; a line under the box says messages are checked automatically.

### Bot prevention

- Status (2026-12-06): Cloudflare Turnstile stays in the design, but no code for it exists on any branch, so the Notion task "Add Bot Prevention" was reopened. Writes are limited meanwhile by sign-in, the tribute rules and the AI checker's block.

### Design figures

- Figures (2026-12-06): the seven figures in the Project Design callout were redrawn to match its text, as `notion_figure_updates.md` listed, following the user's decisions in `notion_design_decisions_review.pdf` (both local only, kept outside the repository), and replaced in place on Notion (1a v2, 1b v5, 2 v6, 3 v5, 4a v5, 4b v5, 4c v2). Their HTML sources sit beside the PNGs in the team's local Figures folder, and `figures_source_v5.zip` there holds all seven with the shared CSS and `render.js` (Playwright, 2× scale).

### Database revisions

- Layout (2026-11-11): `database_revisions/` holds one-off notebooks that revise a loaded database, each with the Notebook Style, and their conda environment at `database_revisions/.conda` (git-ignored), created from `database_revisions/` with `conda env create -p .conda -f environment.yml`. Run a notebook from there with `.conda/bin/python -m nbconvert --to notebook --execute --inplace <notebook>`.
- Derived date ranges (2026-11-11): `derive_date_ranges.ipynb` writes the derived dates into `person` in the database named by `backend/.env` (the dev database) at the end of its run; `APPLY = False` makes it a dry run. Running it again changes nothing: it empties every derived date and writes it afresh. It was run on Neon on 2026-11-11 (90 dates of death, 405 birth dates) and is only needed for a database loaded before `import.py` derived the dates itself.
- The upper-column rule (2026-11-11): an `_upper` column holds a value exactly when its date was worked out; the earliest day then fills the date's own three columns and the latest the three `_upper` ones, and a carved date, however partial, has no upper part (the `person_birth_upper` and `person_death_upper` checks enforce it). Code that reads `birth_year` or `death_year` alone shows a derived date's earliest year as if it were carved, so read the upper year too.
- Derivation rules (2026-11-11): `backend/date_ranges.py` (applied by `import.py` on every load) and the notebook's first cell hold the same rules, so a change to one must be copied to the other. A Hebrew range runs from the first to the last day of its Hebrew year whose day and month match, converted with pyluach, with no day added for a death after nightfall; a plain Adar in a leap year stays a day and a year. A birth range counts the age in completed years. On the 401 stones carving both full dates of death, the conversion gives the carved civil day for 283 and the carved civil year for 394.
- Range filters (2026-11-11): a year filter keeps a derived date whose range touches the years chosen, in `app.py › overlaps` for name searches and `searchFilters.js › passesFilters` for the full list; the two must agree.

### Stone mapping

- Layout (2026-11-15): `stone_mapping/` places every grave on the drone aerial `high_quality_aerial.JPG` (4096 × 3072, from the team Drive; SHA-256 starts `f903abe100b058ec`), kept in the folder with the team's annotated satellite map of the rows (`annotated_aerial.png`) and the aerial with every placement drawn on it (`high_quality_aerial_placements.jpg`). `rows.json` registers each row (area, the field spreadsheet's photographing order, `stone_1_at`, `placement`) and `graves.json` the graves traced on the aerial, as boxes listed from each row's middle-path end (or keyed by stone number for the scattered rows placed `by_stone`), plus the shared misc area. `place_stones.py` reads the database's graves and writes `placements.json` in `import.py --placements` format; `update_database.py [--dry-run]` writes the outlines, centroids and aerial size; `draw_placements.py <out.jpg> [--crop …] [--scale …]` draws them on the aerial for checking. Environment: `stone_mapping/.conda` (git-ignored), from `stone_mapping/` with `conda env create -p .conda -f environment.yml`.
- Orientation (2026-11-15): the aerial is the annotated satellite map turned 90° clockwise: the road and entrance at the top (the west wall), so each satellite row is a vertical column. The women's rows run from the middle path at the bottom of their block to the west wall at the top; the children's rows from the cross path at y ≈ 2145 down to the east wall.
- Rules (2026-11-15, team decisions): stones are counted from the stone-1 end the spreadsheet gives, and a row with more graves than stones leaves its far-end graves empty (women 1, 16, 44). Women's 2B and children's 3B are best guesses; children's 2B, not yet located, is on the shared misc area. Women's 34 has no stone 11: it was a second record of stone 12's grave and was dropped (see Outskirts). Graves with no stone (the far-end graves above, the bare plot at the wall end of women's 19, unclaimed graves by the east wall) are not placed yet.
- Outskirts (2026-11-15): children's row 0 is placed stone by stone from the team's presentation "children row 0" (Google Slides; each stone's grave marked on a 180°-turned crop of this aerial, registered onto it by template matching). The twins' grave is stone 7, which holds both of them, and stone 20 is marked unsure. Women's MISC is matched to the three graves in the west-north corner by photo. MISC2 6 is the rust-covered grave beside row 0 stone 3, MISC2 2 is a likely match in the north grass strip, and MISC2's other eight stones stay on the misc area. Graves recorded twice (MISC2 3, 4, 5 and 7 = row 0 18, 17, 2 and 5; row 0 stone 8 = the twins' stone 7; women's 34 stone 11 = stone 12) were dropped from the transcription on branch `claude/bold-proskuriakova-106afe`, and the registers here no longer place them. On Neon the empty rows MISC2 3, 4 and 5 were deleted on 2026-12-06; MISC2 7, children's 0 stone 8 and women's 34 stone 11 remain, with no photos or outline but with duplicate person rows (four people) that a reload of the deduplicated transcription would remove.
- Directions (2026-11-15): two reviewers found that the ten rows the spreadsheet marks as photographed from the wall (women 8, 11, 12, 18, 31, 35, 38, 40, 47 and children 1) were in fact photographed from the middle path: photo times, the walkway beside stone 1, and the GPS of children's row 1. They are still numbered from the wall, as decided; setting their `stone_1_at` to `"path"` and rerunning both scripts flips them.
- Database (2026-11-15, updated 2026-12-06): Neon holds the outlines of all 788 placed graves and the cemetery's aerial size, in 791 grave rows (the three left of the duplicates have no outline; see Outskirts). A later `import.py` run keeps them unless it is given a placements file; pass `--placements stone_mapping/placements.json` to reload them with the archive.
- Tiles (2026-11-16): `make_tiles.py` cuts `high_quality_aerial.JPG` into the map's tile pyramid with Pillow (vips is not needed): 256-pixel JPEG tiles in `frontend/public/tiles/<level>/<column>/<row>.jpg`, levels 0 (the whole aerial in one tile) to 4 (full size), 257 tiles, 4.9 MB, committed so they deploy with the static site under `/tiles`. Edge tiles are padded with the map's background colour. Rerun it if the aerial changes; `tileLevels` in `frontend/src/mapLayout.js` must agree with its `level_count`.

### Frontend

- Layout (2026-10-30): `frontend/` holds the React 19 single-page app built with Vite, styled with `react-bootstrap` (Bootstrap 5.3) and routed with `react-router-dom`. Run locally from `frontend/` with `npm install` and `npm run dev`, and lint before shipping with `npm run lint`. Every API request is sent to the address in `api.js › API_URL`, from `VITE_API_URL`; `auth.js` and `tributes.js` send their own requests to it (`.env.development` points at `http://localhost:5001`; Render sets the production value at build time).
- Landing page (2026-10-30, updated 2026-11-19): `frontend/src/LandingPage.jsx` implements regions H1–H5 at `/`; its search box opens `/explore?q=…`. `/record/:ref` opens the explore page with that record open (since 2026-11-30). Since 2026-11-19 the page reads as three parts under the hero (`#home`): the historical background (`#history`, titled "Some History…", two passages, each under its own title), Princeton's student-led project (`#princeton`, titled "Los Gauchos Judíos – Remembering Argentina's Jewish Farming Communities" with the subtitle "Princeton University, student-led project"; its account and the untitled fieldwork carousel on one tinted band, the carousel at its full width) and the timeline (`#timeline`). Titles sit above their text, without years, in one centred column (the user's choices, 2026-11-19). The sources link sits under the history, whose sources the footer lists.
- Navigation bar (2026-11-19): `SiteNav.jsx` is a solid dark bar on both pages (`sticky-top`, `--site-nav-height` 56 px in `index.css`) with the site name, "Home", "History", "Princeton Delegation", "Timeline" and "Explore the archive"; on phones the buttons fold into a menu that lies over the page, since a menu that pushed the page down would make it jump when it closed after a choice. The first four are links to `/#<id>` (`language.js › landingLink`, keeping `?lang`); React Router does not scroll to a hash itself, so `LandingPage.jsx` scrolls to it after each navigation (keyed on `location.key`, so a second click scrolls again), and `.landing-anchor { scroll-margin-top }` keeps each part's top clear of the bar. The carousel's photos hold their 3:2 shape before loading, so the timeline does not move after the scroll. `Nav` is given `activeKey`, since it would otherwise mark the last button clicked as current. The explore page shows no language toggle while it is in English. On the explore page the bar ends with the sign-in control (2026-11-30, when `main`'s Google sign-in was merged in, replacing the old explore header it was in), outside the phone menu so it always shows; on phones it sits before the menu's button, the signed-in name is hidden, and the bar keeps to one line (`flex-wrap: nowrap`, the site name cut short on the narrowest screens) so it never grows past 56 px. This, the collapsed explore panel, the map limits and the record pane's sticky band, "Not on record" bars and "Show less" are design changes the user approved on 2026-11-19, set out for the Notion callout in `notion_design_changes.pdf` (local only); they are on Notion and in Section 2 since the 2026-12-04 sync.
- Explore page (2026-10-30, updated 2026-11-19): `/explore` is a search box, a results list (name, Hebrew name, grave, years and, for a name search, score) and, once a row is clicked, the record pane beside it. On arrival it loads `/api/map/graves` once, for the map and for the filters' list, and the search panel stays collapsed (the search box, the Filters button and a note on how to search) until a name or a filter is entered (2026-11-19; it used to list everyone at once); filters alone list everyone who passes, in cemetery order, and a name search asks `/api/search` for every match (`limit=1000`). Every list shows 50 rows and "Show more" adds 50. For a name search each row shows how well it matched, in words (2026-11-16; replacing the visible score the design review had kept): `labels.js › matchQuality` judges the score against the best the query can reach (1 for one word, 2 for two or more, since the search adds a first-name and a surname match), as Exact (≥ 97%), Close (≥ 85%) or Possible; the score itself is in the badge's tooltip. Since 2026-11-16 the page is laid out over the cemetery map (see Cemetery map), with the search and record panels floating on its left and the results as a compact list.
- Cemetery map (2026-11-16): `CemeteryMap.jsx` draws `/api/map/graves` (the same answer the full list comes from, loaded once by `ExplorePage.jsx`) with react-leaflet on `CRS.Simple`, in pixels of the drone aerial (`image.width` × `image.height`; a point `[x, y]` is drawn at `[-y, x]`), over the aerial's tiles (see Stone mapping › Tiles). The tile layer comes from `mapLayout.js › aerialTiles`: map zoom 0 is the full-size level, so it sets `zoomOffset` to the top level, and it needs its own `minZoom`, since Leaflet otherwise hides a tile layer below zoom 0, where the overview sits. Its address is the cemetery row's `tiles_path`, or the site's own `/tiles` while that is empty. `mapLayout.js` holds the pure helpers; `groupShapes` draws graves that share an outline (the shared area of graves not yet located) as one faintly filled shape, largest shapes first, so an area never covers or takes the clicks of the graves inside it. A name search highlights the graves of the rows shown so far (it returns weak matches too); filters alone highlight everyone who passes; with neither, none is highlighted. Clicking a shape opens its record; a shared stone or a shared area first offers a chooser, and missing records are not clickable. With no grave placed, `VITE_MAP_DEMO_LAYOUT=true` (in `.env.development` only) lays the graves out in a labelled grid instead, without the aerial.
- Map limits (2026-11-19): `CemeteryMap.jsx › MapBounds` stops the map from being dragged or zoomed out into empty grey. Zooming out stops once the whole drawing fits beside the panels; panning stops at the drawing plus `PAN_MARGIN` (100 screen pixels) and, on the side the panels cover, room enough to bring each corner out from under them (`mapLayout.js › panBounds`). Both are in screen pixels, so they are worked out again on every zoom, on resize and when the panels change size (a `ResizeObserver`); a margin in aerial pixels would grow to screens of grey when zoomed in. Setting `maxBounds` makes Leaflet pull the view back inside at once, which cuts short any animated move under way, so: the first view (`MapFocus`, the whole aerial beside the panels) is made without animation and before `MapBounds` sets any limits, and the limits are set again only when they change. Without this the first view landed somewhere different on each visit.
- Names and map labels (2026-11-16): `labels.js` is the one place that writes names, sections, locations and match quality for the list, the record pane and the map. Names carved in capitals are shown in title case with Spanish particles in lower case (`ELISA Y. DE HARIASCH` → `Elisa Y. de Hariasch`); mixed-case names are left as carved. The map labels each section above its numbered rows and each row past its far end (from zoom −1), leaving out MISC rows, children's row 0 and graves on the shared area, which are not where their rows are; "Not yet documented" marks the unplaced block at a fixed share of the aerial (`mapLayout.js › UNDOCUMENTED_AREA`). Andrei's annotated map does not say which section that block is, so it is not labelled as the men's. The legend lists only states in use and folds away (folded on phones).
- Landing hero (2026-11-16): `assets/hero_still.jpg` (the carousel's aerial at 1920 px, 0.4 MB) is the hero's background and the video's poster, so the hero is never blank while the video is unhosted. The title scales with `clamp()`, the search box has a Search button, and the history and timeline sections show at once for `prefers-reduced-motion` or without IntersectionObserver. The archive counts 788 graves (794 counted six twice), of the cemetery's "more than 2,000" (2026-11-19, the user's figure for the hero, the history and the carousel caption, replacing 2,500).
- Privacy page (2026-11-30): `PrivacyPage.jsx` at `/privacy`, linked from the landing page's footer (H5), in English and Spanish under `privacy.` in the locale files. It states only what the site does today, so a change to what is collected or which services are used (Turnstile, tribute moderation) needs new text in both languages and a new "last updated" date. It says that account details are deleted on request, by email to the address in `contact.js`; there is no tool for this, so someone deletes the `app_user` row by hand, which deletes the user's tributes and subscriptions with it. Pebbles, candles, reminders and Resend were added on 2026-12-01, and admins' removal of pebbles the same day; the AI comment checker and Anthropic on 2026-12-02. Links to it keep `?lang` (`language.js › pageLink`).
- Search filters (2026-11-09, updated 2026-11-11): the Filters pop-up (`FiltersMenu.jsx`, after wireframe 2.4) and the chips under the explore page's search box set the birth-year and death-year ranges, the section (women or children) and the row. They sit in the URL next to `q`; a name search sends them to `/api/search` as they are, and the full list applies them in the browser (`searchFilters.js › passesFilters`). `searchFilters.js` also holds the filter keys, the conversion between URL and filters, and the chip labels.
- Birth-year filter (2026-11-11): the slider runs 1820–1980, above the year-of-death slider. 463 of 703 people have a birth year or range: 58 carved, 405 estimated from the age at death (see Database revisions).
- Years column (2026-11-11): `recordDates.js › describeYears` writes a derived range over two civil years with a slash (`1889/90–1950`, `d. 1914/15`) and one over three as the middle year (`c. 1914`).
- Media assets (2026-10-26, updated 2026-12-06): Fieldwork photos for the carousel are bundled in `frontend/src/assets/`. The hero background video, `frontend/public/video_header_3.mp4`, is tracked in Git LFS and served by the static site, where it stays (the user's decision, 2026-12-06).
- Record pane (2026-11-10): `RecordPane.jsx` (N8 wireframe) shows the selected person's full record; `ExplorePage.jsx` opens it as a second floating panel beside the search panel (2026-11-16). It shows the person merged with their grave, picked out of the grave's `persons` by `person_id`, so shared stones open the right person. `recordDates.js` writes dates out from their parts (`24 September 1904`, `28 Elul 5756`, month 12 as Adar I in a leap year), and a derived date as a range with its shared parts written once (`10–11 February 1920`, `16 March 1889 – 15 March 1890`), with a note under it saying where it comes from (2026-11-11). Since 2026-11-16 its header shows the name (the Hebrew one as the name when the stone has no Latin one), the years and Hebrew date of death and `labels.js › describeLocation`, and while a grave has no photos a note stands in their place. Since 2026-11-19 the controls and the name sit in a band that stays at the top as the record scrolls (`.record-sticky-head`; the pane has a `min-height`, not a fixed height, or the band would stop sticking after one screen), a missing field reads "Not on record" on a coloured bar (the user preferred it to "Unknown"), and the additional details are shown at first, with "Show less" / "Show more"; `ExplorePage.jsx` keeps that choice, so it carries over to the next record while the page is open. Since 2026-11-30 the Share button copies a link to the record (N5), and a named person's record holds the Remember block between its header and its photos (see Pebbles, candles and reminders).
- Record API (2026-11-10): `/api/graves/<ref>` (`db.fetch_grave_record`) returns the grave, every column of each person on it and its photos, main first; a malformed or unknown reference answers 404. `getRecord` in `api.js` calls it.
- Languages (2026-11-15): the landing page (and since 2026-11-30 the privacy page) is in English and Spanish (Argentine, with *voseo*) through i18next and react-i18next, with the 🇦🇷 ES | 🇺🇸 EN toggle (`LanguageToggle.jsx`) at the right of the navigation bar (in the hero's top right before 2026-11-19). The other pages stay in English until all features are in, and are translated last (team decision, 2026-11-15); Hebrew is still to come. The texts are in `src/locales/en.json` and `es.json`, which must keep the same keys, and are read with `t('…')` from `useTranslation`.
- Language in the URL (2026-11-15): the choice lives only in `?lang=es` (English is left out of the URL), read with `useLanguage()`; `LanguageSync` in `App.jsx` makes i18next, `<html lang>` and the tab title follow it. The toggle replaces the history entry, so Back goes to the previous page, not the previous language. The landing page's links to `/explore` don't pass the language on yet, since that page is still in English.

### Cloudinary UI Integration
- Fixed `media.py` to parse `CLOUDINARY_URL` and support HEIF/HEIC images using `pillow-heif`.
- Uploaded 2,621 photos to Cloudinary with extension-specific unique IDs to prevent collisions.
- Synced Neon database via `import.py` with 794 graves, 703 persons, and all 2,621 photo records.
- Updated `RecordPane.jsx` to dynamically render the Cloudinary photo carousel and dedicated portrait slot.
- Photo lightbox (2026-11-18): `cloudinary.js` builds every photo URL (cloud `l02apduh`; thumbnails `c_fill` at twice their CSS size, full views `c_limit` at 2048 px). The record pane shows a photo whose public ID contains `portrait` beside the name and the others as a thumbnail strip; clicking either opens `PhotoLightbox.jsx`, a full-screen carousel (arrows, ← / → keys, swipe, filmstrip; portrait first) with zoom (click on a point, wheel, + / − / 0 keys and buttons; drag to pan, clamped to the photo's edges). Zoom resets on each new photo.
- Set up Git LFS to track hero video for correct rendering on other machines and Render.

### Admin interface

- Backend (2026-11-30): `backend/admin.py` adds `PUT /admin/persons/<id>`, guarded by `@jwt_required()` and `app_user.is_admin` (403 for non-admins; 503 when sign-in is off). It validates editable person fields against `schema.sql` bounds and real civil/Hebrew calendar dates, recomputes derived date ranges (`date_ranges.py`), encodes any new name spellings into `name_vectors` with E1, and refreshes the worker's in-memory search index and `/api/map/graves` cache (`app.py › reload_archive`, reusing the loaded E1 encoder).
- Frontend (2026-11-30): implements A1, A3 and A4 on `/explore`. `SiteNav.jsx` shows the "ADMIN MODE" badge and `SignInButton.jsx` gives admins a dropdown with "View as a visitor" and "Sign out". `RecordPane.jsx` swaps Additional details for `AdminRecordForm.jsx` on documented records (photo-only stones stay read-only; auto-derived dates start blank so editing other fields never overwrites them as carved). `ExplorePage.jsx` adds the unsaved-changes confirmation modal, `beforeunload` warning and 6-second save notice.
- Scope (2026-11-30, updated 2026-12-01): merged with pebbles, candles and reminders; the reminders/pebbles menu items are still to be built. Saving an edit refreshes the yahrzeit dates in the same transaction. `ExplorePage.jsx › guardAction` asks about unsaved changes before closing, searching, opening another record or using Back and Forward, and the browser's own prompt covers closing the tab; links that leave the explore page and signing out do not ask.
- Pebble removal (2026-12-01): A5 for pebbles only. In admin mode each pebble but the admin's own has "Remove" (`RememberBlock.jsx`), which asks once more and calls `DELETE /admin/pebbles/<id>` (`admin.py`); the pebble keeps its row with the status `removed`, so it is hidden from everyone, its author can no longer edit or delete it, and it still counts towards the 30 days. There is no undo in the interface; an admin can restore one with `UPDATE tribute SET status = 'approved' WHERE id = …`. Removing candles is not built.
