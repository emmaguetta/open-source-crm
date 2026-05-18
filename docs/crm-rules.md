---
title: CRM rules — schema, conventions, edge cases
type: knowledge
status: starter
---

# CRM rules

This file documents the CRM as it ships in this repo: the schema of each table, the rules that apply to every column, the conventions you should follow when adding or editing rows.

Claude Code reads this file before any CRM operation. **It is the source of truth.** If you change a column, an enum, or a convention here, the next time Claude touches the CRM it follows the new rules. No code change needed.

For the scoring model itself (which prospects matter, why, how to score them): see [icp.md](icp.md).

---

## 1. Architecture

Three tab-separated tables in `/data`, linked by foreign keys.

| File | Holds | Foreign key |
| --- | --- | --- |
| `companies.tsv` | One row per company you track | — |
| `contacts.tsv` | One row per person | `company_id` -> `companies.id` (can be empty for an orphan contact) |
| `calls.tsv` | One row per interaction (call, DM, email, meeting) | `contact_id` -> `contacts.id` (never empty) |

Two sidecar JSON files in `/data`:

- `crm-audit.json` — per-cell audit history. Every time a cell is edited, the previous value is shifted into `previous`, the new value becomes `current`, with a `by` and `at` ISO date.
- `crm-views.json` — saved views (filter + sort + column config) per table, switchable from the app's view bar.

---

## 2. Cross-cutting rules

### 2.1 Uniqueness

One row per entity. Before creating a new row, check for an existing match:

- **Companies**: match by `domain` first (canonical, e.g. `acme.com`). Fall back to `name` case-insensitive if `domain` is empty.
- **Contacts**: match by `linkedin` URL first (canonical, lowercase, trailing slash stripped). Fall back to `name` + `company_id`.
- **Calls**: match by `id`, which is `<contact_id>-<date>`. Duplicate ids are a bug.

### 2.2 IDs are immutable

Once created, an `id` never changes. It is the foreign key referenced by other tables. To rename, delete the row and recreate it, then update all FKs in the related tables.

### 2.3 Dates are ISO

Always `YYYY-MM-DD`. No `DD/MM/YYYY`, no relative ("yesterday", "Q2"), no time component.

### 2.4 Slugs are kebab-case ASCII

IDs of companies and contacts are lowercase, ASCII only (strip accents), spaces become hyphens. Examples: `acme-corp`, `marie-dupont`, `defined-ai`.

Call IDs follow the format `<contact_id>-<YYYY-MM-DD>`, e.g. `marie-dupont-2026-05-13`.

### 2.5 Tabs and commas

The format is TSV (tab-separated). No tabs inside any field value. Commas inside text fields (`summary`, `recap`, `notes`, `next_action`) are fine; commas inside columns that are NOT supposed to be lists (`name`, `industry`, `tagline`, etc.) will break the format on CSV export. Avoid them.

### 2.6 No invented values

If you don't know a field, **leave it empty**. Do not guess. The empty cell is data ("we don't know yet"). A made-up value pollutes the dataset.

### 2.7 Audit metadata is auto-managed

The four columns `created_by`, `created_at`, `updated_by`, `updated_at` are filled automatically by the app and skills. Don't edit them manually.

---

## 3. Cascade — `funnel_stage`

The only field that cascades in this generic schema is `funnel_stage`.

- **Default:** `funnel_stage` is stored on the company. The contact view in the app reads it from the company.
- **Fallback:** if a contact has no `company_id` (orphan), `funnel_stage` can be set directly on the contact's own column.
- **Rule:** if a contact has a `company_id`, leave `contacts.funnel_stage` **empty** — the app cascades from the company. Avoid double sources of truth.

Add your own cascade rules here if you extend the schema (e.g. you might want `relationship_type` to cascade similarly).

---

## 4. `companies.tsv` — column-by-column

21 columns.

