import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, Outlet, useLocation, useSearchParams } from 'react-router-dom'
import { AnimatePresence, m, useReducedMotion } from 'motion/react'
import { toast } from 'sonner'
import { Activity, AlertCircle, ArrowRight, ArrowUpRight, CalendarClock, Check, CheckCircle2, Clock3, Copy, Filter, LayoutGrid, List, Plus, RotateCcw, Search, Send, Target, X, Trash2 } from 'lucide-react'
import { api, assistantErrorMessage, errorMessage, getActivity, getSummary, listTasks, sendAssistant, type HistoryEntry, type Summary, type Task } from '@/lib/api'
import { TaskCard } from '@/components/task-card'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { HoldToConfirm, MagneticContent } from '@/components/interaction-controls'
import { usePreferences } from '@/components/app-shell'
import { resetSpotlight, updateSpotlight } from '@/lib/spotlight'

const AssistantOrb = lazy(() => import('@/components/assistant-orb').then((module) => ({ default: module.AssistantOrb })))
const AnalyticsCharts = lazy(() => import('@/components/analytics-charts').then((module) => ({ default: module.AnalyticsCharts })))
const AssistantMarkdown = lazy(() => import('@/components/assistant-markdown'))
type ChatMessage = { id: number; role: 'assistant' | 'user' | 'error'; text: string; retryMessage?: string }
type ViewMode = 'board' | 'table'

const blankSummary: Summary = { total: 0, green: 0, amber: 0, red: 0, attention: 0, overdue: 0, budget: '0', spent: '0' }
const statusMeta = {
  green: { label: 'On track', dot: 'bg-emerald-400', tone: 'text-emerald-300' },
  amber: { label: 'At risk', dot: 'bg-amber-400', tone: 'text-amber-300' },
  red: { label: 'Over budget', dot: 'bg-rose-400', tone: 'text-rose-300' },
}

function money(value: string | number) {
  const amount = Number(value)
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Number.isFinite(amount) ? amount : 0)
}

function prettyDate(value: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) {
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, options)
}

