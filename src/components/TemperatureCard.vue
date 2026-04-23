<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  title: string
  color: string
  current: number | undefined
  target: number | undefined
  history: Array<number | null> | undefined
  interactive?: boolean
}>()

const emit = defineEmits<{
  click: []
}>()

const points = computed(() => {
  const values = (props.history ?? []).filter((value): value is number => typeof value === 'number')
  if (values.length < 2) {
    return ''
  }

  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1

  return values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 100
      const y = 100 - ((value - min) / range) * 72 - 12
      return `${x},${y}`
    })
    .join(' ')
  })

const pathData = computed(() => {
  if (!points.value) {
    return ''
  }

  const [firstPoint, ...rest] = points.value.split(' ')
  return `M ${firstPoint} ${rest.map((point) => `L ${point}`).join(' ')}`
})

const minMax = computed(() => {
  const values = (props.history ?? []).filter((value): value is number => typeof value === 'number')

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
</script>

<template>
  <button
    class="temp-card"
    :class="{ interactive: interactive }"
    :style="{ '--accent': color }"
    type="button"
    @click="emit('click')"
  >
    <div class="card-header">
      <p>{{ title }}</p>
      <span class="dot"></span>
    </div>

    <div class="reading-row">
      <strong>{{ current !== undefined ? `${Math.round(current)}°C` : '—' }}</strong>
      <span>/ {{ target !== undefined ? `${Math.round(target)}°C` : '—' }}</span>
    </div>

    <div class="graph-row">
      <div class="graph-scale" aria-hidden="true">
        <span>{{ Math.round(minMax.max) }}°</span>
        <span>{{ Math.round(minMax.min) }}°</span>
      </div>

      <svg class="sparkline" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path
          v-if="pathData"
          :d="pathData"
          class="sparkline-path"
        />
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
  background: var(--accent);
  box-shadow: 0 0 16px color-mix(in srgb, var(--accent) 70%, transparent);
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

.sparkline-path {
  fill: none;
  stroke: var(--accent);
  stroke-width: 3;
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}
</style>
