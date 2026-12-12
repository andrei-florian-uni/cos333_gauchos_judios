"""Gunicorn's settings for the API, read whenever `gunicorn app:app` starts in `backend/`.

One worker. Each worker holds its own copy of the search index and the map's
graves, read once at start-up (app.py › load_archive). An admin's edit
refreshes only the copy of the worker that saved it (app.py ›
reload_archive), so with a second worker, half the requests would show the
archive as it was before the edit until the next restart. Pinning the count
here also keeps Render's WEB_CONCURRENCY from changing it.

Four threads. A pebble's message waits a second or more for the AI Comment
Checker (message_check.py). With one thread, every other visitor's search or
map request would wait behind that check. Threads let the worker answer them
meanwhile, without the second copy of the search index that another worker
would build. This is safe because each request opens its own database
connection (db.connect), the search index and map graves are only read, and
an admin's edit replaces them whole.

Setting `--workers` or `--threads` on the command line, or
GUNICORN_CMD_ARGS, overrides this.
"""

# Gunicorn reads its settings by these lower-case names, so pylint's rule for
# module constants cannot apply here.
workers = 1  # pylint: disable=invalid-name  # one copy of the search index and map data
threads = 4  # pylint: disable=invalid-name  # requests the worker answers at once
