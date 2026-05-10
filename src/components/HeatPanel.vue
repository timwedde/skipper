<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { usePrinterStore } from '../stores/printer'

const props = defineProps<{
  open: boolean
  heater: 'extruder' | 'heater_bed' | null
  disabled?: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const store = usePrinterStore()

const manualTarget = ref(0)
const selectedValue = ref<string | number | null>(null)
const customInputOpen = ref(false)
const customInput = ref<HTMLInputElement | null>(null)
const shouldRenderContent = ref(props.open)
let prewarmTimer: number | null = null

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

const config = computed(() => {
  if (props.heater === 'heater_bed') {
    return {
      title: 'Heated Bed',
      accent: '#50aaff',
      presets: [0, 50, 60, 70, 80],
      max: 150,
      current: Math.round(store.status.heater_bed?.temperature ?? 0),
      target: Math.round(store.status.heater_bed?.target ?? 0),
    }
  }

  return {
    title: 'Extruder',
    accent: '#ff6b74',
    presets: [0, 180, 200, 220, 240],
    max: 350,
    current: Math.round(store.status.extruder?.temperature ?? 0),
    target: Math.round(store.status.extruder?.target ?? 0),
  }
})

watch(
  () => [props.open, props.heater],
  ([open]) => {
    if (!open || !props.heater) {
      return
    }

    shouldRenderContent.value = true
    manualTarget.value = config.value.target
    customInputOpen.value = false

    if (config.value.presets.includes(config.value.target)) {
      selectedValue.value = config.value.target
      return
    }

    selectedValue.value = config.value.target > 0 ? 'custom' : null
  },
)

async function applyTarget(target: number) {
  if (props.heater === 'heater_bed') {
    await store.setBedTemperature(target)
    return
  }

  await store.setExtruderTemperature(target)
}

async function applyPreset(target: number) {
  selectedValue.value = target
  customInputOpen.value = false
  await applyTarget(target)
}

async function applyManualTarget() {
  const nextTarget = Math.max(Math.round(manualTarget.value), 0)
  manualTarget.value = nextTarget
  selectedValue.value = config.value.presets.includes(nextTarget) ? nextTarget : 'custom'
  customInputOpen.value = false
  await applyTarget(manualTarget.value)
}

function openCustomInput() {
  selectedValue.value = 'custom'
  customInputOpen.value = true
  if (manualTarget.value <= 0) {
    manualTarget.value =
      config.value.target > 0 ? config.value.target : (config.value.presets.at(1) ?? 0)
  }

  void nextTick(() => {
    customInput.value?.focus()
    customInput.value?.select()
  })
}

const customLabel = computed(() => {
  if (selectedValue.value !== 'custom' || manualTarget.value <= 0) {
    return 'Custom'
  }

  return `Custom (${Math.round(manualTarget.value)}°)`
})
</script>

<template>
  <div v-show="open" class="backdrop" @click.self="emit('close')">
    <section v-if="shouldRenderContent" class="panel">
      <header class="panel-header">
        <div>
          <p class="eyebrow">Heat</p>
          <h2>{{ config.title }}</h2>
          <p class="panel-reading">{{ config.current }} / {{ config.target }}°C</p>
        </div>
        <button class="ghost-button" type="button" @click="emit('close')">Close</button>
      </header>

      <div class="preset-row" :style="{ '--accent': config.accent }">
        <button
          v-for="preset in config.presets"
          :key="preset"
          class="preset"
          :class="{ selected: selectedValue === preset }"
          type="button"
          :disabled="store.commandBusy || props.disabled"
          @click="applyPreset(preset)"
        >
          {{ preset }}°
        </button>

        <button
          class="preset"
          :class="{ selected: selectedValue === 'custom', custom: true }"
          type="button"
          :disabled="store.commandBusy || props.disabled"
          @click="openCustomInput"
        >
          {{ customLabel }}
        </button>
      </div>

      <div v-if="customInputOpen" class="manual-row">
        <input
          ref="customInput"
          v-model.number="manualTarget"
          type="number"
          min="0"
          :max="config.max"
          step="5"
          :disabled="store.commandBusy || props.disabled"
          @keydown.enter.prevent="applyManualTarget"
        />
        <button
          class="apply-button"
          type="button"
          :disabled="store.commandBusy || props.disabled"
          @click="applyManualTarget"
        >
          Apply
        </button>
      </div>

      <p v-if="props.disabled" class="disabled-message">
        Unavailable while homing or leveling is running.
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
.card-heading,
.manual-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.85rem;
}

.eyebrow {
  margin: 0 0 0.2rem;
  color: #ff9d54;
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

h2 {
  margin: 0;
  font-size: 1.35rem;
}

.panel-reading {
  margin: 0.35rem 0 0;
  color: #a9b2cf;
}

.ghost-button,
.preset,
.apply-button,
.danger-button {
  border: 0;
  border-radius: 999px;
  color: #f5f7ff;
  cursor: pointer;
}

.ghost-button {
  padding: 0.75rem 1rem;
  background: rgba(255, 255, 255, 0.08);
}

.preset-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.65rem;
  margin-top: 1rem;
}

.preset {
  min-width: 0;
  padding: 0.75rem 0.5rem;
  background: rgba(255, 255, 255, 0.08);
  white-space: nowrap;
  font-size: 0.95rem;
}

.preset.selected {
  background: color-mix(in srgb, var(--accent) 22%, rgba(255, 255, 255, 0.08));
  color: var(--accent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 65%, transparent);
}

.preset.custom {
  justify-self: stretch;
  font-size: 0.86rem;
}

.manual-row input {
  width: 100%;
  min-width: 0;
  padding: 0.85rem 0.95rem;
  border: 1px solid rgba(122, 140, 180, 0.16);
  border-radius: 0.95rem;
  background: rgba(255, 255, 255, 0.05);
  color: #f5f7ff;
}

.manual-row {
  margin-top: 0.9rem;
}

.apply-button {
  padding: 0.85rem 1.15rem;
  background: linear-gradient(135deg, #ffb15e, #ff8b43);
  color: #1d0d00;
  font-weight: 700;
  flex-shrink: 0;
}

.error-message {
  margin: 1rem 0 0;
  color: #ff7f91;
  font-size: 0.9rem;
}

.disabled-message {
  margin: 1rem 0 0;
  color: #a9b2cf;
  font-size: 0.9rem;
}

@media (max-width: 719px) {
  .backdrop {
    place-items: center;
  }

  .panel {
    padding: 1rem;
    border-radius: 1.25rem;
    max-height: calc(100dvh - 3rem);
  }

  .preset-row {
    gap: 0.55rem;
  }

  .preset {
    padding: 0.72rem 0.35rem;
    font-size: 0.88rem;
  }

  .preset.custom {
    font-size: 0.8rem;
  }
}
</style>
