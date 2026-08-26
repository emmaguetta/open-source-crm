import { useEffect, useMemo, useState } from 'react'
import type { Company, Contact, Call } from '../parseTSV'
import { Badge, tempColors, funnelStageColors } from '../components/Badge'
import {
  buildTodos,
  parseBookedContacts,
  fetchEventsText,
  fetchTodosState,
  saveTodosState,
  todayISO,
  type TodoItem,
  type TodosState,
} from '../lib/todos'

// The daily to-do: one line per deal, the message ready in the drawer.
// Tailored drafts come from the build-todo Claude Code skill (todos-state.json);
// without them the drawer shows a generic fallback.
export function TodosView({
  companies,
  contacts,
  calls,
  onOpenCompany,
  onOpenContact,
}: {
  companies: Company[]
  contacts: Contact[]
  calls: Call[]
  onOpenCompany: (id: string) => void
  onOpenContact: (id: string) => void
}) {
  const [state, setState] = useState<TodosState>({ done: {}, drafts: {} })
  const [eventsText, setEventsText] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)
  const [draftEdit, setDraftEdit] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    void fetchTodosState().then(setState)
    void fetchEventsText().then(setEventsText)
  }, [])

  const booked = useMemo(() => parseBookedContacts(eventsText), [eventsText])
  const items = useMemo(
    () => buildTodos(companies, contacts, calls, booked),
    [companies, contacts, calls, booked],
  )
  const open = items.filter((i) => !state.done[i.id])
  const done = items.filter((i) => state.done[i.id])
  const visible = showDone ? done : open
  const selectedItem = items.find((i) => i.id === selected) ?? null
  const hasSkillDrafts = Object.values(state.drafts).some((d) => d.trim())

  const openDrawer = (item: TodoItem) => {
    setSelected(item.id)
    setDraftEdit(state.drafts[item.id] ?? item.fallbackDraft)
    setCopied(false)
  }

  const persist = async (next: TodosState) => {
    setState(next)
    await saveTodosState(next)
  }

  const markDone = async (item: TodoItem) => {
    const next = { ...state, done: { ...state.done, [item.id]: todayISO() } }
    if (selected === item.id) setSelected(null)
    await persist(next)
  }
  const markUndone = async (item: TodoItem) => {
    const doneMap = { ...state.done }
    delete doneMap[item.id]
    await persist({ ...state, done: doneMap })
  }
  const saveDraft = async () => {
    if (!selectedItem) return
    await persist({ ...state, drafts: { ...state.drafts, [selectedItem.id]: draftEdit } })
  }
  const copyDraft = async () => {
    await navigator.clipboard.writeText(draftEdit)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const postCall = visible.filter((i) => i.kind === 'post-call')
  const followUps = visible.filter((i) => i.kind === 'follow-up')

  return (
    <div className="flex gap-4">
      <div className="min-w-0 flex-1 space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-sm text-zinc-500">
            {open.length} to do · {done.length} done
          </div>
          <button
            onClick={() => setShowDone(!showDone)}
            className="rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            {showDone ? 'Show open' : 'Show done'}
          </button>
        </div>

        {!hasSkillDrafts && open.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            Drafts below are generic fallbacks. Open this folder in Claude Code and say
            {' '}<span className="font-mono font-medium">build my to-do</span> to get messages
            drafted from what was actually said on each deal.
          </div>
        )}

        {visible.length === 0 && (
          <div className="rounded-lg border border-zinc-200 bg-white p-12 text-center text-sm text-zinc-500">
            {showDone
              ? 'Nothing marked done yet.'
              : 'Nothing to chase. Run the sync (and log your calls) to keep this fresh.'}
          </div>
        )}

        {postCall.length > 0 && (
          <Section title={`Post-call follow-ups (${postCall.length})`}>
            {postCall.map((i) => (
              <Row key={i.id} item={i} isDone={showDone} selected={selected === i.id}
                hasDraft={!!state.drafts[i.id]?.trim()}
                onSelect={() => openDrawer(i)}
                onOpenCompany={onOpenCompany}
                onToggleDone={() => (showDone ? markUndone(i) : markDone(i))} />
            ))}
          </Section>
        )}
        {followUps.length > 0 && (
          <Section title={`Follow-ups due (${followUps.length})`}>
            {followUps.map((i) => (
              <Row key={i.id} item={i} isDone={showDone} selected={selected === i.id}
                hasDraft={!!state.drafts[i.id]?.trim()}
                onSelect={() => openDrawer(i)}
                onOpenCompany={onOpenCompany}
                onToggleDone={() => (showDone ? markUndone(i) : markDone(i))} />
            ))}
          </Section>
        )}
      </div>

      {selectedItem && (
        <aside className="w-[420px] shrink-0 self-start rounded-lg border border-zinc-200 bg-white p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <button
                onClick={() => onOpenCompany(selectedItem.companyId)}
                className="text-base font-semibold hover:underline"
              >
                {selectedItem.companyName}
              </button>
              <div className="mt-0.5 text-sm text-zinc-500">
                <button onClick={() => onOpenContact(selectedItem.contactId)} className="hover:underline">
                  {selectedItem.contactName}
                </button>
                {' · '}{selectedItem.channel}
              </div>
            </div>
            <button onClick={() => setSelected(null)} className="text-zinc-400 hover:text-zinc-700">✕</button>
          </div>
          <p className="mt-2 text-sm text-zinc-600">{selectedItem.why}</p>
          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-xs text-zinc-500">
              <span>
                {state.drafts[selectedItem.id]?.trim() ? 'Draft' : 'Generic fallback (no tailored draft yet)'}
              </span>
            </div>
            <textarea
              value={draftEdit}
              onChange={(e) => setDraftEdit(e.target.value)}
              rows={10}
              className="w-full rounded-md border border-zinc-300 p-2.5 text-sm leading-relaxed focus:border-zinc-500 focus:outline-none"
            />
          </div>
          <div className="mt-2 flex gap-2">
            <button onClick={copyDraft}
              className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700">
              {copied ? 'Copied!' : 'Copy'}
            </button>
            <button onClick={saveDraft}
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
              Save draft
            </button>
            <button onClick={() => markDone(selectedItem)}
              className="ml-auto rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-700 hover:bg-emerald-100">
              Mark done
            </button>
          </div>
        </aside>
      )}
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</h2>
      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">{children}</div>
    </div>
  )
}

