<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { usePrinterStore } from '../stores/printer'

const props = defineProps<{
  open: boolean
  heater: 'extruder' | 'heater_bed' | null
}>()

const emit = defineEmits<{
  close: []
}>()

const store = usePrinterStore()

const manualTarget = ref(0)
const selectedPreset = ref<number | null>(null)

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

    manualTarget.value = config.value.target
    selectedPreset.value =
      config.value.target > 0 && config.value.presets.includes(config.value.target)
        ? config.value.target
        : null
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
  selectedPreset.value = target > 0 ? target : null
  await applyTarget(target)
}

async function applyManualTarget() {
  selectedPreset.value = null
  await applyTarget(manualTarget.value)
}
</script>

<template>
  <div v-if="open" class="backdrop" @click.self="emit('close')">
    <section class="panel">
      <header class="panel-header">
        <div>
          <p class="eyebrow">Heat</p>
          <h2>{{ config.title }}</h2>
        </div>
        <button class="ghost-button" type="button" @click="emit('close')">Close</button>
      </header>

      <article class="heater-card" :style="{ '--accent': config.accent }">
        <div class="card-heading">
          <strong>{{ config.title }}</strong>
          <span>{{ config.current }} / {{ config.target }}°C</span>
        </div>

        <div class="preset-row">
          <button
            v-for="preset in config.presets"
            :key="preset"
            class="preset"
            :class="{ selected: selectedPreset === preset }"
            type="button"
            :disabled="store.commandBusy"
            @click="applyPreset(preset)"
          >
            {{ preset }}°
          </button>
        </div>

        <div class="manual-row">
          <input v-model.number="manualTarget" type="number" min="0" :max="config.max" step="5" />
          <button class="apply-button" type="button" :disabled="store.commandBusy" @click="applyManualTarget">
            Apply
          </button>
        </div>
      </article>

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
  align-items: end;
  padding: 1rem;
  background: rgba(2, 4, 10, 0.72);
}

.panel {
  width: min(100%, 28rem);
  margin: 0 auto;
  padding: 1.25rem;
  border: 1px solid rgba(122, 140, 180, 0.22);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(19, 24, 38, 0.98), rgba(10, 13, 22, 0.98));
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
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

.heater-card {
  display: grid;
  gap: 0.85rem;
  margin-top: 1rem;
  padding: 1rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.25rem;
  background: rgba(14, 18, 29, 0.96);
}

.heater-card strong {
  color: var(--accent);
}

.card-heading span {
  color: #a9b2cf;
}

.preset-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.65rem;
}

.preset {
  padding: 0.75rem 0.5rem;
  background: rgba(255, 255, 255, 0.08);
}

.preset.selected {
  background: color-mix(in srgb, var(--accent) 22%, rgba(255, 255, 255, 0.08));
  color: var(--accent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 65%, transparent);
}

.manual-row input {
  width: 100%;
  padding: 0.85rem 0.95rem;
  border: 1px solid rgba(122, 140, 180, 0.16);
  border-radius: 0.95rem;
  background: rgba(255, 255, 255, 0.05);
  color: #f5f7ff;
}

.apply-button {
  padding: 0.85rem 1.15rem;
  background: linear-gradient(135deg, #ffb15e, #ff8b43);
  color: #1d0d00;
  font-weight: 700;
}

.error-message {
  margin: 1rem 0 0;
  color: #ff7f91;
  font-size: 0.9rem;
}

@media (min-width: 720px) {
  .backdrop {
    align-items: center;
  }
}
</style>
