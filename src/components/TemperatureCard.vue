<script setup lang="ts">
import { computed } from 'vue'

import type { TemperatureSample } from '../types/moonraker'
import { useTemperatureChartClock } from '../composables/useTemperatureChartClock'
import { buildTemperatureGraph } from '../utils/temperature-graph'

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

const tick = useTemperatureChartClock()

const renderTime = computed(() => {
  void tick.value

  if (props.latestEventTime === null || props.latestEventReceivedAt === null) {
    return null
  }

  return props.latestEventTime + (performance.now() - props.latestEventReceivedAt) / 1000
})

const graph = computed(() =>
  buildTemperatureGraph(props.series, renderTime.value, props.current ?? 0),
)
const minMax = computed(() => graph.value)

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
        <path v-if="graph.areaPathData" :d="graph.areaPathData" class="sparkline-glow" />
        <path v-if="graph.areaPathData" :d="graph.areaPathData" class="sparkline-area" />
        <path v-if="graph.pathData" :d="graph.pathData" class="sparkline-path" />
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
