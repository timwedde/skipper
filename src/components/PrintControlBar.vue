<script setup lang="ts">
defineProps<{
  isPrinting: boolean
  isPaused: boolean
  isQueueStarting: boolean
  canPause: boolean
  canResume: boolean
  canCancel: boolean
  commandError: string
}>()

const emit = defineEmits<{
  pause: []
  resume: []
  cancel: []
}>()
</script>

<template>
  <section class="print-controls">
    <header class="print-controls-header">
      <div>
        <p class="eyebrow">Print Controls</p>
        <h2>Current job</h2>
      </div>
      <p class="status-copy">
        {{
          isPaused
            ? 'Paused. Resume the current job or stop it.'
            : isQueueStarting
              ? 'Moonraker is loading the selected job.'
              : 'Printing in progress.'
        }}
      </p>
    </header>

    <div class="action-row">
      <button
        v-if="isPaused"
        class="primary-button"
        type="button"
        :disabled="!canResume"
        @click="emit('resume')"
      >
        {{ canResume ? 'Resume' : 'Resuming…' }}
      </button>
      <button
        v-else
        class="primary-button"
        type="button"
        :disabled="!canPause"
        @click="emit('pause')"
      >
        {{ isQueueStarting ? 'Starting…' : canPause ? 'Pause' : 'Pausing…' }}
      </button>

      <button class="danger-button" type="button" :disabled="!canCancel" @click="emit('cancel')">
        {{ canCancel ? 'Stop' : 'Stopping…' }}
      </button>
    </div>

    <p v-if="commandError" class="error-message">{{ commandError }}</p>
  </section>
</template>

<style scoped>
.print-controls {
  padding: 1.1rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(18, 23, 37, 0.96), rgba(10, 13, 22, 0.98));
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.22);
}

.print-controls-header,
.action-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.eyebrow {
  margin: 0 0 0.2rem;
  color: #56f07d;
  font-size: 0.82rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

h2,
.status-copy,
.error-message {
  margin: 0;
}

h2 {
  font-size: 1.2rem;
}

.status-copy {
  max-width: 22rem;
  color: #a6b0cc;
  text-align: right;
  line-height: 1.5;
}

.action-row {
  margin-top: 1rem;
}

.primary-button,
.danger-button {
  flex: 1;
  border: 0;
  border-radius: 999px;
  padding: 0.9rem 1.1rem;
  color: #f5f7ff;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.primary-button {
  background: linear-gradient(135deg, #1fce72, #10975f);
  color: #04150d;
}

.danger-button {
  background: linear-gradient(135deg, #ff7f7f, #f45b5b);
  color: #260708;
}

.primary-button:disabled,
.danger-button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.error-message {
  margin-top: 0.85rem;
  color: #ff8495;
}

@media (max-width: 720px) {
  .print-controls-header,
  .action-row {
    align-items: stretch;
  }

  .print-controls {
    padding: 0.95rem;
    border-radius: 1.25rem;
  }

  .print-controls-header {
    flex-direction: column;
  }

  .status-copy {
    max-width: none;
    text-align: left;
    font-size: 0.95rem;
  }

  .action-row {
    gap: 0.75rem;
  }

  .primary-button,
  .danger-button {
    padding: 0.78rem 0.9rem;
    font-size: 0.95rem;
  }
}
</style>
