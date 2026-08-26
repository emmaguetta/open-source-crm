import type { Company, Contact, Call } from '../parseTSV'

// One actionable item = one deal = one next move, derived from every channel.
// Ids are shared with the build-todo Claude Code skill, which writes tailored
// drafts into data/todos-state.json under the same keys:
//   post-call  -> call:<call_id>
//   follow-up  -> relance:<company_id>
export type TodoItem = {
  id: string
  kind: 'post-call' | 'follow-up'
  companyId: string
  companyName: string
  funnelStage: string
  temperature: string
  contactId: string
  contactName: string
  channel: string
  why: string
  lastDate: string
  fallbackDraft: string
}

export type TodosState = {
  done: Record<string, string> // item id -> ISO date it was marked done
  drafts: Record<string, string> // item id -> message draft
}

const CLOSED_STAGE = /^(win|won|lost|closed)/i
// A real conversation type (from the sync) vs a call/meeting
const CHANNEL_OF = (type: string): string => {
  if (/linkedin/i.test(type)) return 'LinkedIn'
  if (/whatsapp/i.test(type)) return 'WhatsApp'
  if (/email|mail/i.test(type)) return 'Email'
  return 'Email'
}
const IS_CALL = (type: string) => /call|meeting|demo|visio/i.test(type) && !/linkedin|whatsapp|email|dm/i.test(type)

// Silence thresholds in days before a deal needs a follow-up. Tune to your cycle.
const SILENCE_THRESHOLDS: Record<string, number> = { hot: 5, warm: 10, cold: 21 }
const DEFAULT_THRESHOLD = 21
// A call within this window with a pending next action = post-call follow-up
const POST_CALL_WINDOW = 7

export function daysSince(iso: string): number {
  if (!iso) return Infinity
  const d = Date.parse(iso)
  if (Number.isNaN(d)) return Infinity
  return Math.floor((Date.now() - d) / 86400000)
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10)
}

const firstName = (name: string) => (name ?? '').trim().split(/\s+/)[0] ?? ''

function tempRank(t: string): number {
  const s = (t ?? '').toLowerCase()
  if (s.startsWith('hot')) return 0
  if (s.startsWith('warm')) return 1
  return 2
}

// Contact ids that have an upcoming meeting (from data/events.tsv)
export function parseBookedContacts(eventsText: string): Set<string> {
  const booked = new Set<string>()
  const lines = eventsText.replace(/\r\n/g, '\n').split('\n').filter(Boolean)
  if (lines.length < 2) return booked
  const headers = lines[0].split('\t')
  const ci = headers.indexOf('contact_id')
  if (ci === -1) return booked
  for (const line of lines.slice(1)) {
    const id = line.split('\t')[ci]
    if (id) booked.add(id)
  }
  return booked
}

export function buildTodos(
  companies: Company[],
  contacts: Contact[],
  calls: Call[],
  booked: Set<string>,
): TodoItem[] {
  const contactsByCompany = new Map<string, Contact[]>()
  for (const c of contacts) {
    if (!c.company_id) continue
    const arr = contactsByCompany.get(c.company_id) ?? []
    arr.push(c)
    contactsByCompany.set(c.company_id, arr)
  }
  const callsByContact = new Map<string, Call[]>()
  for (const call of calls) {
    if (!call.contact_id) continue
    const arr = callsByContact.get(call.contact_id) ?? []
    arr.push(call)
    callsByContact.set(call.contact_id, arr)
  }
  const contactById = new Map(contacts.map((c) => [c.id, c]))

  const items: TodoItem[] = []
  for (const co of companies) {
    if (!co.funnel_stage || CLOSED_STAGE.test(co.funnel_stage)) continue
    const cts = contactsByCompany.get(co.id) ?? []
    if (cts.length === 0) continue
    // meeting already on the calendar -> the deal is fine, no item
    if (cts.some((c) => booked.has(c.id))) continue
    const interactions = cts
      .flatMap((c) => callsByContact.get(c.id) ?? [])
      .filter((c) => c.date)
      .sort((a, b) => b.date.localeCompare(a.date))
    if (interactions.length === 0) continue
    const last = interactions[0]
    const contact = contactById.get(last.contact_id) ?? cts[0]
    const temperature = [...cts].sort((a, b) => tempRank(a.temperature) - tempRank(b.temperature))[0].temperature || ''
    const base = {
      companyId: co.id,
      companyName: co.name,
      funnelStage: co.funnel_stage,
      temperature,
      contactId: contact.id,
      contactName: contact.name,
      lastDate: last.date,
    }
    const silent = daysSince(last.date)
    if (IS_CALL(last.type) && silent <= POST_CALL_WINDOW && last.next_action) {
      items.push({
        ...base,
        id: `call:${last.id}`,
        kind: 'post-call',
        channel: 'Email',
        why: `Call on ${last.date}: ${last.next_action}`,
        fallbackDraft:
          `Hi ${firstName(contact.name)},\n\nGreat talking earlier. Following up on what we agreed: ${last.next_action}\n\nAnything I missed?`,
      })
    } else {
      const threshold = SILENCE_THRESHOLDS[(temperature || '').toLowerCase()] ?? DEFAULT_THRESHOLD
      if (silent < threshold) continue
      items.push({
        ...base,
        id: `relance:${co.id}`,
        kind: 'follow-up',
        channel: CHANNEL_OF(last.type),
        why: `No news for ${silent} days (last: ${last.type} on ${last.date})`,
        fallbackDraft:
          `Hi ${firstName(contact.name)},\n\nCircling back on our last conversation. Is this still on your radar?\n\nHappy to pick it up whenever works for you.`,
      })
    }
  }

  // post-call first, then hottest, then longest silence
  return items.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'post-call' ? -1 : 1
    const t = tempRank(a.temperature) - tempRank(b.temperature)
    if (t !== 0) return t
    return a.lastDate.localeCompare(b.lastDate)
  })
}

export async function fetchTodosState(): Promise<TodosState> {
  const res = await fetch('/api/todos-state', { cache: 'no-store' })
  if (!res.ok) return { done: {}, drafts: {} }
  const parsed = (await res.json()) as Partial<TodosState>
  return { done: parsed.done ?? {}, drafts: parsed.drafts ?? {} }
}

export async function saveTodosState(state: TodosState): Promise<void> {
  await fetch('/api/todos-state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(state),
  })
}

export async function fetchEventsText(): Promise<string> {
  try {
    const res = await fetch('/api/events', { cache: 'no-store' })
    if (!res.ok) return ''
    return await res.text()
  } catch {
    return ''
  }
}