function Row({
  item,
  isDone,
  selected,
  hasDraft,
  onSelect,
  onOpenCompany,
  onToggleDone,
}: {
  item: TodoItem
  isDone: boolean
  selected: boolean
  hasDraft: boolean
  onSelect: () => void
  onOpenCompany: (id: string) => void
  onToggleDone: () => void
}) {
  return (
    <div
      onClick={onSelect}
      className={`flex cursor-pointer items-center gap-3 border-b border-zinc-100 px-4 py-3 last:border-b-0 ${
        selected ? 'bg-zinc-50' : 'hover:bg-zinc-50'
      } ${isDone ? 'opacity-60' : ''}`}
    >
      <input
        type="checkbox"
        checked={isDone}
        onChange={onToggleDone}
        onClick={(e) => e.stopPropagation()}
        className="h-4 w-4 accent-zinc-900"
      />
      <button
        onClick={(e) => {
          e.stopPropagation()
          onOpenCompany(item.companyId)
        }}
        className="w-44 shrink-0 truncate text-left text-sm font-medium hover:underline"
      >
        {item.companyName}
      </button>
      {item.temperature && <Badge className={tempColors[item.temperature]}>{item.temperature}</Badge>}
      {item.funnelStage && <Badge className={funnelStageColors[item.funnelStage]}>{item.funnelStage}</Badge>}
      <span className="min-w-0 flex-1 truncate text-sm text-zinc-600">{item.why}</span>
      <span className="shrink-0 text-xs text-zinc-400">{item.channel}</span>
      <span
        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
          hasDraft ? 'bg-emerald-100 text-emerald-700' : 'bg-zinc-100 text-zinc-500'
        }`}
      >
        {hasDraft ? 'Draft ready' : 'No draft'}
      </span>
    </div>
  )
}
