import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AnimatePresence, m, useReducedMotion } from 'motion/react'
import { ArrowRight, Clock3, Plus, Search, Sparkles } from 'lucide-react'
import { listTasks, type Task } from '@/lib/api'

export function CommandPalette({ open, onOpenChange, effects }: { open: boolean; onOpenChange: (open: boolean) => void; effects: 'off' | 'balanced' | 'high' }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Task[]>([])
  const [loading, setLoading] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLElement>(null)
  const navigate = useNavigate()
  const reducedMotion = useReducedMotion()
  const motionEnabled = effects !== 'off' && !reducedMotion
  const transitionTime = !motionEnabled ? 0 : effects === 'high' ? .18 : .14

  useEffect(() => {
    if (!open) { setQuery(''); setResults([]); setActiveIndex(0); return }
    const frame = requestAnimationFrame(() => input.current?.focus())
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      cancelAnimationFrame(frame)
      document.body.style.overflow = previousOverflow
    }
  }, [open])

  useEffect(() => {
    const search = query.trim()
    if (!open || !search) { setResults([]); setLoading(false); setActiveIndex(0); return }
    let active = true
    setResults([])
    setActiveIndex(0)
    setLoading(true)
    const timer = window.setTimeout(() => {
      setLoading(true)
      void listTasks({ q: search }).then((tasks) => {
        if (!active) return
        setResults(tasks.slice(0, 6))
        setActiveIndex(0)
      }).catch(() => { if (active) setResults([]) }).finally(() => { if (active) setLoading(false) })
    }, 140)
    return () => { active = false; window.clearTimeout(timer) }
  }, [open, query])

  useEffect(() => {
    if (!open) return
    function close(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        onOpenChange(false)
        window.requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-search-trigger]')?.focus())
      }
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [open, onOpenChange])

  function choose(task: Task) {
    onOpenChange(false)
    navigate(`/tasks/${task.task_number}`)
  }

  function navigateSearch(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' && results.length) {
      event.preventDefault()
      setActiveIndex((index) => (index + 1) % results.length)
    } else if (event.key === 'ArrowUp' && results.length) {
      event.preventDefault()
      setActiveIndex((index) => (index - 1 + results.length) % results.length)
    } else if (event.key === 'Enter' && results[activeIndex]) {
      event.preventDefault()
      choose(results[activeIndex])
    }
  }

  function trapFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab') return
    const focusable = panel.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled):not([tabindex="-1"]), input:not(:disabled)')
    if (!focusable?.length) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  }

  return <AnimatePresence>
    {open && <m.div className="command-overlay fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[min(18vh,150px)]" onPointerDown={(event) => { if (event.target === event.currentTarget) { onOpenChange(false); window.requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-search-trigger]')?.focus()) } }} initial={motionEnabled ? { opacity: 0 } : false} animate={{ opacity: 1 }} exit={motionEnabled ? { opacity: 0 } : undefined} transition={{ duration: transitionTime }}>
      <m.section ref={panel} onKeyDown={trapFocus} className="command-panel w-full max-w-[560px] overflow-hidden rounded-2xl border shadow-[0_30px_100px_rgba(0,0,0,.5)]" role="dialog" aria-modal="true" aria-labelledby="command-title" initial={motionEnabled ? { opacity: 0, y: -10, scale: .97 } : false} animate={{ opacity: 1, y: 0, scale: 1 }} exit={motionEnabled ? { opacity: 0, y: -6, scale: .985 } : undefined} transition={{ type: 'spring', stiffness: 440, damping: 32, duration: motionEnabled ? undefined : 0 }}>
        <h2 id="command-title" className="sr-only">Search the workspace</h2>
        <label className="flex items-center gap-3 border-b border-border px-4"><Search size={17} className="shrink-0 text-violet-400" /><span className="sr-only">Search tasks</span><input ref={input} className="h-14 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-500" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={navigateSearch} placeholder="Search task names and details…" aria-controls="workspace-search-results" aria-activedescendant={results.length ? `search-result-${results[activeIndex]?.task_number}` : undefined} autoComplete="off" /><kbd className="rounded-md border border-border px-1.5 py-1 text-[10px] text-slate-500">ESC</kbd></label>
        <div className="min-h-[52px] p-2">
          {!query && <><p className="command-kicker px-2 pb-2 pt-1">Quick actions</p><Link className="command-row" to="/tasks/new" onClick={() => onOpenChange(false)}><span className="command-icon"><Plus size={15} /></span><span className="flex-1">Create a task</span><ArrowRight size={14} className="text-slate-500" /></Link><Link className="command-row" to="/tasks" onClick={() => onOpenChange(false)}><span className="command-icon"><Sparkles size={15} /></span><span className="flex-1">Browse workspace tasks</span><ArrowRight size={14} className="text-slate-500" /></Link></>}
          {query && <><p className="command-kicker px-2 pb-2 pt-1" aria-live="polite">{loading ? 'Searching live tasks…' : 'Task results'}</p><div id="workspace-search-results" role="listbox" aria-label="Matching tasks">{loading && !results.length ? [0, 1, 2].map((item) => <div key={item} className="command-row animate-pulse"><span className="command-icon" /><span className="h-3 w-2/3 rounded bg-muted" /></div>) : results.map((task, index) => <m.button key={task.task_number} id={`search-result-${task.task_number}`} type="button" role="option" aria-selected={index === activeIndex} tabIndex={-1} className={`command-row w-full text-left ${index === activeIndex ? 'command-row-active' : ''}`} onMouseEnter={() => setActiveIndex(index)} onClick={() => choose(task)} whileTap={motionEnabled ? { scale: .99 } : undefined}><span className="command-icon"><Clock3 size={15} /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{task.name}</span><span className="text-[10px] text-slate-500">#{task.task_number} · {task.status} · due {task.deadline_date}</span></span><ArrowRight size={14} className="text-slate-500" /></m.button>)}{!loading && !results.length && <p className="px-3 py-6 text-center text-sm text-slate-500">No matching tasks found.</p>}</div></>}
        </div>
        <div className="command-footer flex items-center justify-between border-t border-border px-4 py-2.5 text-[10px] text-slate-500"><span>↑ ↓ to navigate · Enter to open</span><span>Searches live task data</span></div>
      </m.section>
    </m.div>}
  </AnimatePresence>
}
