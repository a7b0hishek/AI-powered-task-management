import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { m, useMotionValue, useReducedMotion, useSpring } from 'motion/react'

export function MagneticContent({ enabled, effects = 'balanced', children }: { enabled: boolean; effects?: 'balanced' | 'high'; children: ReactNode }) {
  const reducedMotion = useReducedMotion()
  const [finePointer, setFinePointer] = useState(false)
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const springX = useSpring(x, { stiffness: 320, damping: 22, mass: 0.32 })
  const springY = useSpring(y, { stiffness: 320, damping: 22, mass: 0.32 })

  useEffect(() => {
    const query = window.matchMedia('(hover: hover) and (pointer: fine)')
    const update = () => setFinePointer(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  const active = enabled && finePointer && !reducedMotion
  function move(event: PointerEvent<HTMLSpanElement>) {
    if (!active || event.pointerType === 'touch') return
    const rect = event.currentTarget.getBoundingClientRect()
    const strength = effects === 'high' ? 0.1 : 0.075
    const limit = effects === 'high' ? 7 : 5
    x.set(Math.max(-limit, Math.min(limit, (event.clientX - rect.left - rect.width / 2) * strength)))
    y.set(Math.max(-limit + 1, Math.min(limit - 1, (event.clientY - rect.top - rect.height / 2) * strength)))
  }

  return <m.span className="magnetic-content" style={{ x: springX, y: springY }} onPointerMove={move} onPointerLeave={() => { x.set(0); y.set(0) }} whileTap={active ? { scale: 0.96 } : undefined}>{children}</m.span>
}

const HOLD_DURATION = 720

export function HoldToConfirm({
  taskName,
  onConfirm,
  disabled = false,
  motionEnabled = true,
  className = '',
  children,
}: {
  taskName: string
  onConfirm: () => Promise<void> | void
  disabled?: boolean
  motionEnabled?: boolean
  className?: string
  children: ReactNode
}) {
  const reducedMotion = useReducedMotion()
  const timer = useRef<number | null>(null)
  const running = useRef(false)
  const [holding, setHolding] = useState(false)
  const [working, setWorking] = useState(false)

  function cancelHold() {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
    setHolding(false)
  }

  async function confirm() {
    if (disabled || running.current) return
    running.current = true
    setWorking(true)
    try {
      await onConfirm()
    } finally {
      running.current = false
      setWorking(false)
      cancelHold()
    }
  }

  function beginHold(event: PointerEvent<HTMLButtonElement>) {
    if (disabled || working || event.button !== 0) return
    cancelHold()
    setHolding(true)
    timer.current = window.setTimeout(() => { void confirm() }, HOLD_DURATION)
  }

  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current) }, [])

  return (
    <m.button
      type="button"
      className={`hold-delete-button ${className}`}
      disabled={disabled || working}
      aria-label={`Hold to delete ${taskName}. Keyboard users can activate and confirm in the dialog.`}
      aria-busy={working}
      title="Hold to delete · keyboard activation opens a confirmation dialog"
      onPointerDown={beginHold}
      onPointerUp={cancelHold}
      onPointerCancel={cancelHold}
      onPointerLeave={cancelHold}
      onClick={(event) => {
        if (event.detail !== 0 || disabled || working) return
        if (window.confirm(`Delete “${taskName}”? This cannot be undone.`)) void confirm()
      }}
      whileTap={!motionEnabled || reducedMotion ? undefined : { scale: 0.94 }}
      transition={{ type: 'spring', stiffness: 440, damping: 20 }}
    >
      <m.span aria-hidden="true" className="hold-delete-fill" initial={false} animate={{ scaleX: holding ? 1 : 0 }} transition={{ duration: reducedMotion ? 0 : HOLD_DURATION / 1000, ease: 'linear' }} />
      <span className="relative z-[1]">{working ? 'Deleting…' : children}</span>
    </m.button>
  )
}
