import type { PointerEvent } from 'react'

export function updateSpotlight(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse') return
  const element = event.currentTarget
  const rect = element.getBoundingClientRect()
  const x = (event.clientX - rect.left) / rect.width
  const y = (event.clientY - rect.top) / rect.height
  element.style.setProperty('--spot-x', `${x * rect.width}px`)
  element.style.setProperty('--spot-y', `${y * rect.height}px`)
  element.style.setProperty('--tilt-x', `${(x - 0.5) * 2.4}deg`)
  element.style.setProperty('--tilt-y', `${(0.5 - y) * 2.2}deg`)
}

export function resetSpotlight(event: PointerEvent<HTMLElement>) {
  const element = event.currentTarget
  element.style.setProperty('--tilt-x', '0deg')
  element.style.setProperty('--tilt-y', '0deg')
}
