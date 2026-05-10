<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { usePrinterStore } from '../stores/printer'

const MIN_EXTRUDE_TEMPERATURE = 180
const DEFAULT_EXTRUDE_TEMPERATURE = 200
const MIN_EXTRUDE_DISABLE_TEMPERATURE = 170
const FILAMENT_DIAMETER_MM = 1.75
const FILAMENT_CROSS_SECTION_MM2 = Math.PI * (FILAMENT_DIAMETER_MM / 2) ** 2

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const store = usePrinterStore()

const feedRate = ref(10)
const volumeRate = ref(feedRateToVolumeRate(10))
const length = ref(20)
const extrusionReady = ref(false)
const activeDirection = ref<'extrude' | 'retract' | null>(null)
const recentDirection = ref<'extrude' | 'retract' | null>(null)
const shouldRenderContent = ref(props.open)
let recentDirectionTimer: number | null = null
let prewarmTimer: number | null = null

const currentTemperature = computed(() => store.status.extruder?.temperature ?? 0)
const targetTemperature = computed(() => store.status.extruder?.target ?? 0)
const isHeatingToExtrude = computed(() => targetTemperature.value >= MIN_EXTRUDE_TEMPERATURE)
const showHeatButton = computed(() => !extrusionReady.value && !isHeatingToExtrude.value)
const extrusionBusy = computed(() => store.activeCommands.includes('extrude'))
const controlsDisabled = computed(() => !extrusionReady.value || extrusionBusy.value)

watch(
  () => props.open,
  (open) => {
    if (!open) {
      clearRecentDirection()
      activeDirection.value = null
      return
    }

    shouldRenderContent.value = true
    feedRate.value = 10
    volumeRate.value = feedRateToVolumeRate(feedRate.value)
    length.value = 20
    extrusionReady.value = currentTemperature.value >= MIN_EXTRUDE_TEMPERATURE
  },
)

onMounted(() => {
  if (shouldRenderContent.value) {
    return
  }

  prewarmTimer = window.setTimeout(() => {
    shouldRenderContent.value = true
    prewarmTimer = null
  }, 0)
})

watch(currentTemperature, (temperature) => {
  if (temperature >= MIN_EXTRUDE_TEMPERATURE) {
    extrusionReady.value = true
    return
  }

  if (temperature <= MIN_EXTRUDE_DISABLE_TEMPERATURE) {
    extrusionReady.value = false
  }
})

function clearRecentDirection() {
  if (recentDirectionTimer !== null) {
    window.clearTimeout(recentDirectionTimer)
    recentDirectionTimer = null
  }

  recentDirection.value = null
}

onBeforeUnmount(() => {
  clearRecentDirection()

  if (prewarmTimer !== null) {
    window.clearTimeout(prewarmTimer)
    prewarmTimer = null
  }
})

function normalizeLength() {
  const nextValue = clampNumber(length.value, 0.1, 200)
  length.value = Number(nextValue.toFixed(1))
}

function normalizeFeedRate() {
  const nextValue = clampNumber(feedRate.value, 0.1, 100)
  feedRate.value = Number(nextValue.toFixed(1))
  volumeRate.value = feedRateToVolumeRate(feedRate.value)
}

function normalizeVolumeRate() {
  const nextValue = clampNumber(volumeRate.value, 0.1, 250)
  volumeRate.value = Number(nextValue.toFixed(1))
  feedRate.value = volumeRateToFeedRate(volumeRate.value)
}

async function heatToExtrudeTemperature() {
  await store.setExtruderTemperature(DEFAULT_EXTRUDE_TEMPERATURE)
}

async function runExtrusion(direction: 'extrude' | 'retract') {
  normalizeLength()
  normalizeFeedRate()
  clearRecentDirection()
  activeDirection.value = direction

  const signedLength = direction === 'extrude' ? length.value : -length.value

  try {
    await store.extrudeFilament(signedLength, feedRate.value)
    recentDirection.value = direction
    recentDirectionTimer = window.setTimeout(() => {
      recentDirection.value = null
      recentDirectionTimer = null
    }, 600)
  } finally {
    activeDirection.value = null
  }
}

function directionActive(direction: 'extrude' | 'retract') {
  return activeDirection.value === direction || recentDirection.value === direction
}

