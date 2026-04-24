<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import type { TemperatureSample } from '../types/moonraker'

const props = defineProps<{
  extruderCurrent: number | undefined
  extruderTarget: number | undefined
  extruderSeries: TemperatureSample[] | undefined
  bedCurrent?: number | undefined
  bedTarget?: number | undefined
  bedSeries?: TemperatureSample[] | undefined
  latestEventTime: number | null
  latestEventReceivedAt: number | null
}>()

const emit = defineEmits<{
  select: [heater: 'extruder' | 'heater_bed']
}>()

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

const heaterCards = computed(() => {
  const cards = [
    buildHeaterCard(
      'extruder',
      'Extruder',
      '#ff5d68',
      props.extruderCurrent,
      props.extruderTarget,
      props.extruderSeries,
      renderTime.value,
    ),
  ]

  if (
    props.bedCurrent !== undefined ||
    props.bedTarget !== undefined ||
    (props.bedSeries?.length ?? 0) > 0
  ) {
    cards.push(
      buildHeaterCard(
        'heater_bed',
        'Heated Bed',
        '#46a7ff',
        props.bedCurrent,
        props.bedTarget,
        props.bedSeries,
        renderTime.value,
      ),
    )
  }

  return cards
})

function buildHeaterCard(
  key: 'extruder' | 'heater_bed',
  title: string,
  color: string,
  current: number | undefined,
  target: number | undefined,
  series: TemperatureSample[] | undefined,
  currentRenderTime: number | null,
) {
  const visibleSeries = buildVisibleSeries(series ?? [], currentRenderTime)
  const smoothedSeries = smoothTemperatureSeries(visibleSeries)
  const values = smoothedSeries.map((sample) => sample.value)
  const fallback = current ?? 0
  const min = values.length > 0 ? Math.min(...values) : fallback
  const max = values.length > 0 ? Math.max(...values) : fallback
  const chartPoints = buildChartPoints(smoothedSeries, currentRenderTime)

  return {
    key,
    title,
    color,
    current,
    target,
    max,
    min,
    pathData: buildPathData(chartPoints),
    areaPathData: buildAreaPathData(chartPoints),
  }
}

function buildVisibleSeries(series: TemperatureSample[], currentRenderTime: number | null) {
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
}

function buildChartPoints(samples: TemperatureSample[], currentRenderTime: number | null) {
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
}

function buildPathData(chartPoints: Array<{ x: number; y: number }>) {
  if (chartPoints.length === 0) {
    return ''
  }

  const [firstPoint, ...rest] = chartPoints
  if (!firstPoint) {
    return ''
  }

  return `M ${firstPoint.x},${firstPoint.y} ${rest.map((point) => `L ${point.x},${point.y}`).join(' ')}`
}

function buildAreaPathData(chartPoints: Array<{ x: number; y: number }>) {
  if (chartPoints.length === 0) {
    return ''
  }

  const baselineY = 96
  const [firstPoint, ...rest] = chartPoints
  const lastPoint = chartPoints.at(-1)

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
}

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
</script>

<template>
  <section
    class="mobile-heat-card"
    :style="{ gridTemplateColumns: `repeat(${heaterCards.length}, minmax(0, 1fr))` }"
  >
    <button
      v-for="heater in heaterCards"
      :key="heater.key"
      class="heater-pane"
      :style="{ '--accent': heater.color }"
      type="button"
      @click="emit('select', heater.key)"
    >
      <div class="heater-header">
        <p>{{ heater.title }}</p>
      </div>

      <div class="heater-reading">
        <strong>{{ heater.current !== undefined ? `${heater.current.toFixed(1)}°C` : '—' }}</strong>
        <span>/ {{ heater.target !== undefined ? `${Math.round(heater.target)}°C` : '—' }}</span>
      </div>

      <div class="heater-graph-row">
        <svg class="sparkline" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path v-if="heater.areaPathData" :d="heater.areaPathData" class="sparkline-glow" />
          <path v-if="heater.areaPathData" :d="heater.areaPathData" class="sparkline-area" />
          <path v-if="heater.pathData" :d="heater.pathData" class="sparkline-path" />
        </svg>
      </div>
    </button>
  </section>
</template>

<style scoped>
.mobile-heat-card {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.9rem;
  overflow: hidden;
  background: linear-gradient(180deg, rgba(18, 23, 37, 0.96), rgba(11, 15, 25, 0.98));
}

.heater-pane {
  display: grid;
  align-content: start;
  gap: 0.6rem;
  min-width: 0;
  padding: 1.15rem 1rem 0.95rem;
  border: 0;
  border-right: 1px solid rgba(112, 130, 168, 0.14);
  background: transparent;
  color: inherit;
  text-align: left;
}

.heater-pane:last-child {
  border-right: 0;
}

.heater-header p {
  margin: 0;
  color: #bac2d8;
  font-size: 0.98rem;
}

.heater-reading {
  display: grid;
  gap: 0.15rem;
}

.heater-reading strong {
  color: var(--accent);
  font-size: clamp(1.7rem, 7vw, 2.7rem);
  line-height: 0.95;
}

.heater-reading span {
  color: #94a0bc;
  font-size: 0.9rem;
}

.heater-graph-row {
  margin-top: 0.2rem;
}

.sparkline {
  width: 100%;
  height: 4.6rem;
  overflow: visible;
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
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}
</style>
