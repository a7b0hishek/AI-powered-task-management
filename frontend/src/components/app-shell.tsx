import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { AnimatePresence, m, useReducedMotion } from 'motion/react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Activity, Bell, ChevronLeft, ChevronRight, Command, LayoutDashboard, LayoutGrid, ListTodo, LogOut, Moon, Plus, Search, Settings2, Sparkles, Sun, UserRound } from 'lucide-react'
import { getSummary, type Summary } from '@/lib/api'
import { CommandPalette } from '@/components/command-palette'
import { MagneticContent } from '@/components/interaction-controls'
import { cn } from '@/lib/utils'
import { useAuth } from '@/lib/auth'

export type VisualEffects = 'off' | 'balanced' | 'high'
export type Theme = 'dark' | 'light'
const PreferencesContext = createContext<{ effects: VisualEffects; theme: Theme }>({ effects: 'balanced', theme: 'dark' })
export function usePreferences() { return useContext(PreferencesContext) }

const navigation = [
  { to: '/overview', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/tasks', label: 'Tasks', icon: ListTodo, end: false },
  { to: '/board', label: 'Board', icon: LayoutGrid, end: true },
  { to: '/activity', label: 'Activity', icon: Activity, end: true },
]

function stored<T extends string>(key: string, fallback: T): T {
  try { return (localStorage.getItem(key) as T | null) ?? fallback } catch { return fallback }
}

function NavigationLink({ to, label, Icon, end, collapsed, count, indicatorId, animate }: {
  to: string
  label: string
  Icon: typeof LayoutDashboard
  end: boolean
  collapsed: boolean
  count?: number
  indicatorId: string
  animate: boolean
}) {
  return <NavLink to={to} end={end} title={collapsed ? label : undefined} className={({ isActive }) => cn('side-link', isActive && 'side-link-active', collapsed && 'justify-center px-0')}>
    {({ isActive }) => <>
      {isActive && <m.span aria-hidden="true" className="nav-active-indicator" layoutId={indicatorId} transition={{ type: 'spring', stiffness: animate ? 460 : 10000, damping: 34, duration: animate ? undefined : 0 }} />}
      <Icon size={17} strokeWidth={1.8} />
      {!collapsed && <span>{label}</span>}
      {!collapsed && label === 'Tasks' && count ? <span className="side-count">{count}</span> : null}
    </>}
  </NavLink>
}

function MobileNavigationLink({ to, label, Icon, end, animate }: {
  to: string
  label: string
  Icon: typeof LayoutDashboard
  end: boolean
  animate: boolean
}) {
  return <NavLink to={to} end={end} className={({ isActive }) => cn('mobile-link', isActive && 'mobile-link-active')}>
    {({ isActive }) => <>{isActive && <m.span aria-hidden="true" className="nav-active-indicator" layoutId="taskflow-mobile-active-tab" transition={{ type: 'spring', stiffness: animate ? 460 : 10000, damping: 34, duration: animate ? undefined : 0 }} />}<Icon size={19} />{label}</>}
  </NavLink>
}

export function AppShell() {
  const [theme, setTheme] = useState<Theme>(() => stored('taskflow-theme', 'dark'))
  const [effects, setEffects] = useState<VisualEffects>(() => stored('taskflow-effects', 'balanced'))
  const [collapsed, setCollapsed] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [notificationsAbove, setNotificationsAbove] = useState(false)
  const [summary, setSummary] = useState<Summary | null>(null)
  const notificationTrigger = useRef<HTMLButtonElement>(null)
  const notificationPanel = useRef<HTMLDivElement>(null)
  const location = useLocation()
  const reducedMotion = useReducedMotion()
  const motionEnabled = effects !== 'off' && !reducedMotion
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [accountOpen, setAccountOpen] = useState(false)

  useEffect(() => {
    try { localStorage.setItem('taskflow-theme', theme) } catch { /* preferences are optional */ }
  }, [theme])
  useEffect(() => {
    try { localStorage.setItem('taskflow-effects', effects) } catch { /* preferences are optional */ }
  }, [effects])
  useEffect(() => {
    let current = true
    const refreshSummary = () => { void getSummary().then((value) => { if (current) setSummary(value) }).catch(() => { if (current) setSummary(null) }) }
    refreshSummary()
    window.addEventListener('taskflow:task-change', refreshSummary)
    return () => { current = false; window.removeEventListener('taskflow:task-change', refreshSummary) }
  }, [location.pathname])
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!notificationsOpen) return
    const focusFrame = requestAnimationFrame(() => notificationPanel.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus())
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node
      if (!notificationPanel.current?.contains(target) && !notificationTrigger.current?.contains(target)) setNotificationsOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setNotificationsOpen(false)
        notificationTrigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      cancelAnimationFrame(focusFrame)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [notificationsOpen])

  function toggleNotifications() {
    if (notificationsOpen) { setNotificationsOpen(false); return }
    const bounds = notificationTrigger.current?.getBoundingClientRect()
    if (bounds) setNotificationsAbove(window.innerHeight - bounds.bottom < 230 && bounds.top > window.innerHeight - bounds.bottom)
    setNotificationsOpen(true)
  }

  function navigateMenuByKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const items = notificationPanel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]')
    if (!items?.length) return
    event.preventDefault()
    const active = Array.from(items).indexOf(document.activeElement as HTMLElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (active + 1 + items.length) % items.length : (active - 1 + items.length) % items.length
    items[next]?.focus()
  }

  return (
    <PreferencesContext.Provider value={{ effects, theme }}>
      <div className={`app-theme theme-${theme} graphics-${effects}`}>
        <div className="mesh-backdrop" aria-hidden="true" />
        {effects !== 'off' && <div className="ambient-particles" aria-hidden="true">{Array.from({ length: 12 }, (_, index) => <i key={index} className="ambient-particle" />)}</div>}
        <aside className={cn('sidebar fixed inset-y-0 left-0 z-30 hidden flex-col border-r px-4 py-5 transition-[width] duration-200 lg:flex', collapsed ? 'w-[78px]' : 'w-[252px]')}>
          <div className={cn('mb-9 flex items-center', collapsed ? 'justify-center' : 'justify-between px-1')}>
            <Link to="/overview" className="flex min-w-0 items-center gap-3" aria-label="Taskflow overview">
              <span className="logo-orbit grid size-10 shrink-0 place-items-center rounded-[15px] text-white"><Sparkles size={19} /></span>
              {!collapsed && <span className="min-w-0"><span className="block text-[15px] font-bold tracking-tight">Taskflow</span><span className="block text-[10px] font-medium tracking-[.13em] text-slate-400">AI WORKSPACE</span></span>}
            </Link>
            {!collapsed && <button className="icon-button" onClick={() => setCollapsed(true)} aria-label="Collapse sidebar"><ChevronLeft size={16} /></button>}
          </div>
          {collapsed && <button className="icon-button mx-auto mb-6" onClick={() => setCollapsed(false)} aria-label="Expand sidebar"><ChevronRight size={16} /></button>}
          {!collapsed && <div className="section-kicker px-3">Workspace</div>}
          <nav className="grid gap-1" aria-label="Primary navigation">
            {navigation.map(({ to, label, icon: Icon, end }) => <NavigationLink key={label} to={to} label={label} Icon={Icon} end={end} collapsed={collapsed} count={summary?.total} indicatorId="taskflow-desktop-active-tab" animate={motionEnabled} />)}
          </nav>
          {!collapsed && <div className="ai-sidebar-card mt-7 rounded-2xl p-4">
            <div className="mb-3 flex size-8 items-center justify-center rounded-xl bg-violet-400/10 text-violet-300"><Sparkles size={16} /></div>
            <p className="text-sm font-semibold">AI workbench</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">Turn task signals into a clear next move.</p>
            <a href="#assistant" className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-violet-300 hover:text-white"><MagneticContent enabled={motionEnabled} effects={effects === 'high' ? 'high' : 'balanced'}>Open assistant <ChevronRight size={14} /></MagneticContent></a>
          </div>}
          <div className="mt-auto border-t border-white/10 pt-4">
            {!collapsed && <div className="mb-3 flex items-center gap-2 px-2 text-[10px] font-bold uppercase tracking-[.14em] text-slate-500"><Settings2 size={13} /> Preferences</div>}
            <div className={cn('flex items-center gap-2', collapsed ? 'flex-col' : 'px-1')}>
              <m.button className="icon-button" onClick={() => setTheme((value) => value === 'dark' ? 'light' : 'dark')} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title={theme === 'dark' ? 'Light theme' : 'Dark theme'} whileTap={motionEnabled ? { scaleX: 0.82, scaleY: 1.14 } : undefined} transition={{ type: 'spring', stiffness: 500, damping: 18 }}><AnimatePresence mode="wait" initial={false}><m.span key={theme} initial={motionEnabled ? { opacity: 0, rotate: -25, scale: .78 } : false} animate={{ opacity: 1, rotate: 0, scale: 1 }} exit={motionEnabled ? { opacity: 0, rotate: 25, scale: .78 } : undefined} transition={{ duration: motionEnabled ? .14 : 0 }} className="grid place-items-center">{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}</m.span></AnimatePresence></m.button>
              {!collapsed && <m.label className="min-w-0 flex-1" whileTap={motionEnabled ? { scale: .98 } : undefined} transition={{ type: 'spring', stiffness: 500, damping: 20 }}><span className="sr-only">Visual effects level</span><select className="effects-select w-full" value={effects} onChange={(event) => setEffects(event.target.value as VisualEffects)}><option value="off">Effects off</option><option value="balanced">Balanced visuals</option><option value="high">High visuals</option></select></m.label>}
              {collapsed && <m.button className="icon-button" onClick={() => setEffects((value) => value === 'off' ? 'balanced' : value === 'balanced' ? 'high' : 'off')} aria-label={`Visual effects: ${effects}`} title={`Visual effects: ${effects}`} whileTap={motionEnabled ? { scaleX: 0.82, scaleY: 1.14 } : undefined} transition={{ type: 'spring', stiffness: 500, damping: 18 }}><Settings2 size={16} /></m.button>}
            </div>
            {!collapsed && <p className="mt-4 px-2 text-[10px] text-slate-500">Private workspace · local session</p>}
          </div>
        </aside>

        <div className={cn('min-h-screen transition-[padding] duration-200', collapsed ? 'lg:pl-[78px]' : 'lg:pl-[252px]')}>
          <header className="top-nav sticky top-0 z-20 flex h-[70px] items-center gap-3 border-b px-4 sm:px-7 lg:px-9">
            <Link to="/overview" className="flex items-center gap-2.5 lg:hidden"><span className="logo-orbit grid size-9 place-items-center rounded-xl text-white"><Sparkles size={17} /></span><span className="text-sm font-bold">Taskflow</span></Link>
            <button data-search-trigger onClick={() => setPaletteOpen(true)} aria-haspopup="dialog" aria-expanded={paletteOpen} className="command-trigger ml-auto flex h-10 min-w-0 max-w-[420px] flex-1 items-center gap-2.5 rounded-xl px-3 text-left text-xs sm:ml-0"><Search size={15} /><span className="flex-1 truncate">Search tasks, actions, and pages</span><kbd className="hidden items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] font-semibold sm:inline-flex"><Command size={10} /> K</kbd></button>
            <div className="relative">
              <button ref={notificationTrigger} className="icon-button relative" onClick={toggleNotifications} aria-label="Workspace attention" aria-haspopup="menu" aria-expanded={notificationsOpen}><Bell size={17} />{summary && (summary.attention + summary.overdue) > 0 && <span className="notification-dot" />}</button>
              <AnimatePresence>
                {notificationsOpen && <m.div ref={notificationPanel} role="menu" aria-label="Workspace attention" onKeyDown={navigateMenuByKey} className={cn('notification-popover absolute right-0 z-30 w-[min(320px,calc(100vw-32px))] rounded-2xl border p-4 shadow-2xl', notificationsAbove ? 'bottom-12' : 'top-12')} style={{ transformOrigin: notificationsAbove ? 'bottom right' : 'top right' }} initial={motionEnabled ? { opacity: 0, scale: .96, y: notificationsAbove ? 7 : -7 } : false} animate={{ opacity: 1, scale: 1, y: 0 }} exit={motionEnabled ? { opacity: 0, scale: .97, y: notificationsAbove ? 4 : -4 } : undefined} transition={{ type: 'spring', stiffness: 460, damping: 34, duration: motionEnabled ? undefined : 0 }}>
                  <div className="flex items-center justify-between"><strong className="text-sm">Workspace attention</strong><button role="menuitem" className="icon-button !size-7" aria-label="Close notifications" onClick={() => setNotificationsOpen(false)}>×</button></div>
                  {summary ? <div className="mt-3 grid gap-2"><Link role="menuitem" className="notice-row" to="/tasks?status=amber" onClick={() => setNotificationsOpen(false)}><span className="notice-dot bg-amber-400" /><span className="flex-1">Amber or red budget signals</span><b>{summary.attention}</b></Link><Link role="menuitem" className="notice-row" to="/tasks?deadline=overdue" onClick={() => setNotificationsOpen(false)}><span className="notice-dot bg-rose-400" /><span className="flex-1">Past deadline</span><b>{summary.overdue}</b></Link></div> : <p className="mt-3 text-xs text-slate-400">Could not load workspace signals.</p>}
                  <p className="mt-3 border-t border-border pt-3 text-[10px] text-slate-500">Live task signals · no separate notification service</p>
                </m.div>}
              </AnimatePresence>
            </div>
            <Link to="/tasks/new" className="primary-cta inline-flex h-10 items-center justify-center gap-2 rounded-xl px-3 sm:px-3.5 text-xs font-semibold" aria-label="Create new task"><MagneticContent enabled={motionEnabled} effects={effects === 'high' ? 'high' : 'balanced'}><Plus size={15} /><span className="hidden sm:inline">New task</span></MagneticContent></Link>
            <div className="relative"><button className="account-trigger" aria-label="Account menu" aria-expanded={accountOpen} onClick={() => setAccountOpen(v => !v)}><span className="account-avatar">{(user?.display_name || '?').slice(0,1).toUpperCase()}</span><span className="hidden max-w-28 truncate text-xs font-semibold sm:block">{user?.display_name}</span></button>{accountOpen && <div className="account-menu"><Link to="/profile" onClick={() => setAccountOpen(false)}><UserRound size={15}/>Profile settings</Link><button onClick={async () => { await logout(); navigate('/login', { replace: true }) }}><LogOut size={15}/>Sign out</button></div>}</div>
          </header>
          <main className="main-canvas mx-auto w-full max-w-[1560px] px-4 pb-24 pt-7 sm:px-7 lg:px-10 lg:pb-12 lg:pt-9">
            <AnimatePresence mode="wait" initial={false}>
              <m.div key={['/', '/overview', '/tasks', '/board', '/activity'].includes(location.pathname) ? 'workspace' : location.pathname} initial={effects === 'off' ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={effects === 'off' ? undefined : { opacity: 0, y: -5 }} transition={{ duration: effects === 'off' ? 0 : 0.18 }}><Outlet /></m.div>
            </AnimatePresence>
          </main>
        </div>

        <nav className="mobile-nav fixed inset-x-0 bottom-0 z-30 flex justify-around border-t px-4 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 lg:hidden" aria-label="Mobile navigation">
          <MobileNavigationLink to="/overview" label="Overview" Icon={LayoutDashboard} end animate={motionEnabled} />
          <MobileNavigationLink to="/tasks" label="Tasks" Icon={ListTodo} end={false} animate={motionEnabled} />
          <MobileNavigationLink to="/board" label="Board" Icon={LayoutGrid} end animate={motionEnabled} />
          <MobileNavigationLink to="/activity" label="Activity" Icon={Activity} end animate={motionEnabled} />
        </nav>
        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} effects={effects} />
      </div>
    </PreferencesContext.Provider>
  )
}
