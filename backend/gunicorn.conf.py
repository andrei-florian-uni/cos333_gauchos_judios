"""Gunicorn's settings for the API, read whenever `gunicorn app:app` starts in `backend/`.

A pebble's message waits a second or more for the AI Comment Checker
(message_check.py). With gunicorn's defaults, one worker answers one request
at a time, so every other visitor's search or map request would wait behind
that check. Threads let a worker answer them meanwhile, without the second
copy of the search index in memory that another worker would build. This is
safe because each request opens its own database connection (db.connect),
the search index and map graves are only read, and an admin's edit replaces
them whole (app.py › reload_archive).

Setting `--threads` on the command line, or GUNICORN_CMD_ARGS, overrides this.
"""

# Gunicorn reads its settings by these lower-case names, so pylint's rule for
# module constants cannot apply here.
threads = 4  # pylint: disable=invalid-name  # requests each worker answers at once
