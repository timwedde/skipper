<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import type { TemperatureSample } from '../types/moonraker'

const props = defineProps<{
  title: string
  color: string
  current: number | undefined
  target: number | undefined
  series: TemperatureSample[] | undefined
  latestEventTime: number | null
  latestEventReceivedAt: number | null
  interactive?: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  click: []
}>()

const heatingActive = computed(() => (props.target ?? 0) > 0)
const isInteractive = computed(() => Boolean(props.interactive) && !props.disabled)

const WINDOW_SECONDS = 300
const GRAPH_UPDATE_INTERVAL_MS = 500
const SMOOTHING_RADIUS = 5
const tick = ref(Date.now())
let tickTimer: number | null = null

onMounted(() => {
  tickTimer = window.setInterval(() => {
    tick.value = Date.now()
  }, GRAPH_UPDATE_INTERVAL_MS)
})

onBeforeUnmount(() => {
  if (tickTimer !== null) {
    window.clearInterval(tickTimer)
  }
})

const renderTime = computed(() => {
  void tick.value

  if (props.latestEventTime === null || props.latestEventReceivedAt === null) {
    return null
  }

  return props.latestEventTime + (performance.now() - props.latestEventReceivedAt) / 1000
})

const visibleSeries = computed(() => {
  const currentRenderTime = renderTime.value
  const series = props.series ?? []

  if (series.length === 0) {
    return [] as TemperatureSample[]
  }

  if (currentRenderTime === null) {
    return series
  }

  const cutoff = currentRenderTime - WINDOW_SECONDS
  const filtered = series.filter((sample) => sample.time >= cutoff)
  const lastSample = filtered.at(-1) ?? series.at(-1)

  if (!lastSample) {
    return filtered
  }

  if (lastSample.time < currentRenderTime) {
    return [...filtered, { time: currentRenderTime, value: lastSample.value }]
  }

  return filtered
})

const smoothedSeries = computed(() => smoothTemperatureSeries(visibleSeries.value))

