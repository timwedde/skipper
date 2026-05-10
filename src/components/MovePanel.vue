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

const jogSteps = [0.1, 1, 10, 25, 50, 100]
const selectedStep = ref(10)
const activeJog = ref('')
const recentJog = ref('')
const shouldRenderContent = ref(props.open)
let recentJogTimer: number | null = null
let prewarmTimer: number | null = null

const position = computed(() => {
  const [x = 0, y = 0, z = 0] = store.status.toolhead?.position ?? []
  return { x, y, z }
})

watch(
  () => props.open,
  (open) => {
    if (!open) {
      selectedStep.value = 10
      return
    }

    shouldRenderContent.value = true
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

const moveDisabled = computed(() => !store.isFullyHomed || store.motionCommandActive)

function formatStep(step: number) {
  return Number.isInteger(step) ? `${step}` : step.toFixed(1)
}

function formatPosition(value: number) {
  return value.toFixed(1)
}

async function jog(key: string, axis: 'X' | 'Y' | 'Z', direction: 1 | -1) {
  clearRecentJog()
  activeJog.value = key

  try {
    await store.jogToolhead(axis, selectedStep.value * direction)
  } finally {
    activeJog.value = ''
    recentJog.value = key
    recentJogTimer = window.setTimeout(() => {
      recentJog.value = ''
      recentJogTimer = null
    }, 600)
  }
}

function clearRecentJog() {
  if (recentJogTimer !== null) {
    window.clearTimeout(recentJogTimer)
    recentJogTimer = null
  }

  recentJog.value = ''
}

onBeforeUnmount(() => {
  clearRecentJog()

  if (prewarmTimer !== null) {
    window.clearTimeout(prewarmTimer)
    prewarmTimer = null
  }
})
</script>

<template>
  <div v-show="open" class="backdrop" @click.self="emit('close')">
    <section v-if="shouldRenderContent" class="panel">
      <header class="panel-header">
        <div>
          <p class="eyebrow">Move</p>
          <h2>Jog Toolhead</h2>
          <p class="panel-reading">
            X {{ formatPosition(position.x) }} / Y {{ formatPosition(position.y) }} / Z
            {{ formatPosition(position.z) }}
          </p>
        </div>
        <button class="ghost-button" type="button" @click="emit('close')">Close</button>
      </header>

      <div class="step-row">
        <button
          v-for="step in jogSteps"
          :key="step"
          class="step-button"
          :class="{ selected: selectedStep === step }"
          type="button"
          :disabled="store.motionCommandActive"
          @click="selectedStep = step"
        >
          {{ formatStep(step) }} mm
        </button>
      </div>

      <div class="panel-grid">
        <section class="axis-card xy-card">
          <div class="axis-header">
            <h3>X / Y</h3>
          </div>

          <div class="xy-pad">
            <button
              class="jog-button front"
              :class="{ active: activeJog === 'front' || recentJog === 'front' }"
              type="button"
              :disabled="moveDisabled"
              @click="jog('front', 'Y', -1)"
            >
              Front
            </button>
            <button
              class="jog-button left"
              :class="{ active: activeJog === 'left' || recentJog === 'left' }"
              type="button"
              :disabled="moveDisabled"
              @click="jog('left', 'X', -1)"
            >
              Left
            </button>
            <div class="pad-center">XY</div>
            <button
              class="jog-button right"
              :class="{ active: activeJog === 'right' || recentJog === 'right' }"
              type="button"
              :disabled="moveDisabled"
              @click="jog('right', 'X', 1)"
            >
              Right
            </button>
            <button
              class="jog-button back"
              :class="{ active: activeJog === 'back' || recentJog === 'back' }"
              type="button"
              :disabled="moveDisabled"
              @click="jog('back', 'Y', 1)"
            >
              Back
            </button>
          </div>
        </section>

        <section class="axis-card z-card">
          <div class="axis-header">
            <h3>Z</h3>
          </div>

          <div class="z-stack">
            <button
              class="jog-button"
              :class="{ active: activeJog === 'up' || recentJog === 'up' }"
              type="button"
              :disabled="moveDisabled"
              @click="jog('up', 'Z', -1)"
            >
              Up
            </button>
            <button
              class="jog-button"
              :class="{ active: activeJog === 'down' || recentJog === 'down' }"
              type="button"
              :disabled="moveDisabled"
              @click="jog('down', 'Z', 1)"
            >
              Down
            </button>
          </div>
        </section>
      </div>

      <p v-if="store.motionCommandActive" class="disabled-message">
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
.axis-header,
.step-row,
.z-stack {
  display: flex;
  align-items: center;
}

.panel-header,
.axis-header {
  justify-content: space-between;
  gap: 0.85rem;
}

.eyebrow {
  margin: 0 0 0.2rem;
  color: #8c6cff;
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

h2,
h3,
.panel-reading,
.error-message,
.disabled-message {
  margin: 0;
}

h2 {
  font-size: 1.35rem;
}

h3 {
  font-size: 1.05rem;
}

.panel-reading,
.axis-header span,
.disabled-message {
  color: #a9b2cf;
}

.panel-reading {
  margin-top: 0.35rem;
}

.ghost-button,
.step-button,
.jog-button {
  border: 0;
  border-radius: 999px;
  color: #f5f7ff;
  cursor: pointer;
}

.ghost-button {
  padding: 0.75rem 1rem;
  background: rgba(255, 255, 255, 0.08);
}

.step-row {
  gap: 0.65rem;
  flex-wrap: wrap;
  margin-top: 1rem;
}

.step-button {
  padding: 0.7rem 0.95rem;
  background: rgba(255, 255, 255, 0.08);
}

.step-button.selected {
  background: rgba(140, 108, 255, 0.18);
  color: #b9a6ff;
  box-shadow: inset 0 0 0 1px rgba(140, 108, 255, 0.38);
}

.panel-grid {
  display: grid;
  gap: 1rem;
  margin-top: 1rem;
}

.axis-card {
  display: grid;
  grid-template-rows: auto 1fr;
  gap: 0.9rem;
  padding: 1rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.25rem;
  background: rgba(14, 18, 29, 0.96);
}

.axis-header {
  min-height: 1.6rem;
}

.xy-pad {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.65rem;
  align-items: stretch;
}

.front {
  grid-column: 2;
}

.left {
  grid-column: 1;
  grid-row: 2;
}

.pad-center {
  grid-column: 2;
  grid-row: 2;
  display: grid;
  place-items: center;
  min-height: 3.6rem;
  border-radius: 1.1rem;
  background: rgba(255, 255, 255, 0.04);
  color: #6f7a99;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.right {
  grid-column: 3;
  grid-row: 2;
}

.back {
  grid-column: 2;
  grid-row: 3;
}

.jog-button {
  min-height: 3.6rem;
  padding: 0.85rem;
  background: linear-gradient(180deg, rgba(43, 33, 79, 0.95), rgba(25, 20, 45, 0.98));
  box-shadow: inset 0 0 0 1px rgba(140, 108, 255, 0.16);
  font-weight: 700;
}

.jog-button:hover {
  box-shadow: inset 0 0 0 1px rgba(140, 108, 255, 0.3);
}

.jog-button.active {
  background:
    linear-gradient(
      120deg,
      rgba(140, 108, 255, 0.42),
      rgba(114, 84, 233, 0.2),
      rgba(140, 108, 255, 0.42)
    ),
    linear-gradient(180deg, rgba(43, 33, 79, 0.95), rgba(25, 20, 45, 0.98));
  background-size:
    220% 220%,
    100% 100%;
  box-shadow:
    inset 0 0 0 1px rgba(140, 108, 255, 0.3),
    0 0 0 1px rgba(140, 108, 255, 0.24),
    0 0 24px rgba(140, 108, 255, 0.18);
  animation: jog-button-running 1.2s linear infinite;
}

.jog-button:disabled,
.step-button:disabled,
.ghost-button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.z-stack {
  gap: 0.65rem;
  flex-direction: column;
  justify-content: stretch;
}

.z-stack .jog-button {
  width: 100%;
  flex: 1;
}

.disabled-message,
.error-message {
  margin-top: 1rem;
}

.error-message {
  color: #ff8495;
}

@keyframes jog-button-running {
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
  .panel-grid {
    grid-template-columns: minmax(0, 1.6fr) minmax(12rem, 1fr);
  }
}
</style>
