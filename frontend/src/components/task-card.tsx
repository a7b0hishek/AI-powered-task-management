import { useRef, useState, type PointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { m, useMotionValue, useReducedMotion, useSpring } from 'motion/react'
import { toast } from 'sonner'
import { AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, Clock3, Pencil, Sparkles, Trash2, Wallet } from 'lucide-react'
import { api, errorMessage, generateRecommendation, type Task } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { HoldToConfirm } from '@/components/interaction-controls'
import { usePreferences } from '@/components/app-shell'
import { resetSpotlight, updateSpotlight } from '@/lib/spotlight'

const statusStyle = {
  green: { badge: 'bg-emerald-400/10 text-emerald-300 border-emerald-400/10', dot: 'bg-emerald-400', bar: 'bg-emerald-400', label: 'On track' },
  amber: { badge: 'bg-amber-400/10 text-amber-300 border-amber-400/10', dot: 'bg-amber-400', bar: 'bg-amber-400', label: 'At risk' },
  red: { badge: 'bg-rose-400/10 text-rose-300 border-rose-400/10', dot: 'bg-rose-400', bar: 'bg-rose-400', label: 'Over budget' },
}

function formatMoney(value: string) {
  const amount = Number(value)
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Number.isFinite(amount) ? amount : 0)
}

