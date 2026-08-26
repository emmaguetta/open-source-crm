# Call transcripts

Drop your call transcripts here as plain text or markdown files, one file per
call. Any source works: Granola, Fireflies, Zoom, or manual notes.

Naming convention: `YYYY-MM-DD-<company-or-contact>.md` (the date and name help
the skills match the call to the right deal).

The `log-call` skill reads a transcript, logs the call in `data/calls.tsv` with
a summary and a next action, and the `build-todo` skill uses it to draft your
follow-up message.
