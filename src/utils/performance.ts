const DEV_PERFORMANCE_ENABLED = import.meta.env.DEV

let interactionSequence = 0
const activeInteractionMarks = new Map<string, string>()

export function startInteractionMeasure(name: string) {
  if (!DEV_PERFORMANCE_ENABLED || typeof performance === 'undefined') {
    return
  }

  const startMark = `${name}:start:${(interactionSequence += 1)}`
  activeInteractionMarks.set(name, startMark)
  performance.mark(startMark)

  requestAnimationFrame(() => {
    if (activeInteractionMarks.get(name) !== startMark) {
      return
    }

    measureInteractionPhase(name, 'next-frame')
  })
}

export function measureInteractionPhase(name: string, phase: string, clear = false) {
  if (!DEV_PERFORMANCE_ENABLED || typeof performance === 'undefined') {
    return
  }

  const startMark = activeInteractionMarks.get(name)
  if (!startMark) {
    return
  }

  const endMark = `${name}:${phase}:end`
  const measureName = `${name}:${phase}`
  performance.mark(endMark)
  performance.measure(measureName, startMark, endMark)
  const entries = performance.getEntriesByName(measureName, 'measure')
  const entry = entries.at(-1)

  if (entry) {
    console.debug(`[perf] ${measureName} ${entry.duration.toFixed(1)}ms`)
  }

  performance.clearMarks(endMark)
  performance.clearMeasures(measureName)

  if (clear) {
    activeInteractionMarks.delete(name)
    performance.clearMarks(startMark)
  }
}

export function measureInteractionPhaseOnNextFrame(name: string, phase: string, clear = false) {
  if (!DEV_PERFORMANCE_ENABLED) {
    return
  }

  requestAnimationFrame(() => {
    measureInteractionPhase(name, phase, clear)
  })
}