const chartPoints = computed(() => {
  const samples = smoothedSeries.value
  const currentRenderTime = renderTime.value

  if (samples.length < 2 || currentRenderTime === null) {
    return [] as Array<{ x: number; y: number }>
  }

  const values = samples.map((sample) => sample.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const windowStart = currentRenderTime - WINDOW_SECONDS

  return samples.map((sample) => ({
    x: ((sample.time - windowStart) / WINDOW_SECONDS) * 100,
    y: 100 - ((sample.value - min) / range) * 72 - 12,
  }))
})

const pathData = computed(() => {
  if (chartPoints.value.length === 0) {
    return ''
  }

  const [firstPoint, ...rest] = chartPoints.value
  if (!firstPoint) {
    return ''
  }

  return `M ${firstPoint.x},${firstPoint.y} ${rest.map((point) => `L ${point.x},${point.y}`).join(' ')}`
})

const areaPathData = computed(() => {
  if (chartPoints.value.length === 0) {
    return ''
  }

  const baselineY = 96
  const [firstPoint, ...rest] = chartPoints.value
  const lastPoint = chartPoints.value.at(-1)

  if (!firstPoint || !lastPoint) {
    return ''
  }

  return [
    `M ${firstPoint.x},${baselineY}`,
    `L ${firstPoint.x},${firstPoint.y}`,
    ...rest.map((point) => `L ${point.x},${point.y}`),
    `L ${lastPoint.x},${baselineY}`,
    'Z',
  ].join(' ')
})

const minMax = computed(() => {
  const values = smoothedSeries.value.map((sample) => sample.value)

  if (values.length === 0) {
    const fallback = props.current ?? 0
    return {
      min: fallback,
      max: fallback,
    }
  }

  return {
    min: Math.min(...values),
    max: Math.max(...values),
  }
})

function smoothTemperatureSeries(series: TemperatureSample[]) {
  if (series.length < 3) {
    return series
  }

  return series.map((sample, index) => {
    let total = 0
    let count = 0

    for (let offset = -SMOOTHING_RADIUS; offset <= SMOOTHING_RADIUS; offset += 1) {
      const neighbor = series[index + offset]

      if (!neighbor) {
        continue
      }

      total += neighbor.value
      count += 1
    }

    return {
      ...sample,
      value: total / count,
    }
  })
}

function handleClick() {
  if (!isInteractive.value) {
    return
  }

  emit('click')
}
</script>

<template>
  <button
    class="temp-card"
    :class="{ interactive: isInteractive, disabled: disabled }"
    :style="{ '--accent': color }"
    type="button"
    :disabled="disabled"
    @click="handleClick"
  >
    <div class="card-header">
      <p>{{ title }}</p>
      <span class="dot" :class="{ active: heatingActive }"></span>
    </div>

    <div class="reading-row">
      <strong>{{ current !== undefined ? `${current.toFixed(1)}°C` : '—' }}</strong>
      <span>/ {{ target !== undefined ? `${Math.round(target)}°C` : '—' }}</span>
    </div>

    <div class="graph-row">
      <div class="graph-scale" aria-hidden="true">
        <span>{{ Math.round(minMax.max) }}°</span>
        <span>{{ Math.round(minMax.min) }}°</span>
      </div>

      <svg class="sparkline" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path v-if="areaPathData" :d="areaPathData" class="sparkline-glow" />
        <path v-if="areaPathData" :d="areaPathData" class="sparkline-area" />
        <path v-if="pathData" :d="pathData" class="sparkline-path" />
      </svg>
    </div>
  </button>
</template>

<style scoped>
.temp-card {
  width: 100%;
  padding: 1.1rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.4rem;
  background: linear-gradient(180deg, rgba(18, 23, 37, 0.95), rgba(11, 15, 25, 0.95));
  text-align: left;
  color: inherit;
}

.temp-card.interactive {
  cursor: pointer;
}

.temp-card.interactive:hover {
  border-color: rgba(112, 130, 168, 0.28);
}

.temp-card.disabled {
  cursor: default;
}

.card-header,
.reading-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.card-header p {
  margin: 0;
  color: #bac2d8;
  font-size: 1rem;
}

.dot {
  width: 0.75rem;
  height: 0.75rem;
  border-radius: 50%;
  background: #68738f;
  box-shadow: 0 0 0 transparent;
}

.dot.active {
  background: var(--accent);
  box-shadow:
    0 0 0 0 color-mix(in srgb, var(--accent) 45%, transparent),
    0 0 18px color-mix(in srgb, var(--accent) 80%, transparent);
  animation: pulse-dot 1.25s ease-out infinite;
}

.reading-row {
  align-items: baseline;
  margin-top: 0.6rem;
}

.reading-row strong {
  color: var(--accent);
  font-size: 2rem;
}

.reading-row span {
  color: #94a0bc;
}

.sparkline {
  width: 100%;
  height: 4.2rem;
  opacity: 0.92;
  overflow: visible;
}

.graph-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.7rem;
  align-items: stretch;
  margin-top: 0.85rem;
}

.graph-scale {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  color: #7f8aac;
  font-size: 0.72rem;
  line-height: 1;
}

.sparkline-glow {
  fill: var(--accent);
  opacity: 0.14;
  filter: blur(10px);
  transform: translateY(0.4rem);
  transform-origin: center;
}

.sparkline-area {
  fill: color-mix(in srgb, var(--accent) 28%, transparent);
  opacity: 0.42;
}

.sparkline-path {
  fill: none;
  stroke: var(--accent);
  stroke-width: 3;
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

@keyframes pulse-dot {
  0% {
    transform: scale(1);
    opacity: 0.9;
    box-shadow:
      0 0 0 0 color-mix(in srgb, var(--accent) 45%, transparent),
      0 0 12px color-mix(in srgb, var(--accent) 80%, transparent);
  }

  45% {
    transform: scale(1.28);
    opacity: 1;
    box-shadow:
      0 0 0 8px color-mix(in srgb, var(--accent) 10%, transparent),
      0 0 24px color-mix(in srgb, var(--accent) 95%, transparent);
  }

  100% {
    transform: scale(1);
    opacity: 0.9;
    box-shadow:
      0 0 0 14px color-mix(in srgb, var(--accent) 0%, transparent),
      0 0 14px color-mix(in srgb, var(--accent) 70%, transparent);
  }
}
</style>
