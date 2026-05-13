---
title: ICP — your scoring model
type: knowledge
status: template
---

# ICP — your scoring model

This file defines how you score prospects. Claude Code and any skill you write reads this file as the source of truth. Edit it when your ICP changes — no code to touch.

## How scoring works (replace with your model)

(Describe your scoring dimensions in 1-2 paragraphs. Example: "I score on 3 dimensions: company fit, persona fit, and engagement.")

## Company types

(List the types of companies you sell to. Each company you add to the CRM gets one of these as its `company_type`. Example:)

- `<type-a>` — short description
- `<type-b>` — short description
- `<type-c>` — short description

## Criteria per company type

(For each type above, list the 2-4 criteria a company needs to validate to score 1, 2, or 3 out of 3. Example:)

**`<type-a>`**
1. <Criterion 1>
2. <Criterion 2>
3. <Criterion 3>

## Persona types

(List the roles you actually want to talk to inside companies, and the default score you assign to each. Example:)

| Persona | Default score |
| --- | --- |
| `<persona-a>` | 3 |
| `<persona-b>` | 2 |
| `<persona-c>` | 1 |
| `other` | 0 |

## Dominant signal

(Describe the one criterion that matters more than the others. The one you would never compromise on.)