| # | Column | Type | Required | Description |
| --- | --- | --- | --- | --- |
| 1 | `id` | slug | yes | Primary key. Kebab-case ASCII. Immutable. |
| 2 | `name` | string | yes | Commercial name with real casing and accents. |
| 3 | `website` | url | — | Canonical website URL. Used as a clickable link in the UI. |
| 4 | `domain` | string | — | Bare domain (e.g. `acme.com`), auto-extractable from `website`. Primary dedup key. |
| 5 | `linkedin_url` | url | — | LinkedIn company page. Format: `https://www.linkedin.com/company/<slug>`. |
| 6 | `industry` | enum | — | One of the values in `INDUSTRY_OPTIONS`. Free to edit in `fieldOptions.ts`. |
| 7 | `tagline` | string | — | One-line pitch. LinkedIn headline style. |
| 8 | `funnel_stage` | enum | — | Where this company is in your sales process. Cascades to contacts. |
| 9 | `employees` | string | — | Headcount. Accepts an integer (`25`), a LinkedIn-style range (`11-50`), or an open range (`500+`). |
| 10 | `revenue` | int | — | Annual revenue as a raw integer (e.g. `5000000` for 5M). Pair with `currency`. |
| 11 | `currency` | enum | — | `EUR`, `USD`, `GBP`, `CHF`, or `Other`. |
| 12 | `city` | string | — | HQ city. Free text. |
| 13 | `region` | string | — | HQ region / state / province. Free text. |
| 14 | `country` | string | — | HQ country. Free text (`France`, `USA`, etc.). |
| 15 | `summary` | text | — | 1-3 lines describing what the company does. |
| 16 | `notes` | text | — | Free-form notes. Never auto-edited by skills. Your private scratchpad on this company. |
| 17 | `next_action` | text | — | Next commercial action for this company. Falls back to the contact's `next_action` if empty. |
| 18 | `created_by` | enum | auto | `me`, `Claude`, or `migration`. Set on row creation. |
| 19 | `created_at` | date | auto | ISO date of row creation. |
| 20 | `updated_by` | enum | auto | `me`, `Claude`, or `migration`. Set on every edit. |
| 21 | `updated_at` | date | auto | ISO date of last edit. |

---

## 5. `contacts.tsv` — column-by-column

19 columns.

| # | Column | Type | Required | Description |
| --- | --- | --- | --- | --- |
| 1 | `id` | slug | yes | Primary key. Format: `firstname-lastname`. Immutable. |
| 2 | `company_id` | fk | — | FK to `companies.id`. Empty allowed (orphan contact — e.g. a student, a freelancer with no company yet). |
| 3 | `name` | string | yes | `First Last`, real casing and accents. |
| 4 | `job_title` | string | — | Job title as it appears on LinkedIn. |
| 5 | `linkedin` | url | — | Personal LinkedIn URL. **Primary dedup key.** |
| 6 | `email` | string | — | Work email. Optional. |
| 7 | `phone` | string | — | Free text (`+33 6 12 34 56 78`). Optional. |
| 8 | `city` | string | — | Contact's city. Independent of the company HQ (a contact can be based elsewhere). |
| 9 | `region` | string | — | Contact's region / state / province. |
| 10 | `country` | string | — | Contact's country. |
| 11 | `funnel_stage` | enum | — | **Only fill if the contact has no `company_id`** (orphan fallback). Otherwise leave empty, the app cascades from the company. |
| 12 | `temperature` | enum | — | `Hot`, `Warm`, or `Cold`. Your read on how engaged this person is. |
| 13 | `recap` | text | — | 360° history with this contact. Evolves over time as you have new interactions. |
| 14 | `next_action` | text | — | Next step for this contact (e.g. "follow up Wednesday", "send case study"). |
| 15 | `created_at` | date | auto | ISO date the contact was created in the CRM. |
| 16 | `source` | enum | — | How the contact entered the CRM. One of the `SOURCE_OPTIONS` values. |
| 17 | `created_by` | enum | auto | `me`, `Claude`, or `migration`. |
| 18 | `updated_by` | enum | auto | `me`, `Claude`, or `migration`. |
| 19 | `updated_at` | date | auto | ISO date of last edit. |

