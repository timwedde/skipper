<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { useTemperatureChartClock } from '../composables/useTemperatureChartClock'
import type { TemperatureSensorOverview } from '../types/moonraker'
import { buildTemperatureGraph } from '../utils/temperature-graph'

const props = defineProps<{
  open: boolean
  sensors: TemperatureSensorOverview[]
  totalCount: number
  latestEventTime: number | null
  latestEventReceivedAt: number | null
}>()

const emit = defineEmits<{
  open: []
  close: []
}>()

const tick = useTemperatureChartClock()
const shouldRenderContent = ref(props.open)
let prewarmTimer: number | null = null

const renderTime = computed(() => {
  void tick.value

  if (props.latestEventTime === null || props.latestEventReceivedAt === null) {
    return null
  }

  return props.latestEventTime + (performance.now() - props.latestEventReceivedAt) / 1000
})

const sensorCards = computed(() =>
  props.sensors.map((sensor) => {
    const graph = buildTemperatureGraph(sensor.series, renderTime.value, sensor.current ?? 0)

    return {
      ...sensor,
      color: resolveSensorColor(sensor),
      max: graph.max,
      min: graph.min,
      pathData: graph.pathData,
      areaPathData: graph.areaPathData,
    }
  }),
)

const previewSensors = computed(() => sensorCards.value.slice(0, 3))

onMounted(() => {
  if (shouldRenderContent.value) {
    return
  }

  prewarmTimer = window.setTimeout(() => {
    shouldRenderContent.value = true
    prewarmTimer = null
  }, 0)
})

onBeforeUnmount(() => {
  if (prewarmTimer !== null) {
    window.clearTimeout(prewarmTimer)
    prewarmTimer = null
  }
})

watch(
  () => props.open,
  (open) => {
    if (open) {
      shouldRenderContent.value = true
    }
  },
)

function resolveSensorColor(sensor: TemperatureSensorOverview) {
  if (sensor.key === 'extruder') {
    return '#ff5d68'
  }

  if (sensor.key === 'heater_bed') {
    return '#46a7ff'
  }

  if (sensor.kind === 'Temperature fan') {
    return '#79e2d0'
  }

  if (sensor.kind === 'Generic heater') {
    return '#ffad5c'
  }

  return '#8bd98f'
}

function formatTemperature(value: number | null | undefined) {
  return typeof value === 'number' ? `${value.toFixed(1)}°C` : '—'
}

function formatTarget(value: number | undefined) {
  return typeof value === 'number' ? `${Math.round(value)}°C` : '—'
}

function formatPercent(value: number | null | undefined) {
  if (typeof value !== 'number') {
    return '—'
  }

  const normalizedValue = Math.abs(value) <= 1 ? value * 100 : value
  return `${Math.round(normalizedValue)}%`
}
</script>

<template>
  <button class="sensor-summary-card" type="button" @click="emit('open')">
    <div class="card-header">
      <div>
        <p class="eyebrow">Sensors</p>
        <h2>Sensors</h2>
      </div>
      <span class="count-pill">{{ totalCount }}</span>
    </div>

    <p v-if="props.totalCount === 0" class="summary-copy">No sensors available</p>
    <p v-else-if="sensorCards.length === 0" class="summary-copy">
      No additional sensors. {{ totalCount }} total monitored heater{{
        totalCount === 1 ? '' : 's'
      }}.
    </p>

    <div v-if="previewSensors.length > 0" class="preview-list">
      <div
        v-for="sensor in previewSensors"
        :key="sensor.key"
        class="preview-sensor"
        :style="{ '--accent': sensor.color }"
      >
        <span class="preview-dot" aria-hidden="true"></span>
        <span class="preview-label">{{ sensor.label }}</span>
        <strong>{{ formatTemperature(sensor.current) }}</strong>
      </div>
    </div>
  </button>

  <div v-show="open" class="backdrop" @click.self="emit('close')">
    <section v-if="shouldRenderContent" class="panel">
      <header class="panel-header">
        <div>
          <p class="eyebrow">Sensors</p>
          <h2>Sensor Overview</h2>
          <p class="panel-reading">{{ totalCount }} discovered</p>
        </div>
        <button class="ghost-button" type="button" @click="emit('close')">Close</button>
      </header>

      <div v-if="sensorCards.length > 0" class="sensor-grid">
        <article
          v-for="sensor in sensorCards"
          :key="sensor.key"
          class="sensor-row"
          :style="{ '--accent': sensor.color }"
        >
          <div class="sensor-summary">
            <div class="sensor-copy">
              <p class="sensor-label">{{ sensor.label }}</p>
              <p class="sensor-kind">{{ sensor.kind }}</p>
            </div>

            <div class="sensor-reading">
              <strong>{{ formatTemperature(sensor.current) }}</strong>
              <span v-if="sensor.target !== undefined"
                >Target {{ formatTarget(sensor.target) }}</span
              >
              <span v-else>{{ sensor.isControllable ? 'Ready' : 'Read only' }}</span>
            </div>
          </div>

          <div class="sensor-meta">
            <span v-if="sensor.power !== undefined">Power {{ formatPercent(sensor.power) }}</span>
            <span v-if="sensor.speed !== undefined">Speed {{ formatPercent(sensor.speed) }}</span>
          </div>

          <div class="graph-row">
            <div class="graph-scale" aria-hidden="true">
              <span>{{ Math.round(sensor.max) }}°</span>
              <span>{{ Math.round(sensor.min) }}°</span>
            </div>
            <svg
              class="sparkline"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path v-if="sensor.areaPathData" :d="sensor.areaPathData" class="sparkline-glow" />
              <path v-if="sensor.areaPathData" :d="sensor.areaPathData" class="sparkline-area" />
              <path v-if="sensor.pathData" :d="sensor.pathData" class="sparkline-path" />
            </svg>
          </div>
        </article>
      </div>

      <div v-else class="empty-state">
        <p>No additional read-only sensors are exposed on this printer yet.</p>
        <p>Extruder and bed controls remain available above.</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.sensor-summary-card,
