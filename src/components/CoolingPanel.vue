<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'

import { usePrinterStore } from '../stores/printer'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const store = usePrinterStore()

const presets = [0, 25, 50, 75, 100]
const manualSpeed = ref(0)
const selectedValue = ref<string | number | null>(null)
const customInputOpen = ref(false)
const customInput = ref<HTMLInputElement | null>(null)
const activeFan = ref('fan')

const fanOptions = computed(() =>
  store.controllableFans.map((fanName) => ({
    name: fanName,
    label: fanName === 'fan' ? 'Part Cooling' : fanName.replace('fan_generic ', '').replaceAll('_', ' '),
  })),
)

const currentFanStatus = computed(() => store.getFanStatus(activeFan.value))
const currentSpeed = computed(() => Math.round((currentFanStatus.value?.speed ?? 0) * 100))

watch(
  () => [props.open, activeFan.value, fanOptions.value.map((fan) => fan.name).join('|')],
  ([open]) => {
    if (!open) {
      return
    }

    if (!fanOptions.value.some((fan) => fan.name === activeFan.value)) {
      activeFan.value = fanOptions.value[0]?.name ?? 'fan'
    }

    manualSpeed.value = currentSpeed.value
    customInputOpen.value = false
    selectedValue.value = presets.includes(currentSpeed.value)
      ? currentSpeed.value
      : currentSpeed.value > 0
        ? 'custom'
        : null
  },
)

async function applySpeed(speedPercent: number) {
  await store.setFanSpeed(activeFan.value, speedPercent)
}

async function applyPreset(speedPercent: number) {
  selectedValue.value = speedPercent
  customInputOpen.value = false
  await applySpeed(speedPercent)
}

async function applyManualSpeed() {
  const nextSpeed = Math.min(Math.max(Math.round(manualSpeed.value), 0), 100)
  manualSpeed.value = nextSpeed
  selectedValue.value = presets.includes(nextSpeed) ? nextSpeed : 'custom'
  customInputOpen.value = false
  await applySpeed(nextSpeed)
}

function openCustomInput() {
  selectedValue.value = 'custom'
  customInputOpen.value = true
  if (manualSpeed.value <= 0) {
    manualSpeed.value = currentSpeed.value > 0 ? currentSpeed.value : 50
  }

  void nextTick(() => {
    customInput.value?.focus()
    customInput.value?.select()
  })
}

const customLabel = computed(() => {
  if (selectedValue.value !== 'custom' || manualSpeed.value <= 0) {
    return 'Custom'
  }

  return `Custom (${Math.round(manualSpeed.value)}%)`
})
</script>

<template>
  <div v-if="open" class="backdrop" @click.self="emit('close')">
    <section class="panel">
      <header class="panel-header">
        <div>
          <p class="eyebrow">Cooling</p>
          <h2>{{ fanOptions.find((fan) => fan.name === activeFan)?.label ?? 'Cooling Fan' }}</h2>
          <p class="panel-reading">{{ currentSpeed }}%</p>
        </div>
        <button class="ghost-button" type="button" @click="emit('close')">Close</button>
      </header>

      <div v-if="fanOptions.length > 1" class="fan-selector-row">
        <button
          v-for="fan in fanOptions"
          :key="fan.name"
          class="fan-selector"
          :class="{ selected: activeFan === fan.name }"
          type="button"
          @click="activeFan = fan.name"
        >
          {{ fan.label }}
        </button>
      </div>

      <div class="preset-row">
        <button
          v-for="preset in presets"
          :key="preset"
          class="preset"
          :class="{ selected: selectedValue === preset }"
          type="button"
          :disabled="store.commandBusy"
          @click="applyPreset(preset)"
        >
          {{ preset }}%
        </button>

        <button
          class="preset"
          :class="{ selected: selectedValue === 'custom', custom: true }"
          type="button"
          :disabled="store.commandBusy"
          @click="openCustomInput"
        >
          {{ customLabel }}
        </button>
      </div>

      <div v-if="customInputOpen" class="manual-row">
        <input
          ref="customInput"
          v-model.number="manualSpeed"
          type="number"
          min="0"
          max="100"
          step="5"
          @keydown.enter.prevent="applyManualSpeed"
        />
        <button class="apply-button" type="button" :disabled="store.commandBusy" @click="applyManualSpeed">
          Apply
        </button>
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
.manual-row {
  display: flex;
  align-items: center;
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
.apply-button {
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

.fan-selector-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
  margin-top: 1rem;
}

.fan-selector {
  padding: 0.7rem 0.95rem;
  border: 0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  color: #f5f7ff;
  cursor: pointer;
}

.fan-selector.selected {
  background: rgba(82, 247, 209, 0.16);
  color: #52f7d1;
  box-shadow: inset 0 0 0 1px rgba(82, 247, 209, 0.55);
}

.preset {
  min-width: 0;
  padding: 0.75rem 0.5rem;
  background: rgba(255, 255, 255, 0.08);
  white-space: nowrap;
  font-size: 0.95rem;
}

.preset.selected {
  background: rgba(82, 247, 209, 0.16);
  color: #52f7d1;
  box-shadow: inset 0 0 0 1px rgba(82, 247, 209, 0.55);
}

.preset.custom {
  justify-self: stretch;
  font-size: 0.86rem;
}

.manual-row {
  margin-top: 0.9rem;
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

.apply-button {
  padding: 0.85rem 1.15rem;
  background: linear-gradient(135deg, #74ffe5, #42d6bf);
  color: #08201c;
  font-weight: 700;
  flex-shrink: 0;
}

.error-message {
  margin: 1rem 0 0;
  color: #ff7f91;
  font-size: 0.9rem;
}

@media (max-width: 719px) {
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