---

## 6. `calls.tsv` — column-by-column

10 columns. Despite the name, this table holds **any kind of interaction** (call, LinkedIn DM, email, in-person meeting), not just phone calls.

| # | Column | Type | Required | Description |
| --- | --- | --- | --- | --- |
| 1 | `id` | slug | yes | Primary key. Format: `<contact_id>-<YYYY-MM-DD>`. |
| 2 | `contact_id` | fk | yes | FK to `contacts.id`. Never empty. |
| 3 | `date` | date | yes | ISO date of the interaction. |
| 4 | `type` | enum | yes | The channel of the interaction. One of `CALL_TYPE_OPTIONS`. |
| 5 | `summary` | text | — | 1-3 lines summarizing the interaction. |
| 6 | `next_action` | text | — | What was decided during the interaction. |
| 7 | `created_by` | enum | auto | `me`, `Claude`, or `migration`. |
| 8 | `created_at` | date | auto | ISO date of row creation. |
| 9 | `updated_by` | enum | auto | `me`, `Claude`, or `migration`. |
| 10 | `updated_at` | date | auto | ISO date of last edit. |

---

## 7. Enums — allowed values

Enum values live in `crm-app/src/lib/fieldOptions.ts`. Edit that file to add or remove values; the dropdowns in the app pick up the change immediately.

Ship defaults:

| Field | Allowed values |
| --- | --- |
| `companies.industry` | `SaaS`, `AI / ML`, `Marketing & Growth`, `HR Tech`, `FinTech`, `LegalTech`, `Healthcare`, `EdTech`, `Consulting`, `E-commerce`, `Manufacturing`, `Other` |
| `companies.funnel_stage` / `contacts.funnel_stage` | `Lead`, `Disco`, `Demo`, `Nego`, `Win`, `Lost` |
| `companies.currency` | `EUR`, `USD`, `GBP`, `CHF`, `Other` |
| `contacts.temperature` | `Hot`, `Warm`, `Cold` |
| `contacts.source` | `Outbound LinkedIn`, `Outbound Email`, `Outbound Other`, `Warm Intro`, `Inbound`, `Other` |
| `calls.type` | `Call`, `Inbound`, `Outbound`, `Discussion LinkedIn`, `Discussion Email` |
| `created_by` / `updated_by` (all tables) | `me`, `Claude`, `migration` |

### Funnel stage meaning

| Value | Meaning |
| --- | --- |
| `Lead` | Intent expressed (comment, message, request) — no call yet. |
| `Disco` | First discovery call done. |
| `Demo` | Product demo done. |
| `Nego` | Negotiation in progress. |
| `Win` | Closed won. |
| `Lost` | Closed lost. |

Empty `funnel_stage` = not in an active sales process (e.g. an investor relationship, a non-commercial partner).

### Temperature meaning

| Value | Meaning |
| --- | --- |
| `Hot` | Engaged, responsive, signals to buy soon. |
| `Warm` | Interested but not actively buying. |
| `Cold` | Not currently engaged. Worth keeping in CRM but not chasing. |

---

## 8. Edge cases — fill in as your business hits them

These are the situations where the rules above don't apply cleanly. Document each one as you encounter it. Claude will follow what you write here.

A few starter examples (delete or keep based on what fits):

- **Students aren't companies.** If a contact's LinkedIn says "Student at HEC Paris", leave `company_id` empty and put `Student at HEC Paris` in `job_title`. Don't create a row in `companies.tsv` for the school.
- **Investors / VCs are companies, but skip funnel_stage.** A VC firm goes in `companies.tsv` with a tag, but leave `funnel_stage` empty — they're not in your sales pipeline.
- **Anonymous or stealth founders.** A founder posting under a pseudonym, with no company name on LinkedIn yet: create the contact as orphan (no `company_id`), put their description in `recap`.

Add yours below as your CRM evolves.