.ghost-button {
  border: 0;
  color: inherit;
}

.sensor-summary-card {
  width: 100%;
  order: -1;
  grid-column: span 2;
  display: grid;
  gap: 0.9rem;
  padding: 1.1rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(18, 23, 37, 0.96), rgba(10, 13, 22, 0.98));
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.22);
  text-align: left;
  cursor: pointer;
  transition:
    transform 140ms ease,
    border-color 140ms ease,
    box-shadow 140ms ease,
    background-color 140ms ease;
}

.sensor-summary-card:hover,
.sensor-summary-card:focus-visible {
  border-color: rgba(112, 130, 168, 0.3);
  box-shadow: 0 24px 70px rgba(0, 0, 0, 0.28);
}

.sensor-summary-card:active {
  transform: scale(0.99);
}

.sensor-summary-card:focus-visible,
.ghost-button:focus-visible {
  outline: none;
  box-shadow:
    0 0 0 2px rgba(9, 13, 24, 0.92),
    0 0 0 4px rgba(86, 240, 125, 0.35);
}

.backdrop {
  position: fixed;
  inset: 0;
  z-index: 35;
  display: grid;
  place-items: center;
  overflow-y: auto;
  padding: max(1rem, env(safe-area-inset-top, 0px)) 1rem max(1rem, env(safe-area-inset-bottom, 0px));
  background: rgba(2, 4, 10, 0.72);
}

.panel {
  width: min(100%, 58rem);
  margin: 0 auto;
  padding: 1.25rem;
  max-height: calc(100dvh - 2rem);
  overflow-y: auto;
  border: 1px solid rgba(122, 140, 180, 0.22);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(19, 24, 38, 0.98), rgba(10, 13, 22, 0.98));
  box-shadow: 0 16px 42px rgba(0, 0, 0, 0.4);
}

.card-header,
.panel-header,
.sensor-summary,
.sensor-reading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.85rem;
}

.eyebrow,
.summary-copy,
.sensor-label,
.sensor-kind,
.empty-state p,
.panel-reading,
h2 {
  margin: 0;
}

.eyebrow {
  color: #56f07d;
  font-size: 0.82rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

h2 {
  margin-top: 0.2rem;
  font-size: 1.3rem;
}

.panel-reading,
.summary-copy,
.empty-state p {
  color: #a9b2cf;
}

.summary-copy {
  line-height: 1.5;
}

.preview-list {
  display: grid;
  gap: 0.55rem;
}

.count-pill {
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  color: #f5f7ff;
}

.preview-sensor {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.65rem;
  min-width: 0;
  padding: 0.7rem 0.8rem;
  border: 1px solid color-mix(in srgb, var(--accent) 26%, rgba(112, 130, 168, 0.16));
  border-radius: 1rem;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--accent) 10%, rgba(22, 28, 43, 0.92)),
    rgba(12, 17, 28, 0.92)
  );
}

.preview-dot {
  width: 0.7rem;
  height: 0.7rem;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 14px color-mix(in srgb, var(--accent) 55%, transparent);
}

.preview-label {
  min-width: 0;
  overflow: hidden;
  color: #e8ecf8;
  font-size: 0.9rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-sensor strong {
  color: var(--accent);
  font-size: 0.92rem;
}

.count-pill {
  min-width: 2.4rem;
  padding: 0.55rem 0.8rem;
  font-weight: 700;
  text-align: center;
}

.ghost-button {
  padding: 0.75rem 1rem;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  cursor: pointer;
}

.sensor-grid {
  display: grid;
  gap: 0.85rem;
  margin-top: 1rem;
}

.sensor-row {
  display: grid;
  gap: 0.7rem;
  min-width: 0;
  padding: 0.95rem;
  border: 1px solid rgba(112, 130, 168, 0.14);
  border-radius: 1.25rem;
  background: linear-gradient(180deg, rgba(22, 28, 43, 0.92), rgba(12, 17, 28, 0.92));
}

.sensor-copy {
  min-width: 0;
}

.sensor-label {
  color: #f5f7ff;
  font-size: 1rem;
  font-weight: 700;
}

.sensor-kind {
  margin-top: 0.2rem;
  color: #8d9abb;
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.sensor-reading {
  flex-direction: column;
  align-items: flex-end;
  text-align: right;
}

.sensor-reading strong {
  color: var(--accent);
  font-size: clamp(1.6rem, 5vw, 2rem);
  line-height: 0.95;
}

.sensor-reading span,
.sensor-meta {
  color: #a9b2cf;
}

.sensor-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem 0.9rem;
  font-size: 0.82rem;
}

.graph-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.7rem;
  align-items: stretch;
}

.graph-scale {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  color: #7f8aac;
  font-size: 0.72rem;
  line-height: 1;
}

.sparkline {
  width: 100%;
  height: 3.6rem;
  opacity: 0.92;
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
  stroke-width: 3;
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

.empty-state {
  display: grid;
  gap: 0.35rem;
  padding: 1rem 0 0.15rem;
}

@media (min-width: 720px) {
  .sensor-summary-card {
    grid-column: span 1;
  }

  .sensor-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
