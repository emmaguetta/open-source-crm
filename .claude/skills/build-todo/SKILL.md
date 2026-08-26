---
name: build-todo
description: Rebuilds the sales to-do (data/todo.md) from every channel in the CRM. Reads companies + contacts + calls TSVs (interactions synced from LinkedIn, email, WhatsApp), call transcripts, and upcoming events, then writes one line per deal (temperature, last signal, who has the ball) with the follow-up message already drafted. Trigger with "build my to-do", "what should I do today", "rebuild the to-do".
---

# Build To-Do

Rebuild `data/todo.md`: for every active deal, what to do next and the message
ready to send.

## Inputs (read all of them first)

1. `data/companies.tsv` — one row per company. `funnel_stage` tells you which
   deals are active (anything not empty, `Win` or `Lost`).
2. `data/contacts.tsv` — people, linked to companies via `company_id`.
   `temperature` (hot / warm / cold) lives here.
3. `data/calls.tsv` — every interaction, all channels mixed: calls plus rows
   created by the sync (`type` = `LinkedIn DM`, `Email`, `WhatsApp`,
   `created_by` = `Sync`). `detailed_summary` holds the last messages verbatim.
4. `data/transcripts/*.md` — raw call transcripts (may not be logged yet).
5. `data/events.tsv` — upcoming meetings (skip a follow-up if a meeting is
   already booked with that contact).

## How to build the state of each deal

For each active company, gather all its contacts, then all their interactions,
and compute:

- **Last signal**: most recent interaction across ALL channels — its date,
  channel, and who spoke last (read `detailed_summary`: does the thread end on
  their message or ours?).
- **Who has the ball**: if the last message is theirs and unanswered, the ball
  is ours. If we sent the last message and they have not replied, the ball is
  theirs (only chase after the silence threshold).
- **Silence**: days since the last signal. Thresholds: hot deal silent >= 5
  days, warm >= 10 days, cold >= 21 days -> needs a follow-up.
These rules mirror `crm-app/src/lib/todos.ts` (the app's To Do tab derives the
same items) — if you change a threshold here, change it there too.

- **Next move**: one of
  - `post-call follow-up` — a call happened recently (calls.tsv or a transcript
    in data/transcripts/) and no recap was sent since.
  - `reply` — their message is waiting for our answer.
  - `follow-up` — we are past the silence threshold.
  - `wait` — meeting already booked (events.tsv) or ball is theirs within the
    threshold. These deals do NOT go in the to-do.

## Drafting rules

Write the actual message for every to-do item, in the language the thread uses:

- Ground it in what was actually said: quote the concrete thing promised or
  discussed (from `detailed_summary` or the transcript), never a generic
  "just checking in".
- Match the channel: short and casual for WhatsApp / LinkedIn DM, structured
  for email (subject + 3-5 sentences).
- One clear call to action per message, phrased as an easy yes.
- Keep the sender's voice: direct, warm, no corporate filler. If past messages
  from the sender are visible in `detailed_summary`, imitate their tone,
  length and punctuation.

## Output 1 — data/todos-state.json (feeds the app's To Do tab)

The CRM app has a **To Do tab** that derives the same items client-side and
reads the drafts from `data/todos-state.json`. Write every draft there so the
user sees it in the app:

```json
{
  "done": { "<item id>": "2026-01-10" },
  "drafts": { "<item id>": "the drafted message" }
}
```

Rules:

- Item ids are deterministic and shared with the app:
  - post-call follow-up -> `call:<call_id>` (id of the call row in calls.tsv)
  - silent-deal follow-up -> `relance:<company_id>`
- Merge with the existing file: NEVER remove or overwrite an existing
  non-empty draft (the user may have edited it), never touch `done`.
- Only add drafts for items that are actually due (see the rules above).

## Output 2 — data/todo.md (human-readable mirror)

Also overwrite `data/todo.md` with:

```markdown
# Sales to-do — <date>

| Deal | Temp | Last signal | Why now | Next move |
|---|---|---|---|---|
| <Company> | hot | 2026-01-10 · WhatsApp · them | No news for 7 days | Follow-up (draft below) |

## Drafts

### <Company> — <channel> to <contact name>
<the drafted message>
```

Sort by urgency: post-call follow-ups first, then replies owed, then silent
deals (hottest first). After writing both files, show the table in the chat,
mention the drafts are visible in the app's To Do tab, and ask nothing — the
user reads, edits, sends.

## Guardrails

- Never invent facts, prices, or commitments that are not in the data.
- Never mark a deal `Lost` or change CRM rows — this skill only writes
  `data/todo.md`.
- If `data/calls.tsv` has no synced rows yet, say so and suggest running the
  channel sync first (`cd sync && npm run sync`, see the repo README).
