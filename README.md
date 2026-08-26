# CRM in a folder, powered by Claude Code

A small, fork-friendly CRM that lives in a git repo — now with a follow-up
agent. Three tab-separated tables (companies, contacts, calls), a local web app
to view and edit them, a sync script that pulls your real conversations
(LinkedIn DMs, email, WhatsApp, calendar) into the CRM, and Claude Code skills
that turn all of it into a daily to-do with your follow-up messages already
drafted.

## What you get

- **3 TSVs** with a generic schema you can extend.
- **A Vite + React app** to view, filter, sort, edit your pipeline — including
  a **To Do tab**: one line per deal (temperature, why now, which channel),
  with the follow-up message in a side drawer, ready to copy.
- **A sync script** (`sync/`) — connects LinkedIn, email, WhatsApp and your
  calendar through [Unipile](https://www.unipile.com/) and logs every
  conversation with a known contact into `data/calls.tsv`. Idempotent, safe to
  re-run, never reads chats with people who are not in your CRM.
- **2 agent skills** (`.claude/skills/`):
  - `log-call` — paste a call transcript (Granola, Zoom, notes), get a clean
    CRM entry with summary + next action.
  - `build-todo` — drafts every follow-up message from what was actually said,
    straight into the To Do tab (plus a `data/todo.md` mirror).
- **2 brain files** (`docs/icp.md`, `docs/crm-rules.md`) that Claude Code reads.
- **No data of your own** to leak (you start from empty templates).

## Quick start

```bash
# 1. The CRM app
cd crm-app
npm install
npm run dev        # -> http://localhost:5174

# 2. The channel sync (optional but where the magic is)
cd ../sync
npm install
cp .env.example .env   # fill Unipile credentials + account ids
npm run accounts       # list your connected account ids
npm run sync           # pull conversations into data/calls.tsv

# 3. The agent
# Open the repo in Claude Code and say: "build my to-do"
```

## The daily loop

1. `npm run sync` — your latest LinkedIn DMs, emails and WhatsApp chats land in
   the CRM, matched to your contacts.
2. Drop call transcripts in `data/transcripts/`, say "log my calls".
3. Say "build my to-do" — Claude drafts every follow-up from what was actually
   said on each deal.
4. Open the **To Do tab**: one line per deal, why now, the message in the
   drawer. Read, edit, copy, send. That's it.

The To Do tab works even before you run the skill (it derives the items from
the CRM and shows generic fallback drafts) — the skill is what makes the
messages tailored.

## Make it yours

1. Open the folder in Claude Code.
2. Rewrite `docs/icp.md` to describe your scoring model.
3. Rewrite `docs/crm-rules.md` to describe your schema and rules.
4. Add columns as you need them — ask Claude to extend the schema.
5. Tweak the drafting rules in `.claude/skills/build-todo/SKILL.md` so the
   messages sound like you.

See the full setup guide for details.

## License

MIT