export function DashboardPage() {
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const [tasks, setTasks] = useState<Task[]>([])
  const [allTasks, setAllTasks] = useState<Task[]>([])
  const [summary, setSummary] = useState<Summary>(blankSummary)
  const [activity, setActivity] = useState<HistoryEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [viewMode, setViewMode] = useState<ViewMode>('table')
  const [sort, setSort] = useState('deadline')
  const [chat, setChat] = useState<ChatMessage[]>([{ id: 1, role: 'assistant', text: 'I’m ready when you are. Ask about task status, budget pressure, deadlines, or request a task change.' }])
  const [prompt, setPrompt] = useState('')
  const [asking, setAsking] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<number | null>(null)
  const [assistantState, setAssistantState] = useState<'idle' | 'processing' | 'responding' | 'error'>('idle')
  const [copied, setCopied] = useState<number | null>(null)
  const requestInFlight = useRef(false)
  const activeView = location.pathname === '/tasks' ? 'tasks' : location.pathname === '/board' ? 'board' : location.pathname === '/activity' ? 'activity' : 'overview'
  const chatEnd = useRef<HTMLDivElement>(null)
  const reducedMotion = useReducedMotion()
  const { effects } = usePreferences()
  const staticMotion = reducedMotion || effects === 'off'
  const query = searchParams.get('q') ?? ''
  const selectedStatus = searchParams.get('status') ?? ''
  const selectedDeadline = searchParams.get('deadline') ?? ''

  async function refresh(showLoading = true) {
    if (showLoading) setLoading(true)
    setError('')
    try {
      const filters: Record<string, string> = {}
      if (query) filters.q = query
      if (selectedStatus) filters.status = selectedStatus
      if (selectedDeadline) filters.deadline = selectedDeadline
      const [visible, full, summaryData, recent] = await Promise.all([
        listTasks(filters), listTasks(), getSummary(), getActivity(),
      ])
      setTasks(visible)
      setAllTasks(full)
      setSummary(summaryData)
      setActivity(recent)
      window.dispatchEvent(new Event('taskflow:task-change'))
    } catch (issue) {
      setError(errorMessage(issue))
    } finally {
      if (showLoading) setLoading(false)
    }
  }

  useEffect(() => { void refresh() }, [query, selectedStatus, selectedDeadline])
  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest' }) }, [chat, reducedMotion])

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const next = new URLSearchParams()
    for (const field of ['q', 'status', 'deadline']) {
      const value = String(values.get(field) ?? '').trim()
      if (value) next.set(field, value)
    }
    setSearchParams(next)
  }

  async function askAssistant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const message = prompt.trim()
    if (!message || requestInFlight.current) return
    setPrompt('')
    await requestAssistant(message)
  }

  async function requestAssistant(message: string, retryMessageId?: number) {
    if (!message || requestInFlight.current) return
    requestInFlight.current = true
    setAsking(true)
    setAssistantState('processing')
    if (retryMessageId !== undefined) {
      setChat((items) => items.filter((item) => item.id !== retryMessageId))
    } else {
      setChat((items) => [...items, { id: Date.now(), role: 'user', text: message }])
    }
    try {
      const response = await sendAssistant(message, Boolean(pendingDelete && /^(yes|confirm|delete)$/i.test(message)))
      setChat((items) => [...items, { id: Date.now() + 1, role: 'assistant', text: response.reply }])
      setPendingDelete(response.action === 'confirm_delete' ? response.task_number ?? null : null)
      setAssistantState('responding')
      if (!['answer', 'confirm_delete'].includes(response.action)) {
        toast.success(response.action === 'deleted' ? 'Task deleted' : response.action === 'created' ? 'Task created' : 'Task updated')
        await refresh(false)
      }
      window.setTimeout(() => setAssistantState((state) => state === 'responding' ? 'idle' : state), 1600)
    } catch (issue) {
      const failure = assistantErrorMessage(issue)
      setChat((items) => [...items, { id: Date.now() + 1, role: 'error', text: failure.message, ...(failure.retryable ? { retryMessage: message } : {}) }])
      setAssistantState('error')
    } finally {
      requestInFlight.current = false
      setAsking(false)
    }
  }

  async function copyMessage(message: ChatMessage) {
    try {
      await navigator.clipboard.writeText(message.text)
      setCopied(message.id)
      toast.success('Response copied')
      window.setTimeout(() => setCopied((id) => id === message.id ? null : id), 1400)
    } catch {
      toast.error('Could not copy this response')
    }
  }

  const sortedTasks = useMemo(() => [...tasks].sort((a, b) => {
    if (sort === 'budget') return Number(b.spent_budget) / Number(b.original_budget) - Number(a.spent_budget) / Number(a.original_budget)
    if (sort === 'name') return a.name.localeCompare(b.name)
    return a.deadline_date.localeCompare(b.deadline_date)
  }), [tasks, sort])
  const nextDeadlines = useMemo(() => [...allTasks].sort((a, b) => a.deadline_date.localeCompare(b.deadline_date)).slice(0, 4), [allTasks])
  const focusTasks = allTasks.filter((task) => task.status !== 'green').slice(0, 4)
  const stats = [
    { label: 'Active portfolio', value: summary.total, note: 'Tasks in your workspace', icon: Target, color: 'from-indigo-500/20 to-violet-500/5', symbol: '01' },
    { label: 'Budget on track', value: summary.green, note: `${summary.amber} at risk · ${summary.red} over budget`, icon: CheckCircle2, color: 'from-emerald-500/15 to-cyan-500/5', symbol: '02' },
    { label: 'Needs attention', value: summary.attention, note: 'Amber and red budget signals', icon: AlertCircle, color: 'from-amber-500/15 to-rose-500/5', symbol: '03' },
    { label: 'Past deadline', value: summary.overdue, note: 'Tasks beyond their due date', icon: CalendarClock, color: 'from-rose-500/15 to-violet-500/5', symbol: '04' },
  ]
  const displayedMode: ViewMode = activeView === 'overview' || activeView === 'board' ? 'board' : viewMode

  return (
    <div className="space-y-7 sm:space-y-9">
      <AnimatePresence mode="wait" initial={false}>
      <m.div key={activeView} initial={staticMotion ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={staticMotion ? undefined : { opacity: 0, y: -4 }} transition={{ duration: staticMotion ? 0 : .16 }} className="space-y-7 sm:space-y-9">
      {error && <div role="alert" className="flex items-start gap-3 rounded-2xl border border-rose-400/20 bg-rose-500/10 p-4 text-sm text-rose-300"><AlertCircle className="mt-0.5 shrink-0" size={18} /><div className="flex-1"><strong>Could not load live workspace data</strong><p className="mt-1 text-xs opacity-80">{error}</p></div><Button variant="secondary" size="sm" onClick={() => void refresh()}>Retry</Button></div>}

      {activeView === 'overview' && <>
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div><p className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.18em] text-violet-400"><span className="h-px w-5 bg-violet-400/50" /> Project intelligence <span className="text-slate-600">/</span> {new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}</p><h1 className="text-[32px] font-semibold tracking-[-.045em] text-slate-950 sm:text-[42px]">Good day<span className="text-violet-400">.</span></h1><p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">One calm view of delivery, budget health, and the next decision worth making.</p></div>
        <div className="flex items-center gap-2"><span className="hidden items-center gap-2 rounded-xl border border-border px-3 py-2 text-[10px] font-semibold text-slate-500 sm:inline-flex"><span className="size-1.5 animate-pulse rounded-full bg-cyan-400" /> LIVE WORKSPACE</span></div>
      </section>

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4" aria-label="Task portfolio summary">
        {stats.map(({ label, value, note, icon: Icon, color, symbol }, index) => <m.div key={label} initial={staticMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: staticMotion ? 0 : .34, delay: staticMotion ? 0 : index * .045 }} whileHover={staticMotion ? undefined : { y: -2, transition: { duration: .16 } }}><Card className="premium-card spotlight-card h-full min-h-[142px] p-4 sm:min-h-[160px] sm:p-5" onPointerMove={updateSpotlight} onPointerLeave={resetSpotlight}><div className={`absolute -right-4 -top-8 size-28 rounded-full bg-gradient-to-br ${color} blur-2xl`} /><div className="relative flex items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-500 sm:text-sm">{label}</span><span className="summary-icon grid size-9 place-items-center rounded-xl border border-white/5 bg-white/5 text-violet-300"><Icon size={17} /></span></div><strong className="metric-value relative mt-5 block text-[30px] font-semibold leading-none text-slate-950 sm:text-[36px]">{loading ? <span className="inline-block h-8 w-12 animate-pulse rounded bg-slate-100" /> : <AnimatedNumber value={value} disabled={staticMotion} />}</strong><div className="relative mt-3 flex items-center justify-between gap-1"><span className="truncate text-[9px] text-slate-500 sm:text-[10px]">{note}</span><span className="font-mono text-[9px] text-slate-600">{symbol}</span></div></Card></m.div>)}
      </section>

      <section className="grid gap-4 2xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,.65fr)]">
        <Suspense fallback={<AnalyticsSkeleton />}><AnalyticsCharts tasks={allTasks} summary={summary} effects={effects} /></Suspense>

        <Card id="assistant" className="premium-card assistant-card min-h-[280px] p-4 sm:p-5"><div className="relative z-[1] flex h-full flex-col"><div className="flex items-center justify-between gap-3"><div><p className="section-kicker mb-1 text-violet-300">TASKFLOW INTELLIGENCE</p><h2 className="text-base font-semibold tracking-tight">AI copilot</h2></div><span className="flex items-center gap-1.5 rounded-full border border-emerald-400/15 bg-emerald-400/5 px-2.5 py-1 text-[9px] font-semibold text-emerald-300"><span className={`size-1.5 rounded-full ${assistantState === 'processing' ? 'animate-pulse bg-cyan-300 shadow-[0_0_9px_#47e4ff]' : assistantState === 'error' ? 'bg-rose-400' : 'bg-emerald-400'}`} />{assistantState}</span></div>
            <div className="my-2 flex items-center justify-center"><Suspense fallback={<div className="orb-stage"><div className={`orb-fallback orb-fallback-${assistantState}`} /></div>}><AssistantOrb state={assistantState} effects={effects} /></Suspense></div>
            <div className="assistant-scroll mb-2 flex max-h-28 min-h-12 flex-1 flex-col gap-2 overflow-y-auto pr-1" role="log" aria-live="polite" aria-label="AI assistant conversation">{chat.map((message) => <div key={message.id} className={`chat-bubble ${message.role === 'user' ? 'chat-bubble-user' : message.role === 'error' ? 'chat-bubble-error' : 'chat-bubble-ai'}`}><div className="flex items-start justify-between gap-2"><div className="min-w-0 flex-1">{message.role === 'user' || message.id === 1 ? message.text : <Suspense fallback={<p>{message.text}</p>}><AssistantMarkdown>{message.text}</AssistantMarkdown></Suspense>}</div>{message.role !== 'user' && <div className="flex shrink-0 items-center gap-1">{message.retryMessage && <button type="button" className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[9px] font-semibold text-violet-300 hover:bg-white/10 disabled:opacity-50" onClick={() => { if (message.retryMessage) void requestAssistant(message.retryMessage, message.id) }} disabled={asking}><RotateCcw size={11} /> Retry</button>}<button className="rounded-md p-1 text-slate-500 hover:bg-white/10 hover:text-violet-300" onClick={() => void copyMessage(message)} aria-label="Copy assistant response">{copied === message.id ? <Check size={12} /> : <Copy size={12} />}</button></div>}</div></div>)}{asking && <div className="chat-bubble chat-bubble-ai flex items-center gap-2" role="status"><span className="typing-dots"><i /><i /><i /></span>Reading the workspace…</div>}<div ref={chatEnd} /></div>
            <div className="assistant-suggestions mb-2 flex flex-wrap gap-1.5">{['What is most at risk?', 'Summarize overdue work', 'Which budget is highest?'].map((suggestion) => <button type="button" key={suggestion} onClick={() => setPrompt(suggestion)} disabled={asking}>{suggestion}</button>)}</div>
            <form onSubmit={askAssistant} className="flex gap-2"><label htmlFor="assistant-message" className="sr-only">Ask the AI assistant about your tasks</label><Input id="assistant-message" value={prompt} onChange={(event) => setPrompt(event.target.value)} maxLength={1000} placeholder="Ask about the work…" className="h-10 min-w-0 border-border/70 bg-card/70 text-xs placeholder:text-slate-500" disabled={asking} /><Button type="submit" size="icon" className="size-10 shrink-0" disabled={asking || !prompt.trim()} aria-label="Send to AI assistant" aria-busy={asking}><AnimatePresence mode="wait" initial={false}><m.span key={asking ? 'thinking' : 'ready'} className="inline-flex items-center justify-center" initial={staticMotion ? false : { opacity: 0, scale: .86 }} animate={{ opacity: 1, scale: 1 }} exit={staticMotion ? undefined : { opacity: 0, scale: .86 }} transition={{ duration: staticMotion ? 0 : .12 }}><MagneticContent enabled={!asking && !staticMotion} effects={effects === 'high' ? 'high' : 'balanced'}>{asking ? <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Send size={15} />}</MagneticContent></m.span></AnimatePresence></Button></form>
          </div></Card>
      </section>
      </>}

      {activeView !== 'activity' && <>
      {activeView !== 'overview' && <section className="mb-2"><p className="section-kicker mb-1">Workspace</p><h1 className="text-3xl font-semibold tracking-tight">{activeView === 'board' ? 'Budget status board' : 'Tasks'}</h1><p className="mt-2 text-sm text-slate-500">{activeView === 'board' ? 'Tasks grouped by their live budget status.' : 'Search and review the tasks in your workspace.'}</p></section>}
      <section className={activeView === 'overview' ? 'grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(290px,.7fr)]' : 'grid gap-4'}>
        <div id="tasks" className="min-w-0 scroll-mt-24">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="section-kicker mb-1">{activeView === 'overview' ? 'Delivery preview' : activeView === 'board' ? 'Budget lanes' : 'Delivery surface'}</p><div className="flex flex-wrap items-baseline gap-2"><h2 className="text-xl font-semibold tracking-tight">{activeView === 'board' ? 'RAG board' : 'Tasks'}</h2><span className="text-xs text-slate-500">{tasks.length}{tasks.length !== summary.total ? ` shown · ${summary.total} total` : ' live records'}</span></div></div><div className="flex items-center gap-2"><label className="sr-only" htmlFor="task-sort">Sort tasks</label><select id="task-sort" className="h-9 rounded-xl border border-border bg-card px-2.5 text-[10px] font-semibold text-slate-500 outline-none focus:border-violet-400" value={sort} onChange={(event) => setSort(event.target.value)}><option value="deadline">Sort: deadline</option><option value="budget">Sort: budget pressure</option><option value="name">Sort: name</option></select>{activeView === 'tasks' && <div className="view-switch" aria-label="Task display mode"><button type="button" aria-pressed={viewMode === 'board'} onClick={() => setViewMode('board')}><LayoutGrid size={13} /> Board</button><button type="button" aria-pressed={viewMode === 'table'} onClick={() => setViewMode('table')}><List size={13} /> Table</button></div>}</div></div>
          <form onSubmit={applyFilters} className="mb-3 grid gap-2 rounded-2xl border border-border bg-card/70 p-2 sm:grid-cols-[minmax(0,1fr)_135px_135px_auto_auto] sm:items-center">
            <label className="relative block min-w-0"><span className="sr-only">Search tasks</span><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><Input name="q" defaultValue={query} placeholder="Search live task data…" className="h-9 border-transparent bg-muted/40 pl-9 text-[11px] shadow-none" /></label>
            <label className="sr-only" htmlFor="task-status-filter">Filter by budget status</label><select id="task-status-filter" name="status" defaultValue={selectedStatus} className="h-9 rounded-xl border border-border bg-card px-2.5 text-[10px] font-semibold text-slate-500 outline-none focus:border-violet-400"><option value="">All budget signals</option><option value="green">On track</option><option value="amber">At risk</option><option value="red">Over budget</option></select>
            <label className="sr-only" htmlFor="task-deadline-filter">Filter by deadline</label><select id="task-deadline-filter" name="deadline" defaultValue={selectedDeadline} className="h-9 rounded-xl border border-border bg-card px-2.5 text-[10px] font-semibold text-slate-500 outline-none focus:border-violet-400"><option value="">All deadlines</option><option value="upcoming">Next 7 days</option><option value="overdue">Overdue</option></select>
            <Button type="submit" variant="secondary" className="h-9 text-[10px]"><Filter size={13} /> Filter</Button>
            {(query || selectedStatus || selectedDeadline) && <Button type="button" variant="ghost" className="h-9 text-[10px]" onClick={() => setSearchParams(new URLSearchParams())}><X size={13} /> Clear</Button>}
          </form>
          {displayedMode === 'board' && <p className="mb-3 flex items-center gap-1.5 text-[9px] text-slate-500"><AlertCircle size={12} /> Board columns reflect automatic budget RAG status and are read-only.</p>}
          <div className="min-h-[260px]" aria-busy={loading}>
            <AnimatePresence mode="wait" initial={false}>
              {loading && !tasks.length ? <m.div key="loading" initial={staticMotion ? false : { opacity: .55 }} animate={{ opacity: 1 }} exit={staticMotion ? undefined : { opacity: 0 }} transition={{ duration: staticMotion ? 0 : .14 }}><TaskSkeletons mode={displayedMode} /></m.div>
                : tasks.length ? <m.div key="data" initial={staticMotion ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={staticMotion ? undefined : { opacity: 0 }} transition={{ duration: staticMotion ? 0 : .16 }}>{displayedMode === 'board' ? <div className="grid gap-3 xl:grid-cols-3">{(['green', 'amber', 'red'] as const).map((status) => <div className="board-column" key={status}><div className="board-column-head"><span className="flex items-center gap-2 text-xs font-semibold"><span className={`size-2 rounded-full ${statusMeta[status].dot}`} />{statusMeta[status].label}</span><span className="rounded-lg border border-border px-2 py-0.5 text-[9px] text-slate-500">{sortedTasks.filter((task) => task.status === status).length}</span></div><div className="grid gap-3">{sortedTasks.filter((task) => task.status === status).map((task, taskIndex) => <m.div key={task.task_number} initial={staticMotion ? false : { opacity: 0, y: 9 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: staticMotion ? 0 : .26, delay: staticMotion ? 0 : Math.min(taskIndex, 6) * .035 }}><TaskCard task={task} onChanged={() => void refresh(false)} /></m.div>)}{!sortedTasks.some((task) => task.status === status) && <p className="rounded-xl border border-dashed border-border px-3 py-5 text-center text-[10px] text-slate-500">Nothing in this lane.</p>}</div></div>)}</div> : <TaskTable tasks={sortedTasks} onChanged={() => void refresh(false)} motionEnabled={!staticMotion} />}</m.div>
                  : <m.div key="empty" initial={staticMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: staticMotion ? 0 : .14 }}><Card className="premium-card flex min-h-56 flex-col items-center justify-center px-6 py-9 text-center"><span className="mb-3 grid size-11 place-items-center rounded-2xl border border-violet-400/10 bg-violet-400/10 text-violet-300"><Search size={18} /></span><h3 className="font-semibold">{query || selectedStatus || selectedDeadline ? 'No matching tasks' : 'Your workspace is ready'}</h3><p className="mt-1 max-w-sm text-xs leading-5 text-slate-500">{query || selectedStatus || selectedDeadline ? 'Try another search, or clear a filter.' : 'Create a real task to start tracking its timeline and budget.'}</p>{query || selectedStatus || selectedDeadline ? <Button variant="secondary" className="mt-4" onClick={() => setSearchParams(new URLSearchParams())}>Clear filters</Button> : <Button asChild className="mt-4"><Link to="/tasks/new"><Plus size={15} /> Create first task</Link></Button>}</Card></m.div>}
            </AnimatePresence>
          </div>
        </div>
        {activeView === 'overview' && <div className="grid content-start gap-4">
          <Card className="premium-card p-4 sm:p-5"><div className="mb-4 flex items-center justify-between"><div><p className="section-kicker mb-1">Signal queue</p><h2 className="text-sm font-semibold">Needs a look</h2></div><span className="rounded-lg border border-border px-2 py-1 text-[9px] text-slate-500">{summary.attention} ACTIVE</span></div>{focusTasks.length ? <div className="grid gap-2">{focusTasks.map((task) => <Link key={task.task_number} to={`/tasks/${task.task_number}`} className="focus-row flex items-start gap-3 rounded-xl border border-border/70 p-3 transition-colors hover:border-violet-400/30 hover:bg-violet-400/5"><span className={`mt-1 size-2 shrink-0 rounded-full ${statusMeta[task.status].dot}`} /><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{task.name}</span><span className="mt-1 block truncate text-[10px] text-slate-500">{task.budget_percent}% budget used · due {prettyDate(task.deadline_date)}</span></span><ArrowUpRight size={14} className="mt-0.5 shrink-0 text-slate-500" /></Link>)}</div> : <p className="rounded-xl border border-dashed border-border px-3 py-5 text-center text-xs text-slate-500">No amber or red budget signals right now.</p>}</Card>
          <Card className="premium-card p-4 sm:p-5"><div className="mb-3 flex items-center justify-between"><div><p className="section-kicker mb-1">Forward view</p><h2 className="text-sm font-semibold">Upcoming deadlines</h2></div><CalendarClock size={15} className="text-cyan-300" /></div><div className="grid gap-1">{nextDeadlines.map((task) => { const overdue = new Date(`${task.deadline_date}T23:59:59`) < new Date(); return <Link key={task.task_number} to={`/tasks/${task.task_number}`} className="deadline-row flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-muted/50"><span className={`grid size-8 shrink-0 place-items-center rounded-xl ${overdue ? 'bg-rose-400/10 text-rose-300' : 'bg-cyan-400/10 text-cyan-300'}`}><Clock3 size={14} /></span><span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-semibold">{task.name}</span><span className="text-[9px] text-slate-500">{overdue ? 'Past due' : 'Due'} · {prettyDate(task.deadline_date, { month: 'short', day: 'numeric', year: 'numeric' })}</span></span><ArrowRight size={13} className="text-slate-600" /></Link>})}{!nextDeadlines.length && <p className="px-2 py-4 text-center text-[10px] text-slate-500">No deadline records yet.</p>}</div></Card>
          <RecentActivity activity={activity} />
        </div>}
      </section>
      </>}

      {activeView === 'activity' && <section className="grid gap-4"><div><p className="section-kicker mb-1">Workspace trace</p><h1 className="text-3xl font-semibold tracking-tight">Activity</h1><p className="mt-2 text-sm text-slate-500">Recorded task changes from your workspace.</p></div><RecentActivity activity={activity} expanded /></section>}
      <Outlet />
      </m.div>
      </AnimatePresence>
    </div>
  )
}

function AnimatedNumber({ value, disabled }: { value: number; disabled: boolean }) {
  const [display, setDisplay] = useState(disabled ? value : 0)
  const previous = useRef(0)
  useEffect(() => {
    if (disabled) { previous.current = value; setDisplay(value); return }
    let frame = 0
    const from = previous.current
    const started = performance.now()
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / 520)
      const eased = 1 - (1 - progress) ** 3
      const current = Math.round(from + (value - from) * eased)
      setDisplay(current)
      if (progress < 1) frame = requestAnimationFrame(tick)
      else previous.current = value
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [value, disabled])
  return <>{new Intl.NumberFormat().format(display)}</>
}

function RecentActivity({ activity, expanded = false }: { activity: HistoryEntry[]; expanded?: boolean }) {
  const events = expanded ? activity : activity.slice(0, 5)
  return <Card id="activity" className="premium-card scroll-mt-24 p-4 sm:p-5"><div className="mb-4 flex items-center justify-between"><div><p className="section-kicker mb-1">Workspace trace</p><h2 className="text-sm font-semibold">{expanded ? 'Recorded changes' : 'Recent activity'}</h2></div><Activity size={15} className="text-violet-300" /></div>{events.length ? <div>{events.map((item) => <div className="activity-item" key={item.id}><span className="activity-mark">{item.action === 'created' ? <Plus size={13} /> : <Activity size={13} />}</span><div className="min-w-0"><Link to={`/tasks/${item.task_number}`} className="block truncate text-[11px] font-semibold hover:text-violet-300">{item.task_name}</Link><p className="mt-0.5 text-[10px] text-slate-500">{item.action} · {new Date(item.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p></div></div>)}</div> : <p className="text-xs text-slate-500">Task changes will appear here as they’re recorded.</p>}</Card>
}

function AnalyticsSkeleton() { return <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_230px]"><Card className="h-[280px] animate-pulse bg-card" /><Card className="h-[280px] animate-pulse bg-card" /></div> }

function TaskSkeletons({ mode }: { mode: ViewMode }) {
  if (mode === 'table') return <Card role="status" aria-label="Loading task table" className="premium-card min-h-[300px] overflow-hidden p-4">
    <div className="grid h-9 grid-cols-[1.5fr_1fr_1fr_.8fr_.6fr] items-center gap-3 border-b border-border px-2">{[0, 1, 2, 3, 4].map((item) => <span key={item} className="h-2.5 animate-pulse rounded bg-muted" />)}</div>
    {Array.from({ length: 5 }, (_, row) => <div key={row} className="grid h-[51px] grid-cols-[1.5fr_1fr_1fr_.8fr_.6fr] items-center gap-3 border-b border-border/50 px-2 last:border-0">{[0, 1, 2, 3, 4].map((item) => <span key={item} className={`h-3 animate-pulse rounded bg-muted ${item === 0 ? 'w-4/5' : item === 4 ? 'ml-auto w-3/5' : 'w-2/3'}`} />)}</div>)}
  </Card>
  return <div role="status" aria-label="Loading task board" className="grid gap-3 xl:grid-cols-3">{[0, 1, 2].map((column) => <div key={column} className="board-column min-h-[360px] animate-pulse"><div className="board-column-head"><span className="h-3 w-24 rounded bg-muted" /><span className="h-5 w-8 rounded bg-muted" /></div><div className="grid gap-3"><div className="min-h-[300px] rounded-2xl border border-border bg-card/70 p-4"><div className="flex items-center gap-2"><span className="size-9 rounded-xl bg-muted" /><span className="h-3 w-1/2 rounded bg-muted" /></div><div className="mt-5 h-10 rounded-xl bg-muted/70" /><div className="mt-4 h-2 rounded-full bg-muted" /><div className="mt-5 h-8 rounded-xl bg-muted/60" /><div className="mt-5 h-16 rounded-xl bg-muted/60" /><div className="mt-5 h-7 rounded-xl bg-muted/60" /></div></div></div>)}</div>
}

function TaskTable({ tasks, onChanged, motionEnabled }: { tasks: Task[]; onChanged: () => void; motionEnabled: boolean }) {
  return <Card className="premium-card overflow-hidden"><div className="overflow-x-auto"><table className="w-full min-w-[680px] border-collapse text-left"><thead><tr className="border-b border-border text-[9px] font-bold uppercase tracking-[.12em] text-slate-500"><th className="px-4 py-3">Task</th><th className="px-3 py-3">Budget signal</th><th className="px-3 py-3">Budget used</th><th className="px-3 py-3">Deadline</th><th className="px-4 py-3 text-right">Actions</th></tr></thead><tbody>{tasks.map((task) => <TaskTableRow key={task.task_number} task={task} onChanged={onChanged} motionEnabled={motionEnabled} />)}</tbody></table></div></Card>
}

function TaskTableRow({ task, onChanged, motionEnabled }: { task: Task; onChanged: () => void; motionEnabled: boolean }) {
  const meta = statusMeta[task.status]
  async function deleteTask() {
    try {
      await api.delete(`/tasks/${task.task_number}/`)
      toast.success('Task deleted')
      onChanged()
    } catch (issue) {
      toast.error(errorMessage(issue))
    }
  }
  return <tr className="border-b border-border/60 last:border-0 hover:bg-violet-400/[.035]"><td className="max-w-[260px] px-4 py-3"><Link to={`/tasks/${task.task_number}`} className="block truncate text-xs font-semibold hover:text-violet-300">{task.name}</Link><span className="text-[9px] text-slate-500">Task #{task.task_number}</span></td><td className="px-3 py-3"><span className={`inline-flex items-center gap-1.5 text-[10px] font-semibold ${meta.tone}`}><i className={`size-1.5 rounded-full ${meta.dot}`} />{meta.label}</span></td><td className="px-3 py-3 text-[10px] text-slate-500">{money(task.spent_budget)} / {money(task.original_budget)} <span className="text-slate-600">({task.budget_percent}%)</span></td><td className="px-3 py-3 text-[10px] text-slate-500">{prettyDate(task.deadline_date, { month: 'short', day: 'numeric', year: 'numeric' })}</td><td className="px-4 py-3 text-right"><div className="inline-flex items-center gap-1"><Link to={`/tasks/${task.task_number}/edit`} className="rounded-lg px-2 py-1.5 text-[10px] font-semibold text-slate-400 hover:bg-violet-400/10 hover:text-violet-300">Edit</Link><HoldToConfirm taskName={task.name} onConfirm={deleteTask} motionEnabled={motionEnabled} className="min-h-8 rounded-lg px-2 py-1.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-400/10"><Trash2 size={13} /> Delete</HoldToConfirm></div></td></tr>
}
