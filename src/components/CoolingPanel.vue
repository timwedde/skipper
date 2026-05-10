<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { usePrinterStore } from '../stores/printer'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const store = usePrinterStore()

const snapPoints = [0, 25, 50, 75, 100]
const sliderSpeeds = ref<Record<string, number>>({})
const draggingFans = ref<Record<string, boolean>>({})
const thumbRadiusRem = 0.625
const shouldRenderContent = ref(props.open)
let prewarmTimer: number | null = null

const fanOptions = computed(() =>
  store.controllableFans.map((fanName) => ({
    name: fanName,
    label:
      fanName === 'fan' ? 'Part Cooling' : fanName.replace('fan_generic ', '').replaceAll('_', ' '),
    currentSpeed: store.getDisplayedFanSpeed(fanName),
    pending: store.isFanWritePending(fanName),
  })),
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

onBeforeUnmount(() => {
  if (prewarmTimer !== null) {
    window.clearTimeout(prewarmTimer)
    prewarmTimer = null
  }
})

watch(
  () => [props.open, fanOptions.value.map((fan) => `${fan.name}:${fan.currentSpeed}`).join('|')],
  ([open]) => {
    if (!open) {
      sliderSpeeds.value = {}
      draggingFans.value = {}
      return
    }

    shouldRenderContent.value = true
    const currentFanNames = new Set(fanOptions.value.map((fan) => fan.name))
    const nextSliderSpeeds = { ...sliderSpeeds.value }
    const nextDraggingFans = { ...draggingFans.value }
    let sliderSpeedsChanged = false
    let draggingFansChanged = false

    for (const fan of fanOptions.value) {
      if (!nextDraggingFans[fan.name] && nextSliderSpeeds[fan.name] !== fan.currentSpeed) {
        nextSliderSpeeds[fan.name] = fan.currentSpeed
        sliderSpeedsChanged = true
      }
    }

    for (const fanName of Object.keys(nextSliderSpeeds)) {
      if (!currentFanNames.has(fanName)) {
        delete nextSliderSpeeds[fanName]
        delete nextDraggingFans[fanName]
        sliderSpeedsChanged = true
        draggingFansChanged = true
      }
    }

    if (sliderSpeedsChanged) {
      sliderSpeeds.value = nextSliderSpeeds
    }

    if (draggingFansChanged) {
      draggingFans.value = nextDraggingFans
    }
  },
  { immediate: true },
)

function getSliderSpeed(fanName: string, currentSpeed: number) {
  return draggingFans.value[fanName] ? (sliderSpeeds.value[fanName] ?? currentSpeed) : currentSpeed
}

function setSliderSpeed(fanName: string, speedPercent: number) {
  if (sliderSpeeds.value[fanName] === speedPercent) {
    return
  }

  sliderSpeeds.value = {
    ...sliderSpeeds.value,
    [fanName]: speedPercent,
  }
}

function setDraggingState(fanName: string, isDragging: boolean) {
  if (draggingFans.value[fanName] === isDragging) {
    return
  }

  draggingFans.value = {
    ...draggingFans.value,
    [fanName]: isDragging,
  }
}

function updateSliderSpeed(fanName: string, rawValue: number) {
  const clampedSpeed = Math.min(Math.max(Math.round(rawValue), 0), 100)
  setDraggingState(fanName, true)
  setSliderSpeed(fanName, clampedSpeed)
}

async function commitSliderSpeed(fanName: string) {
  const fan = fanOptions.value.find((entry) => entry.name === fanName)
  const nextSpeed = getSliderSpeed(fanName, fan?.currentSpeed ?? 0)
  setSliderSpeed(fanName, nextSpeed)
  setDraggingState(fanName, false)
  await store.setFanSpeed(fanName, nextSpeed)
}

async function setMarkedSpeed(fanName: string, speedPercent: number) {
  setSliderSpeed(fanName, speedPercent)
  setDraggingState(fanName, false)
  await store.setFanSpeed(fanName, speedPercent)
}

function sliderFill(fanName: string, currentSpeed: number) {
  return `${getSliderSpeed(fanName, currentSpeed)}%`
}

function markPosition(mark: number) {
  return `calc(${thumbRadiusRem}rem + (100% - ${thumbRadiusRem * 2}rem) * ${mark / 100})`
}
</script>

<template>
  <div v-show="open" class="backdrop" @click.self="emit('close')">
    <section v-if="shouldRenderContent" class="panel">
      <header class="panel-header">
        <div>
          <p class="eyebrow">Cooling</p>
          <h2>Fan Control</h2>
          <p class="panel-reading">
            {{ fanOptions.length }} fan{{ fanOptions.length === 1 ? '' : 's' }}
          </p>
        </div>
        <button class="ghost-button" type="button" @click="emit('close')">Close</button>
      </header>

      <div class="fan-list">
        <section
          v-for="fan in fanOptions"
          :key="fan.name"
          class="fan-section"
          :class="{ pending: fan.pending }"
          :style="{ '--fill': sliderFill(fan.name, fan.currentSpeed) }"
        >
          <div class="section-header">
            <div>
              <h3>{{ fan.label }}</h3>
            </div>
            <strong>{{ getSliderSpeed(fan.name, fan.currentSpeed) }}%</strong>
          </div>

          <div class="slider-shell">
            <input
              class="speed-slider"
              type="range"
              min="0"
              max="100"
              step="1"
              :disabled="store.motionCommandActive"
              :value="getSliderSpeed(fan.name, fan.currentSpeed)"
              @input="
                updateSliderSpeed(fan.name, Number(($event.target as HTMLInputElement).value))
              "
              @change="commitSliderSpeed(fan.name)"
            />
          </div>

          <div class="slider-marks" aria-hidden="true">
            <button
              v-for="mark in snapPoints"
              :key="mark"
              class="mark"
              :class="{
                'edge-start': mark === 0,
                'edge-end': mark === 100,
              }"
              type="button"
              :style="{ left: markPosition(mark) }"
              :disabled="store.motionCommandActive"
              @click="setMarkedSpeed(fan.name, mark)"
            >
              <span class="tick"></span>
              <span>{{ mark }}%</span>
            </button>
          </div>

          <p v-if="store.motionCommandActive" class="disabled-message">
            Unavailable while homing or leveling is running.
          </p>
        </section>
      </div>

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
  width: min(100%, 44rem);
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
.section-header,
.section-header strong {
  display: flex;
  align-items: center;
}