function clampNumber(value: number, minimum: number, maximum: number) {
  if (!Number.isFinite(value)) {
    return minimum
  }

  return Math.min(Math.max(value, minimum), maximum)
}

function handleFeedRateInput(value: number) {
  feedRate.value = value
  volumeRate.value = feedRateToVolumeRate(value)
}

function handleVolumeRateInput(value: number) {
  volumeRate.value = value
  feedRate.value = volumeRateToFeedRate(value)
}

function feedRateToVolumeRate(value: number) {
  if (!Number.isFinite(value)) {
    return 0.1
  }

  return Number((value * FILAMENT_CROSS_SECTION_MM2).toFixed(1))
}

function volumeRateToFeedRate(value: number) {
  if (!Number.isFinite(value)) {
    return 0.1
  }

  return Number((value / FILAMENT_CROSS_SECTION_MM2).toFixed(1))
}
</script>

<template>
  <div v-show="open" class="backdrop" @click.self="emit('close')">
    <section v-if="shouldRenderContent" class="panel">
      <header class="panel-header">
        <div>
          <p class="eyebrow">Extrude</p>
          <h2>Filament Control</h2>
          <p class="panel-reading">
            {{ currentTemperature.toFixed(1) }} / {{ targetTemperature.toFixed(0) }}°C
          </p>
        </div>
        <button class="ghost-button" type="button" @click="emit('close')">Close</button>
      </header>

      <div class="settings-grid">
        <label class="field">
          <span>Feed rate</span>
          <div class="input-wrap">
            <input
              :value="feedRate"
              type="number"
              min="0.1"
              max="100"
              step="0.1"
              :disabled="controlsDisabled"
              @input="handleFeedRateInput(Number(($event.target as HTMLInputElement).value))"
              @blur="normalizeFeedRate"
            />
            <small>mm/s</small>
          </div>
        </label>

        <label class="field">
          <span>Volume</span>
          <div class="input-wrap">
            <input
              :value="volumeRate"
              type="number"
              min="0.1"
              max="250"
              step="0.1"
              :disabled="controlsDisabled"
              @input="handleVolumeRateInput(Number(($event.target as HTMLInputElement).value))"
              @blur="normalizeVolumeRate"
            />
            <small>mm3/s</small>
          </div>
        </label>

        <label class="field">
          <span>Length</span>
          <div class="input-wrap">
            <input
              v-model.number="length"
              type="number"
              min="0.1"
              max="200"
              step="0.1"
              :disabled="controlsDisabled"
              @blur="normalizeLength"
            />
            <small>mm</small>
          </div>
        </label>
      </div>

      <div class="action-row">
        <button
          class="action-button extrude"
          :class="{ active: directionActive('extrude') }"
          type="button"
          :disabled="controlsDisabled"
          @click="runExtrusion('extrude')"
        >
          Extrude
        </button>

        <button
          class="action-button retract"
          :class="{ active: directionActive('retract') }"
          type="button"
          :disabled="controlsDisabled"
          @click="runExtrusion('retract')"
        >
          Retract
        </button>
      </div>

      <p v-if="showHeatButton" class="disabled-message">
        Hotend must reach at least {{ MIN_EXTRUDE_TEMPERATURE }}°C before extrusion is enabled.
      </p>
      <button
        v-if="showHeatButton"
        class="warmup-button"
        type="button"
        :disabled="store.activeCommands.includes('heat')"
        @click="heatToExtrudeTemperature"
      >
        Heat to {{ DEFAULT_EXTRUDE_TEMPERATURE }}°C
      </button>
      <p v-else-if="!extrusionReady" class="disabled-message">
        Waiting for the hotend to reach extrusion temperature.
      </p>

      <p v-if="store.commandError" class="error-message">{{ store.commandError }}</p>
    </section>
  </div>
</template>

<style scoped>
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
  width: min(100%, 38rem);
  margin: 0 auto;
  padding: 1.25rem;
  max-height: calc(100dvh - 2rem);
  overflow-y: auto;
  border: 1px solid rgba(122, 140, 180, 0.22);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(19, 24, 38, 0.98), rgba(10, 13, 22, 0.98));
  box-shadow: 0 16px 42px rgba(0, 0, 0, 0.4);
}

