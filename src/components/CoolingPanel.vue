<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import { usePrinterStore } from '../stores/printer'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const store = usePrinterStore()

const FAN_SYNC_DEBOUNCE_MS = 275
const snapPoints = [0, 25, 50, 75, 100]
const sliderSpeeds = ref<Record<string, number>>({})
const pendingFanSpeeds = ref<Record<string, number>>({})
const thumbRadiusRem = 0.625
const fanSyncTimers = new Map<string, number>()

const fanOptions = computed(() =>
  store.controllableFans.map((fanName) => ({
    name: fanName,
    label:
      fanName === 'fan' ? 'Part Cooling' : fanName.replace('fan_generic ', '').replaceAll('_', ' '),
    currentSpeed: Math.round((store.getFanStatus(fanName)?.speed ?? 0) * 100),
  })),
)

watch(
  () => [props.open, fanOptions.value.map((fan) => `${fan.name}:${fan.currentSpeed}`).join('|')],
  ([open]) => {
    if (!open) {
      clearFanSyncTimers()
      sliderSpeeds.value = {}
      pendingFanSpeeds.value = {}
      return
    }

    const nextPendingFanSpeeds = { ...pendingFanSpeeds.value }

    for (const fan of fanOptions.value) {
      const expectedSpeed = nextPendingFanSpeeds[fan.name]

      if (expectedSpeed !== undefined) {
        clearFanSyncTimer(fan.name)

        if (fan.currentSpeed === expectedSpeed) {
          delete nextPendingFanSpeeds[fan.name]
        } else if (fan.currentSpeed === 100 && expectedSpeed !== 100) {
          continue
        } else {
          delete nextPendingFanSpeeds[fan.name]
        }

        setSliderSpeed(fan.name, fan.currentSpeed)
        continue
      }

      const currentSliderSpeed = sliderSpeeds.value[fan.name]
      if (currentSliderSpeed === undefined) {
        clearFanSyncTimer(fan.name)
        setSliderSpeed(fan.name, fan.currentSpeed)
        continue
      }

      if (currentSliderSpeed === fan.currentSpeed) {
        clearFanSyncTimer(fan.name)
        continue
      }

      queueSliderSpeedSync(fan.name, fan.currentSpeed)
    }

    pendingFanSpeeds.value = nextPendingFanSpeeds
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  clearFanSyncTimers()
})

function getSliderSpeed(fanName: string) {
  return sliderSpeeds.value[fanName] ?? 0
}

function setSliderSpeed(fanName: string, speedPercent: number) {
  sliderSpeeds.value = {
    ...sliderSpeeds.value,
    [fanName]: speedPercent,
  }
}

function clearFanSyncTimer(fanName: string) {
  const timer = fanSyncTimers.get(fanName)
  if (timer === undefined) {
    return
  }

  window.clearTimeout(timer)
  fanSyncTimers.delete(fanName)
}

function clearFanSyncTimers() {
  for (const timer of fanSyncTimers.values()) {
    window.clearTimeout(timer)
  }

  fanSyncTimers.clear()
}

function queueSliderSpeedSync(fanName: string, speedPercent: number) {
  clearFanSyncTimer(fanName)
  const timer = window.setTimeout(() => {
    setSliderSpeed(fanName, speedPercent)
    fanSyncTimers.delete(fanName)
  }, FAN_SYNC_DEBOUNCE_MS)
  fanSyncTimers.set(fanName, timer)
}

function updateSliderSpeed(fanName: string, rawValue: number) {
  const clampedSpeed = Math.min(Math.max(Math.round(rawValue), 0), 100)
  clearFanSyncTimer(fanName)
  setSliderSpeed(fanName, clampedSpeed)
}

async function commitSliderSpeed(fanName: string) {
  const nextSpeed = getSliderSpeed(fanName)
  clearFanSyncTimer(fanName)
  setSliderSpeed(fanName, nextSpeed)
  pendingFanSpeeds.value = {
    ...pendingFanSpeeds.value,
    [fanName]: nextSpeed,
  }
  await store.setFanSpeed(fanName, nextSpeed)
}

async function setMarkedSpeed(fanName: string, speedPercent: number) {
  clearFanSyncTimer(fanName)
  setSliderSpeed(fanName, speedPercent)
  pendingFanSpeeds.value = {
    ...pendingFanSpeeds.value,
    [fanName]: speedPercent,
  }
  await store.setFanSpeed(fanName, speedPercent)
}

function sliderFill(fanName: string) {
  return `${getSliderSpeed(fanName)}%`
}

function markPosition(mark: number) {
  return `calc(${thumbRadiusRem}rem + (100% - ${thumbRadiusRem * 2}rem) * ${mark / 100})`
}
</script>

<template>
  <div v-if="open" class="backdrop" @click.self="emit('close')">
    <section class="panel">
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
          :style="{ '--fill': sliderFill(fan.name) }"
        >
          <div class="section-header">
            <div>
              <h3>{{ fan.label }}</h3>
            </div>
            <strong>{{ getSliderSpeed(fan.name) }}%</strong>
          </div>

          <div class="slider-shell">
            <input
              class="speed-slider"
              type="range"
              min="0"
              max="100"
              step="1"
              :disabled="store.activeCommands.includes('fans') || store.motionCommandActive"
              :value="getSliderSpeed(fan.name)"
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
              :disabled="store.activeCommands.includes('fans') || store.motionCommandActive"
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
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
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
