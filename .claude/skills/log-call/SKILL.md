---
name: log-call
description: Logs a sales call into the CRM from a transcript. Reads a transcript (pasted in the chat or a file in data/transcripts/), writes a call row in data/calls.tsv (summary + next action), updates the contact and company if the call revealed new facts. Trigger with "log this call", "process the transcript", "log my calls".
---

# Log Call

Turn a raw call transcript into a clean CRM entry.

## Input

Either a transcript pasted in the chat, or file(s) in `data/transcripts/` that
have no matching row in `data/calls.tsv` yet (match by date + participant name
in the filename).

## Steps

1. Identify the contact: match the participant against `data/contacts.tsv`
   (name, company). If the contact does not exist, create the contact (and the
   company if needed) with what the call reveals — id = kebab-case of the name.
2. Read the transcript and extract:
   - a 2-3 sentence **summary** (their context, what they need, objections)
   - the agreed or implied **next action** (who does what by when)
3. Append a row to `data/calls.tsv`: `id` = `<contact_id>-call-<date>`,
   `contact_id`, `date`, `type` = `Call`, `summary`, `next_action`,
   `created_by` = your name from git config or "Claude".
4. Update `data/contacts.tsv` (`recap`, `temperature` if the call changes it)
   and `data/companies.tsv` (`funnel_stage` forward only, `notes`) when the
   call clearly supports it.
5. Show a compact diff of what you wrote and offer to run `build-todo` so the
   post-call follow-up gets drafted.

## Guardrails

- Quote the transcript when you fill `summary` and `next_action` — no invented
  commitments.
- Never move `funnel_stage` backwards, never delete rows.
- Keep every cell single-line (no tabs or newlines inside cells).
