<script setup lang="ts">
import { computed } from 'vue'

import { usePrinterStore } from '../stores/printer'

defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
  confirmed: []
}>()

const store = usePrinterStore()
const cancelBusy = computed(() => store.activeCommands.includes('print-cancel'))
const hardStopBusy = computed(() => store.activeCommands.includes('print-hard-stop'))
const panelBusy = computed(() => cancelBusy.value || hardStopBusy.value)

async function confirmCancel() {
  try {
    await store.cancelPrint()
    emit('confirmed')
    emit('close')
  } catch {
    return
  }
}

async function confirmEmergencyStop() {
  try {
    await store.emergencyStopPrint()
    emit('confirmed')
    emit('close')
  } catch {
    return
  }
}
</script>

<template>
  <div v-if="open" class="backdrop" @click.self="emit('close')">
    <section class="panel">
      <header class="panel-header">
        <div>
          <p class="eyebrow">Stop Print</p>
          <h2>Cancel current job</h2>
        </div>
        <button class="ghost-button" type="button" :disabled="panelBusy" @click="emit('close')">
          Keep Printing
        </button>
      </header>

      <p class="message">
        Stop requests a normal cancel. If the printer is stuck in queue load or pre-heat, use
        Emergency Stop to immediately halt Klippy instead.
      </p>

      <p v-if="store.isQueueStarting" class="warning-copy">
        Normal stop may not resolve until Klipper finishes the current blocking load or heat wait.
        If the printer is still heating, it can remain in `loading` until the target is reached.
      </p>

      <div class="action-row">
        <button class="ghost-button" type="button" :disabled="panelBusy" @click="emit('close')">
          Back
        </button>
        <button class="danger-button" type="button" :disabled="panelBusy" @click="confirmCancel">
          {{ cancelBusy ? 'Stopping…' : 'Stop Print' }}
        </button>
      </div>

      <button
        class="hard-stop-button"
        type="button"
        :disabled="panelBusy || !store.canEmergencyStopPrint"
        @click="confirmEmergencyStop"
      >
        {{ hardStopBusy ? 'Emergency Stopping…' : 'Emergency Stop' }}
      </button>

      <p class="warning-copy">
        Emergency Stop forces Klippy into `shutdown`. Recovery requires a restart before printing
        again.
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
  width: min(100%, 30rem);
  margin: 0 auto;
  padding: 1.25rem;
  border: 1px solid rgba(122, 140, 180, 0.22);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(19, 24, 38, 0.98), rgba(10, 13, 22, 0.98));
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
}

.panel-header,
.action-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.85rem;
}

.eyebrow {
  margin: 0 0 0.2rem;
  color: #ff6f7d;
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

h2,
.message,
.error-message {
  margin: 0;
}

h2 {
  font-size: 1.35rem;
}

.message {
  margin-top: 1rem;
  color: #a9b2cf;
  line-height: 1.5;
}

.action-row {
  margin-top: 1rem;
}

.ghost-button,
.danger-button,
.hard-stop-button {
  border: 0;
  border-radius: 999px;
  color: #f5f7ff;
  cursor: pointer;
  padding: 0.8rem 1.05rem;
  font: inherit;
}

.ghost-button {
  background: rgba(255, 255, 255, 0.08);
}

.danger-button {
  background: linear-gradient(180deg, rgba(148, 41, 57, 0.98), rgba(111, 24, 38, 0.98));
  box-shadow: inset 0 0 0 1px rgba(255, 130, 152, 0.18);
  font-weight: 700;
}

.hard-stop-button {
  width: 100%;
  margin-top: 0.85rem;
  background: linear-gradient(180deg, rgba(112, 24, 39, 0.98), rgba(84, 14, 28, 0.98));
  box-shadow: inset 0 0 0 1px rgba(255, 130, 152, 0.22);
  font-weight: 700;
}

.ghost-button:disabled,
.danger-button:disabled,
.hard-stop-button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.warning-copy,
.error-message {
  margin-top: 1rem;
}

.warning-copy {
  color: #ffb2bd;
  line-height: 1.5;
}

.error-message {
  color: #ff8495;
}
</style>
