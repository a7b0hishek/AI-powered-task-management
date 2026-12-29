import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CircleDollarSign, Wallet } from 'lucide-react'
import type { Summary, Task } from '@/lib/api'
import type { VisualEffects } from '@/components/app-shell'
import { Card } from '@/components/ui/card'
import { resetSpotlight, updateSpotlight } from '@/lib/spotlight'

function money(value: string | number) {
  const amount = Number(value)
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Number.isFinite(amount) ? amount : 0)
}

export function AnalyticsCharts({ tasks, summary, effects }: { tasks: Task[]; summary: Summary; effects: VisualEffects }) {
  const chartData = useMemo(() => [...tasks].sort((a, b) => Number(b.original_budget) - Number(a.original_budget)).slice(0, 7).map((task) => ({
    name: task.name.length > 17 ? `${task.name.slice(0, 16)}…` : task.name,
    planned: Number(task.original_budget),
    spent: Number(task.spent_budget),
  })), [tasks])
  const statusData = [
    { name: 'On track', value: summary.green, color: '#34d399' },
    { name: 'At risk', value: summary.amber, color: '#fbbf24' },
    { name: 'Over budget', value: summary.red, color: '#fb7185' },
  ].filter((part) => part.value > 0)

  return <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_230px]">
    <Card className="premium-card spotlight-card min-h-[280px] p-4 sm:p-5" onPointerMove={updateSpotlight} onPointerLeave={resetSpotlight}>
      <div className="relative flex items-start justify-between gap-3"><div><p className="section-kicker mb-1">Spend trajectory</p><h2 className="text-base font-semibold tracking-tight">Budget allocation</h2></div><span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 py-1 text-[9px] font-bold tracking-wide text-slate-400"><Wallet size={11} /> LIVE TOTALS</span></div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] text-slate-500">Total spend / allocated</p><p className="mt-1 text-xl font-semibold tracking-tight">{money(summary.spent)} <span className="text-sm font-normal text-slate-500">/ {money(summary.budget)}</span></p></div><div className="flex gap-3 text-[9px] text-slate-500"><span className="inline-flex items-center gap-1.5"><i className="size-1.5 rounded-full bg-violet-400" /> Planned</span><span className="inline-flex items-center gap-1.5"><i className="size-1.5 rounded-full bg-cyan-400" /> Spent</span></div></div>
      <div className="mt-3 h-[155px] w-full" role="img" aria-label="Budget allocated and spent for up to seven tasks"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData} margin={{ top: 7, right: 4, left: -20, bottom: 0 }} barGap={3}><CartesianGrid vertical={false} stroke="rgba(142,155,180,.12)" /><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#8290a7', fontSize: 9 }} interval="preserveStartEnd" minTickGap={14} /><YAxis axisLine={false} tickLine={false} tick={{ fill: '#77859d', fontSize: 9 }} tickFormatter={(value: number) => value >= 1000 ? `${Math.round(value / 1000)}k` : String(value)} /><Tooltip cursor={{ fill: 'rgba(129,109,255,.08)' }} content={<BudgetTooltip />} /><Bar dataKey="planned" name="Planned" fill="#8573ff" fillOpacity={.43} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={effects !== 'off'} animationDuration={effects === 'high' ? 720 : 440} /><Bar dataKey="spent" name="Spent" fill="#42d5e8" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={effects !== 'off'} animationDuration={effects === 'high' ? 720 : 440} /></BarChart></ResponsiveContainer></div>
    </Card>
    <Card className="premium-card flex min-h-[280px] flex-col p-4 sm:p-5"><div><p className="section-kicker mb-1">Portfolio health</p><h2 className="text-base font-semibold tracking-tight">Task signals</h2></div><div className="relative mx-auto mt-3 h-[145px] w-full max-w-[185px]"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={statusData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={64} paddingAngle={4} stroke="transparent" cornerRadius={5} isAnimationActive={effects !== 'off'} animationDuration={effects === 'high' ? 720 : 440}>{statusData.map((part) => <Cell key={part.name} fill={part.color} />)}</Pie><Tooltip content={<StatusTooltip />} /></PieChart></ResponsiveContainer><div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><strong className="text-[22px] font-semibold">{summary.total}</strong><span className="text-[9px] text-slate-500">TASKS</span></div></div><div className="mt-auto grid grid-cols-3 gap-1 border-t border-border pt-3">{statusData.length ? statusData.map((part) => <div key={part.name} className="text-center"><span className="mx-auto mb-1 block size-1.5 rounded-full" style={{ background: part.color }} /><strong className="block text-xs">{part.value}</strong><span className="text-[8px] text-slate-500">{part.name}</span></div>) : <p className="col-span-3 flex items-center justify-center gap-1.5 text-center text-[10px] text-slate-500"><CircleDollarSign size={12} /> Add tasks to see signals.</p>}</div></Card>
  </div>
}

function BudgetTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ name?: string; value?: number; color?: string }>; label?: string }) {
  if (!active || !payload?.length) return null
  return <div className="chart-tooltip"><p>{label}</p>{payload.map((item) => <span key={item.name} style={{ color: item.color }}>{item.name}: {money(item.value ?? 0)}</span>)}</div>
}

function StatusTooltip({ active, payload }: { active?: boolean; payload?: Array<{ name?: string; value?: number; payload?: { color?: string } }> }) {
  if (!active || !payload?.length) return null
  return <div className="chart-tooltip"><p>{payload[0].name}</p><span style={{ color: payload[0].payload?.color }}>{payload[0].value} tasks</span></div>
}
