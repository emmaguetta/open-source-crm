---
title: CRM rules — schema, conventions, edge cases
type: knowledge
status: template
---

# CRM rules

This file describes how your CRM works. Claude reads it before adding or editing data. Edit it when your business rules change.

For the scoring model itself: see [icp.md](icp.md).

## Schema

Three TSVs in `/data`:

| File | Holds |
| --- | --- |
| `companies.tsv` | One row per company you track |
| `contacts.tsv` | One row per person, linked to a company via `company_id` |
| `calls.tsv` | One row per interaction (call, DM, email), linked to a contact via `contact_id` |

Foreign keys:
- `contacts.company_id` -> `companies.id` (can be empty for an orphan contact)
- `calls.contact_id` -> `contacts.id` (never empty)

## Enums

These columns are dropdowns. Edit the allowed values in `crm-app/src/lib/fieldOptions.ts` if you want to add/remove values.

- `companies.industry`, `companies.funnel_stage`, `companies.currency`
- `contacts.funnel_stage`, `contacts.temperature`, `contacts.source`
- `calls.type`

## Conventions

- Dates: ISO format `YYYY-MM-DD`.
- IDs: lowercase slug, kebab-case (e.g., `acme-corp`, `marie-dupont`).
- IDs are immutable. Once created, never change them — they are foreign keys.

## Cascade

`funnel_stage` is stored on the company. If a contact has a `company_id`, the contact inherits the company's funnel stage. If a contact has no `company_id`, `funnel_stage` can be set directly on the contact.

## Edge cases

(Add the situations specific to your business as you encounter them. Example: "Schools and universities are not companies; if a contact is a student, leave `company_id` empty and put the school name in `job_title`.")
