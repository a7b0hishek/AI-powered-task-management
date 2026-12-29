import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { m, useReducedMotion } from 'motion/react'
import { ArrowLeft, CalendarDays, Clock3, Pencil, Sparkles, Wallet } from 'lucide-react'
import { errorMessage, getHistory, getTask, type HistoryEntry, type Task } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { usePreferences } from '@/components/app-shell'

const style = { green: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700', red: 'bg-rose-50 text-rose-700' }

export function TaskDetailPage() {
  const { taskNumber = '' } = useParams()
  const [task, setTask] = useState<Task | null>(null)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [error, setError] = useState('')
  const { effects } = usePreferences()
  const reducedMotion = useReducedMotion()
  const motionEnabled = effects !== 'off' && !reducedMotion

  useEffect(() => {
    Promise.all([getTask(taskNumber), getHistory(taskNumber)]).then(([nextTask, nextHistory]) => {
      setTask(nextTask)
      setHistory(nextHistory)
    }).catch((issue) => setError(errorMessage(issue)))
  }, [taskNumber])

  if (error) return <Card className="premium-card mx-auto max-w-3xl p-6" role="alert"><p className="text-sm text-rose-700">{error}</p><Button asChild variant="secondary" className="mt-4"><Link to="/tasks">Back to tasks</Link></Button></Card>
  if (!task) return <TaskDetailSkeleton />

  return (
    <m.div className="mx-auto max-w-4xl" initial={motionEnabled ? { opacity: .65, y: 4 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: motionEnabled ? .16 : 0 }}>
      <Link to="/tasks" className="mb-5 inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-primary"><ArrowLeft size={15} /> All tasks</Link>
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-start"><div><div className="mb-3 flex flex-wrap items-center gap-2"><Badge className={`${style[task.status]} capitalize`}>{task.status} status</Badge><span className="text-xs text-slate-400">Task #{task.task_number}</span></div><h1 className="text-3xl font-bold tracking-tight text-slate-950">{task.name}</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">{task.description || 'No task description has been added.'}</p></div><Button asChild><Link to={`/tasks/${task.task_number}/edit`}><Pencil size={15} /> Edit task</Link></Button></div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="premium-card p-5"><div className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-500"><Wallet size={15} className="text-primary" /> Budget health</div><div className="flex items-baseline gap-1"><strong className="text-2xl font-bold">{Number(task.spent_budget).toLocaleString()}</strong><span className="text-sm text-slate-400">/ {Number(task.original_budget).toLocaleString()}</span></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${task.status === 'green' ? 'bg-emerald-500' : task.status === 'amber' ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${task.budget_percent}%` }} /></div><p className="mt-2 text-xs text-slate-500">{task.budget_percent}% of original budget used</p></Card>
        <Card className="premium-card p-5"><div className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-500"><CalendarDays size={15} className="text-primary" /> Schedule</div><div className="grid grid-cols-2 gap-4"><div><p className="text-[11px] text-slate-400">Starting</p><strong className="mt-1 block text-sm">{new Date(`${task.starting_date}T00:00:00`).toLocaleDateString()}</strong></div><div><p className="text-[11px] text-slate-400">Deadline</p><strong className="mt-1 block text-sm">{new Date(`${task.deadline_date}T00:00:00`).toLocaleDateString()}</strong></div></div><p className="mt-4 flex items-center gap-1.5 text-xs text-slate-500"><Clock3 size={13} /> Updated {new Date(task.updated_at).toLocaleString()}</p></Card>
      </div>
      <Card className="premium-card mt-4 p-5 sm:p-6"><div className="mb-4 flex items-center gap-2"><Sparkles size={17} className="text-primary" /><h2 className="font-bold">AI recommendation</h2></div><p className="text-sm leading-6 text-slate-600">{task.recommendation || 'No recommendation generated yet.'}</p>{task.risks.length > 0 && <div className="mt-5"><h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Risks to monitor</h3><ul className="grid gap-2 sm:grid-cols-2">{task.risks.map((risk) => <li key={risk} className="rounded-xl bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900">{risk}</li>)}</ul></div>}{task.recommended_actions.length > 0 && <div className="mt-5"><h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Recommended actions</h3><ol className="grid gap-2 sm:grid-cols-2">{task.recommended_actions.map((action, index) => <li key={`${index}-${action}`} className="flex gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-700"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-white text-[10px] font-bold text-primary">{index + 1}</span>{action}</li>)}</ol></div>}</Card>
      <section className="mt-7"><div className="mb-3 flex items-center gap-2"><Clock3 size={16} className="text-slate-400" /><h2 className="text-lg font-bold">Task history</h2></div>{history.length ? <div className="grid gap-3">{history.map((entry) => <Card key={entry.id} className="premium-card p-4"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold capitalize text-slate-800">{entry.action}</span><time className="text-xs text-slate-400">{new Date(entry.created_at).toLocaleString()}</time></div><pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-slate-500">{JSON.stringify(entry.changes, null, 2)}</pre></Card>)}</div> : <Card className="premium-card p-5 text-sm text-slate-500">No history has been recorded yet.</Card>}</section>
    </m.div>
  )
}

function TaskDetailSkeleton() {
  return <div className="mx-auto max-w-4xl animate-pulse" role="status" aria-label="Loading task details" aria-busy="true">
    <div className="mb-5 h-3 w-24 rounded bg-muted" />
    <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row"><div className="grid gap-3"><div className="h-5 w-28 rounded-full bg-muted" /><div className="h-8 w-64 rounded bg-muted" /><div className="h-4 w-3/4 rounded bg-muted/70" /></div><div className="h-10 w-28 rounded-xl bg-muted" /></div>
    <div className="grid gap-4 md:grid-cols-2"><Card className="premium-card min-h-[150px] p-5"><div className="h-3 w-28 rounded bg-muted" /><div className="mt-5 h-7 w-2/3 rounded bg-muted/70" /><div className="mt-4 h-2 rounded-full bg-muted" /><div className="mt-3 h-3 w-1/2 rounded bg-muted/70" /></Card><Card className="premium-card min-h-[150px] p-5"><div className="h-3 w-24 rounded bg-muted" /><div className="mt-6 grid grid-cols-2 gap-4"><div className="h-10 rounded bg-muted/70" /><div className="h-10 rounded bg-muted/70" /></div></Card></div>
    <Card className="premium-card mt-4 min-h-[130px] p-5"><div className="h-3 w-32 rounded bg-muted" /><div className="mt-5 h-4 w-4/5 rounded bg-muted/70" /><div className="mt-3 h-4 w-2/3 rounded bg-muted/70" /></Card>
    <div className="mt-7 grid gap-3"><div className="h-5 w-28 rounded bg-muted" /><Card className="premium-card min-h-20 p-4"><div className="h-3 w-1/3 rounded bg-muted" /><div className="mt-3 h-3 w-2/3 rounded bg-muted/70" /></Card></div>
  </div>
}