.panel-header,
.action-row,
.input-wrap {
  display: flex;
  align-items: center;
}

.panel-header,
.action-row {
  justify-content: space-between;
  gap: 0.85rem;
}

.eyebrow {
  margin: 0 0 0.2rem;
  color: #54d9ff;
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

h2,
.panel-reading,
.disabled-message,
.error-message,
.field span,
.input-wrap small {
  margin: 0;
}

h2 {
  font-size: 1.35rem;
}

.panel-reading,
.disabled-message,
.input-wrap small {
  color: #a9b2cf;
}

.panel-reading {
  margin-top: 0.35rem;
}

.ghost-button,
.warmup-button,
.action-button,
input {
  border: 0;
  border-radius: 999px;
  color: #f5f7ff;
}

.ghost-button,
.warmup-button,
.action-button {
  cursor: pointer;
}

.ghost-button {
  padding: 0.75rem 1rem;
  background: rgba(255, 255, 255, 0.08);
}

.settings-grid {
  display: grid;
  gap: 0.9rem;
  margin-top: 1rem;
}

.field {
  display: grid;
  gap: 0.45rem;
}

.field span {
  color: #dfe7ff;
  font-weight: 600;
}

.input-wrap {
  gap: 0.75rem;
  padding: 0.4rem 0.45rem 0.4rem 1rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1rem;
  background: rgba(255, 255, 255, 0.05);
}

input {
  width: 100%;
  padding: 0.55rem 0;
  background: transparent;
}

input:focus {
  outline: none;
}

.action-row {
  margin-top: 1rem;
}

.action-button {
  flex: 1;
  min-height: 3.4rem;
  padding: 0.9rem 1rem;
  font-weight: 700;
  background: linear-gradient(180deg, rgba(30, 39, 65, 0.95), rgba(18, 24, 40, 0.98));
}

.action-button.extrude {
  box-shadow: inset 0 0 0 1px rgba(84, 217, 255, 0.18);
}

.action-button.retract {
  box-shadow: inset 0 0 0 1px rgba(255, 157, 84, 0.18);
}

.action-button.active {
  background-size:
    220% 220%,
    100% 100%;
  box-shadow:
    inset 0 0 0 1px rgba(84, 217, 255, 0.28),
    0 0 0 1px rgba(84, 217, 255, 0.24),
    0 0 24px rgba(84, 217, 255, 0.18);
  animation: extrusion-running 1.2s linear infinite;
}

.action-button.retract.active {
  box-shadow:
    inset 0 0 0 1px rgba(255, 157, 84, 0.28),
    0 0 0 1px rgba(255, 157, 84, 0.24),
    0 0 24px rgba(255, 157, 84, 0.18);
}

.action-button.extrude.active {
  background:
    linear-gradient(
      120deg,
      rgba(84, 217, 255, 0.4),
      rgba(51, 135, 180, 0.18),
      rgba(84, 217, 255, 0.4)
    ),
    linear-gradient(180deg, rgba(30, 39, 65, 0.95), rgba(18, 24, 40, 0.98));
}

.action-button.retract.active {
  background:
    linear-gradient(
      120deg,
      rgba(255, 157, 84, 0.4),
      rgba(182, 97, 42, 0.18),
      rgba(255, 157, 84, 0.4)
    ),
    linear-gradient(180deg, rgba(30, 39, 65, 0.95), rgba(18, 24, 40, 0.98));
}

.action-button:disabled,
.warmup-button:disabled,
.ghost-button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.warmup-button {
  width: 100%;
  margin-top: 0.9rem;
  padding: 0.9rem 1rem;
  background: linear-gradient(180deg, rgba(54, 116, 148, 0.96), rgba(31, 77, 101, 0.98));
  font-weight: 700;
}

.disabled-message,
.error-message {
  margin-top: 1rem;
}

.error-message {
  color: #ff8495;
}

@keyframes extrusion-running {
  0% {
    background-position:
      0% 50%,
      0 0;
    filter: brightness(1);
  }

  50% {
    background-position:
      100% 50%,
      0 0;
    filter: brightness(1.08);
  }

  100% {
    background-position:
      200% 50%,
      0 0;
    filter: brightness(1);
  }
}

@media (min-width: 720px) {
  .settings-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