.panel-header,
.section-header {
  justify-content: space-between;
  gap: 0.85rem;
}

.eyebrow {
  margin: 0 0 0.2rem;
  color: #52f7d1;
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

h2,
h3,
.panel-reading,
.error-message {
  margin: 0;
}

h2 {
  font-size: 1.35rem;
}

h3 {
  font-size: 1.05rem;
}

.panel-reading,
.mark {
  color: #a9b2cf;
}

.panel-reading {
  margin-top: 0.35rem;
}

.ghost-button,
.mark {
  border: 0;
  border-radius: 999px;
  color: #f5f7ff;
  cursor: pointer;
}

.ghost-button {
  padding: 0.75rem 1rem;
  background: rgba(255, 255, 255, 0.08);
}

.fan-list {
  display: grid;
  gap: 1rem;
  margin-top: 1rem;
}

.fan-section {
  display: grid;
  gap: 0.85rem;
  padding: 1rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.25rem;
  background: rgba(14, 18, 29, 0.96);
}

.fan-section.pending {
  border-color: rgba(82, 247, 209, 0.4);
}

.section-header strong {
  color: #52f7d1;
  font-size: 1.1rem;
}

.slider-shell {
  position: relative;
  padding-inline: 0.625rem;
}

.speed-slider {
  width: 100%;
  margin: 0;
  appearance: none;
  background: transparent;
}

.speed-slider::-webkit-slider-runnable-track {
  height: 0.6rem;
  border-radius: 999px;
  background: linear-gradient(
    90deg,
    rgba(82, 247, 209, 0.9) 0%,
    rgba(82, 247, 209, 0.9) var(--fill),
    rgba(255, 255, 255, 0.1) var(--fill),
    rgba(255, 255, 255, 0.1) 100%
  );
}

.speed-slider::-moz-range-track {
  height: 0.6rem;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
}

.speed-slider::-moz-range-progress {
  height: 0.6rem;
  border-radius: 999px;
  background: rgba(82, 247, 209, 0.9);
}

.speed-slider::-webkit-slider-thumb {
  appearance: none;
  width: 1.25rem;
  height: 1.25rem;
  margin-top: -0.325rem;
  border: 0;
  border-radius: 50%;
  background: #f5fffd;
  box-shadow: 0 0 0 0.25rem rgba(82, 247, 209, 0.16);
}

.speed-slider::-moz-range-thumb {
  width: 1.25rem;
  height: 1.25rem;
  border: 0;
  border-radius: 50%;
  background: #f5fffd;
  box-shadow: 0 0 0 0.25rem rgba(82, 247, 209, 0.16);
}

.slider-marks {
  position: relative;
  height: 3.25rem;
  padding-inline: 0.625rem;
}

.mark {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
  display: grid;
  justify-items: center;
  gap: 0.4rem;
  padding: 0.15rem 0;
  background: transparent;
  white-space: nowrap;
  transition: color 140ms ease;
}

.mark.edge-start {
  transform: translateX(0);
}

.mark.edge-end {
  transform: translateX(-100%);
}

.mark:hover {
  color: #52f7d1;
  box-shadow: none;
}

.mark:focus-visible {
  outline: none;
  color: #52f7d1;
  box-shadow: none;
}

.mark:active {
  transform: translateX(-50%);
  box-shadow: none;
}

.tick {
  width: 0.18rem;
  height: 0.8rem;
  border-radius: 999px;
  background: rgba(82, 247, 209, 0.65);
}

.error-message {
  margin-top: 1rem;
  color: #ff7f91;
  font-size: 0.9rem;
}

.disabled-message {
  margin: 0;
  color: #a9b2cf;
  font-size: 0.86rem;
}

@media (max-width: 719px) {
  .panel {
    padding: 1rem;
    border-radius: 1.25rem;
    max-height: calc(100dvh - 3rem);
  }

  .slider-marks {
    padding-inline: 0.5rem;
  }

  .mark {
    font-size: 0.82rem;
  }
}

.mark.edge-start:active {
  transform: translateX(0);
}

.mark.edge-end:active {
  transform: translateX(-100%);
}
</style>
