import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, m, useReducedMotion } from 'motion/react'
import { ArrowLeft, CalendarDays, CircleDollarSign, Plus, Save, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { api, errorMessage, getTask, type TaskInput } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { usePreferences } from '@/components/app-shell'

function localDate(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const defaultValues = (): TaskInput => {
  const start = new Date()
  const deadline = new Date(start)
  deadline.setDate(deadline.getDate() + 7)
  return { name: '', description: '', original_budget: '', spent_budget: '0', starting_date: localDate(start), deadline_date: localDate(deadline), recommendation: '' }
}

export function TaskFormPage() {
  const { taskNumber } = useParams()
  const editing = Boolean(taskNumber)
  const navigate = useNavigate()
  const [values, setValues] = useState<TaskInput>(defaultValues)
  const [loading, setLoading] = useState(editing)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const saveLock = useRef(false)
  const reducedMotion = useReducedMotion()
  const { effects } = usePreferences()
  const motionEnabled = effects !== 'off' && !reducedMotion

  useEffect(() => {
    if (!taskNumber) return
    getTask(taskNumber).then((task) => setValues({
      name: task.name,
      description: task.description,
      original_budget: task.original_budget,
      spent_budget: task.spent_budget,
      starting_date: task.starting_date,
      deadline_date: task.deadline_date,
      recommendation: task.recommendation,
    })).catch((issue) => setError(errorMessage(issue))).finally(() => setLoading(false))
  }, [taskNumber])

  function change<K extends keyof TaskInput>(field: K, value: TaskInput[K]) {
    setValues((current) => ({ ...current, [field]: value }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saveLock.current) return
    saveLock.current = true
    setSaving(true)
    setError('')
    try {
      if (editing) {
        await api.patch(`/tasks/${taskNumber}/`, values)
        toast.success('Task updated')
      } else {
        await api.post('/tasks/', values)
        toast.success('Task created')
      }
      navigate('/tasks', { replace: true })
    } catch (issue) {
      setError(errorMessage(issue))
    } finally {
      saveLock.current = false
      setSaving(false)
    }
  }

  if (loading) return <div className="mx-auto max-w-3xl animate-pulse" role="status" aria-label="Loading task form" aria-busy="true">
    <div className="mb-5 h-3 w-28 rounded bg-muted" />
    <div className="mb-6 grid gap-2"><div className="h-2.5 w-28 rounded bg-muted" /><div className="h-8 w-52 rounded bg-muted" /><div className="h-4 w-3/4 rounded bg-muted/70" /></div>
    <Card className="premium-card min-h-[470px] p-5 sm:p-7"><div className="grid gap-5">
      <SkeletonField width="w-1/3" height="h-10" />
      <SkeletonField width="w-1/4" height="h-[74px]" />
      <div className="grid gap-4 sm:grid-cols-2"><SkeletonField width="w-1/3" height="h-10" /><SkeletonField width="w-1/3" height="h-10" /></div>
      <div className="grid gap-4 sm:grid-cols-2"><SkeletonField width="w-1/3" height="h-10" /><SkeletonField width="w-1/3" height="h-10" /></div>
      <SkeletonField width="w-1/4" height="h-[92px]" />
    </div><div className="mt-6 flex justify-end border-t border-border pt-5"><div className="h-10 w-36 rounded-xl bg-muted" /></div></Card>
  </div>

  return (
    <m.div className="mx-auto max-w-3xl" initial={motionEnabled ? { opacity: .65, y: 4 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: motionEnabled ? .16 : 0 }}>
      <Link to="/tasks" className="mb-5 inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-primary"><ArrowLeft size={15} /> Back to workspace</Link>
      <div className="mb-6"><p className="mb-2 text-xs font-bold uppercase tracking-[.14em] text-primary">Task management</p><h1 className="text-3xl font-bold tracking-tight text-slate-950">{editing ? 'Update task' : 'Create a task'}</h1><p className="mt-2 text-sm leading-6 text-slate-500">Track the work, its budget and the delivery window. RAG status updates automatically from budget usage.</p></div>
      <form onSubmit={submit} aria-busy={saving}>
        <Card className="premium-card p-5 sm:p-7">
          {error && <div role="alert" className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
          <div className="grid gap-5">
            <Field label="Task name" htmlFor="task-name"><Input id="task-name" value={values.name} onChange={(event) => change('name', event.target.value)} maxLength={200} required placeholder="e.g. Launch marketing campaign" /></Field>
            <Field label="Description" htmlFor="task-description" hint="What needs to be completed?"><Textarea id="task-description" value={values.description} onChange={(event) => change('description', event.target.value)} rows={3} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Original budget" htmlFor="original-budget"><div className="relative"><CircleDollarSign size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><Input id="original-budget" className="pl-9" type="number" min="0.01" step="0.01" value={values.original_budget} onChange={(event) => change('original_budget', event.target.value)} required placeholder="0.00" /></div></Field>
              <Field label="Spent budget" htmlFor="spent-budget"><div className="relative"><CircleDollarSign size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><Input id="spent-budget" className="pl-9" type="number" min="0" step="0.01" value={values.spent_budget} onChange={(event) => change('spent_budget', event.target.value)} required /></div></Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Starting date" htmlFor="starting-date"><div className="relative"><CalendarDays size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><Input id="starting-date" className="pl-9" type="date" value={values.starting_date} onChange={(event) => change('starting_date', event.target.value)} required /></div></Field>
              <Field label="Deadline" htmlFor="deadline-date"><div className="relative"><CalendarDays size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><Input id="deadline-date" className="pl-9" type="date" value={values.deadline_date} onChange={(event) => change('deadline_date', event.target.value)} required /></div></Field>
            </div>
            <Field label="Recommendation" htmlFor="recommendation" hint="Optional. You can request an AI recommendation after saving."><Textarea id="recommendation" value={values.recommendation} onChange={(event) => change('recommendation', event.target.value)} rows={4} /></Field>
          </div>
          <div className="mt-6 flex flex-col-reverse gap-2 border-t border-slate-100 pt-5 sm:flex-row sm:justify-end">
            <Button asChild type="button" variant="secondary"><Link to="/tasks">Cancel</Link></Button>
            <Button type="submit" className="min-w-[148px]" disabled={saving} aria-busy={saving}>
              <AnimatePresence mode="wait" initial={false}><m.span key={saving ? 'saving' : 'ready'} className="inline-flex items-center justify-center gap-2" initial={motionEnabled ? { opacity: 0, y: 3 } : false} animate={{ opacity: 1, y: 0 }} exit={motionEnabled ? { opacity: 0, y: -3 } : undefined} transition={{ duration: motionEnabled ? .12 : 0 }}>{saving ? <><span className="size-4 animate-spin rounded-full border-2 border-white/50 border-t-white" />Saving task…</> : <>{editing ? <Save size={16} /> : <Plus size={16} />} {editing ? 'Save changes' : 'Create task'}</>}</m.span></AnimatePresence>
            </Button>
          </div>
        </Card>
        <p className="mt-3 flex items-center gap-2 text-xs text-slate-400"><Sparkles size={13} className="text-primary" /> Green under 80%, amber at 80% and above, red when over budget.</p>
      </form>
    </m.div>
  )
}

function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: string; children: ReactNode }) {
  return <div className="grid gap-2"><label htmlFor={htmlFor} className="text-xs font-semibold text-slate-700">{label}</label>{children}{hint && <p className="text-[11px] text-slate-400">{hint}</p>}</div>
}

function SkeletonField({ width, height }: { width: string; height: string }) {
  return <div className="grid content-start gap-2"><span className={`h-2.5 ${width} rounded bg-muted`} /><span className={`${height} w-full rounded-xl bg-muted/70`} /></div>
}
