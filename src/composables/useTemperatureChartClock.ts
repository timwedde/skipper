import { onBeforeUnmount, onMounted, ref } from 'vue'

const GRAPH_UPDATE_INTERVAL_MS = 1000
const sharedTick = ref(Date.now())

let subscriberCount = 0
let tickTimer: number | null = null
let visibilityListenerRegistered = false

function updateClockTimer() {
  if (typeof document === 'undefined') {
    return
  }

  const shouldTick = subscriberCount > 0 && !document.hidden

  if (!shouldTick) {
    if (tickTimer !== null) {
      window.clearInterval(tickTimer)
      tickTimer = null
    }

    return
  }

  if (tickTimer !== null) {
    return
  }

  tickTimer = window.setInterval(() => {
    sharedTick.value = Date.now()
  }, GRAPH_UPDATE_INTERVAL_MS)
}

function handleVisibilityChange() {
  sharedTick.value = Date.now()
  updateClockTimer()
}

export function useTemperatureChartClock() {
  onMounted(() => {
    subscriberCount += 1
    sharedTick.value = Date.now()

    if (!visibilityListenerRegistered) {
      document.addEventListener('visibilitychange', handleVisibilityChange)
      visibilityListenerRegistered = true
    }

    updateClockTimer()
  })

  onBeforeUnmount(() => {
    subscriberCount = Math.max(0, subscriberCount - 1)

    if (subscriberCount === 0 && visibilityListenerRegistered) {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      visibilityListenerRegistered = false
    }

    updateClockTimer()
  })

  return sharedTick
}
