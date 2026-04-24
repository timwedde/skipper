<script setup lang="ts">
import { computed } from 'vue'

import { usePrinterStore } from '../stores/printer'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
  confirmed: []
}>()

const store = usePrinterStore()
const shutdownBusy = computed(() => store.activeCommands.includes('shutdown'))

async function confirmShutdown() {
  try {
    await store.shutdownMachine()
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
          <p class="eyebrow">Shutdown</p>
          <h2>Power Off Machine</h2>
        </div>
        <button class="ghost-button" type="button" :disabled="shutdownBusy" @click="emit('close')">
          Cancel
        </button>
      </header>

      <p class="message">
        This will shut down the entire machine, including the host running Moonraker. Make sure any
        active print is already stopped.
      </p>

      <div class="action-row">
        <button class="ghost-button" type="button" :disabled="shutdownBusy" @click="emit('close')">
          Keep Running
        </button>
        <button
          class="danger-button"
          type="button"
          :disabled="shutdownBusy"
          @click="confirmShutdown"
        >
          Shutdown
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
.danger-button {
  border: 0;
  border-radius: 999px;
  color: #f5f7ff;
  cursor: pointer;
  padding: 0.8rem 1.05rem;
}

.ghost-button {
  background: rgba(255, 255, 255, 0.08);
}

.danger-button {
  background: linear-gradient(180deg, rgba(148, 41, 57, 0.98), rgba(111, 24, 38, 0.98));
  box-shadow: inset 0 0 0 1px rgba(255, 130, 152, 0.18);
  font-weight: 700;
}

.ghost-button:disabled,
.danger-button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.error-message {
  margin-top: 1rem;
  color: #ff8495;
}
</style>