export function TaskCard({ task, onChanged }: { task: Task; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const reducedMotion = useReducedMotion()
  const { effects } = usePreferences()
  const staticMotion = reducedMotion || effects === 'off'
  const targetRotateX = useMotionValue(0)
  const targetRotateY = useMotionValue(0)
  const rotateX = useSpring(targetRotateX, { stiffness: 180, damping: 24, mass: .45 })
  const rotateY = useSpring(targetRotateY, { stiffness: 180, damping: 24, mass: .45 })
  const lastPointer = useRef<{ x: number; y: number; at: number } | null>(null)
  const style = statusStyle[task.status]
  const overdue = new Date(`${task.deadline_date}T23:59:59`) < new Date()

  async function removeTask() {
    if (busy) return
    setBusy(true)
    try {
      await api.delete(`/tasks/${task.task_number}/`)
      toast.success('Task deleted')
      onChanged()
    } catch (issue) {
      setError(errorMessage(issue))
      toast.error(errorMessage(issue))
    } finally {
      setBusy(false)
    }
  }

  function tiltCard(event: PointerEvent<HTMLDivElement>) {
    if (staticMotion || event.pointerType === 'touch' || window.matchMedia('(hover: none)').matches) {
      targetRotateX.set(0)
      targetRotateY.set(0)
      return
    }
    const bounds = event.currentTarget.getBoundingClientRect()
    const now = performance.now()
    const previous = lastPointer.current
    const elapsed = previous ? Math.max(1, now - previous.at) : 16
    const velocityX = previous ? (event.clientX - previous.x) / elapsed : 0
    const velocityY = previous ? (event.clientY - previous.y) / elapsed : 0
    const px = (event.clientX - bounds.left) / bounds.width
    const py = (event.clientY - bounds.top) / bounds.height
    const tiltLimit = effects === 'high' ? 4.5 : 3.5
    const tiltStrength = effects === 'high' ? 6 : 5
    const boundedVelocityX = Math.max(-1.4, Math.min(1.4, velocityX * 9))
    const boundedVelocityY = Math.max(-1.4, Math.min(1.4, velocityY * 9))
    targetRotateX.set(Math.max(-tiltLimit, Math.min(tiltLimit, (0.5 - py) * tiltStrength - boundedVelocityY)))
    targetRotateY.set(Math.max(-tiltLimit, Math.min(tiltLimit, (px - 0.5) * tiltStrength + boundedVelocityX)))
    lastPointer.current = { x: event.clientX, y: event.clientY, at: now }
  }

  function resetTilt() {
    targetRotateX.set(0)
    targetRotateY.set(0)
    lastPointer.current = null
  }

  async function askForRecommendation() {
    setBusy(true)
    setError('')
    try {
      await generateRecommendation(task.task_number)
      toast.success('AI recommendation updated')
      onChanged()
    } catch (issue) {
      setError(errorMessage(issue))
      toast.error(errorMessage(issue))
    } finally {
      setBusy(false)
    }
  }

  return (
    <m.div className="h-full" style={{ perspective: 1000, rotateX, rotateY, transformStyle: 'preserve-3d' }} onPointerMove={tiltCard} onPointerLeave={resetTilt}>
    <Card className="premium-card spotlight-card flex h-full min-w-0 flex-col p-4 transition-shadow hover:shadow-md sm:p-5" onPointerMove={updateSpotlight} onPointerLeave={resetSpotlight}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600"><ClipboardIcon status={task.status} /></span>
          <div className="min-w-0"><Link to={`/tasks/${task.task_number}`} className="line-clamp-1 text-[15px] font-bold tracking-tight text-slate-900 hover:text-primary">{task.name}</Link><p className="mt-0.5 text-xs text-slate-400">Task #{task.task_number}</p></div>
        </div>
        <Badge className={`${style.badge} shrink-0`}><span className={`size-1.5 rounded-full ${style.dot}`} />{style.label}</Badge>
      </div>
      {task.description && <p className="mt-4 line-clamp-2 min-h-10 text-sm leading-5 text-slate-500">{task.description}</p>}
      <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3">
        <div className="min-w-0"><span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400"><Wallet size={13} /> Budget used</span><strong className="mt-1 block truncate text-sm font-semibold text-slate-800">{formatMoney(task.spent_budget)} <span className="font-normal text-slate-400">/ {formatMoney(task.original_budget)}</span></strong></div>
        <div><span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400"><CalendarDays size={13} /> Deadline</span><strong className={`mt-1 block text-sm font-semibold ${overdue ? 'text-rose-600' : 'text-slate-800'}`}>{new Date(`${task.deadline_date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</strong></div>
      </div>
        <div className="mt-3" role="progressbar" aria-label={`${task.name} budget used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={task.budget_percent}>
        <div className="mb-1.5 flex justify-between text-[11px] font-medium text-slate-500"><span>Budget utilization</span><span>{task.budget_percent}%</span></div>
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${style.bar}`} style={{ width: `${task.budget_percent}%` }} /></div>
      </div>
      <div className="mt-4 rounded-xl border border-slate-100 bg-white px-3.5 py-3">
        <div className="mb-1.5 flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500"><Sparkles size={13} className="text-primary" /> AI insight</span>{task.status !== 'green' && <AlertTriangle size={14} className="text-amber-500" aria-label="Needs attention" />}</div>
        <p className="line-clamp-2 text-xs leading-5 text-slate-600">{task.recommendation || 'Generate an AI recommendation for this task.'}</p>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-rose-600">{error}</p>}
      <div className="mt-auto flex items-center justify-between gap-2 pt-4">
        <Link to={`/tasks/${task.task_number}`} className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:text-indigo-800">View details <ArrowRight size={14} /></Link>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="size-8" aria-label={`Generate recommendation for ${task.name}`} title="Generate AI recommendation" aria-busy={busy} disabled={busy} onClick={askForRecommendation}>{busy ? <span className="size-3.5 animate-spin rounded-full border-2 border-primary/35 border-t-primary" /> : <Sparkles size={15} />}</Button>
          <Button asChild variant="ghost" size="icon" className="size-8" aria-label={`Edit ${task.name}`}><Link to={`/tasks/${task.task_number}/edit`}><Pencil size={15} /></Link></Button>
          <HoldToConfirm taskName={task.name} onConfirm={removeTask} disabled={busy} motionEnabled={!staticMotion} className="size-8 rounded-xl p-1.5 text-rose-500 hover:bg-rose-50 hover:text-rose-700"><Trash2 size={15} /></HoldToConfirm>
        </div>
      </div>
      {busy && <span className="sr-only" role="status">Saving task change</span>}
    </Card>
    </m.div>
  )
}

function ClipboardIcon({ status }: { status: Task['status'] }) {
  return status === 'green' ? <CheckCircle2 size={18} /> : status === 'amber' ? <Clock3 size={18} /> : <AlertTriangle size={18} />
}
