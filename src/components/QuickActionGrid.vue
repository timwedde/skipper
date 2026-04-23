<script setup lang="ts">
defineProps<{
  hasFan: boolean
  commandBusy: boolean
  activeCommand: string
  isFullyHomed: boolean
}>()

const emit = defineEmits<{
  action: [action: string]
}>()

const baseActions = [
  { title: 'Move', hint: 'Jog axes soon', accent: '#8c6cff' },
  { title: 'Extrude', hint: 'Load / unload', accent: '#54d9ff' },
  { title: 'Macros', hint: 'Custom actions', accent: '#5df3d2' },
  { title: 'Console', hint: 'Read-only next', accent: '#e38cff' },
]

const machineActions = [
  { title: 'Home', action: 'home' },
  { title: 'Z-Tilt', action: 'z-tilt' },
  { title: 'Motors Off', action: 'motors-off' },
]
</script>

<template>
  <section class="grid">
    <article class="action-card machine-card">
      <span class="accent" style="background: #ffd04d"></span>
      <strong>Machine</strong>
      <div class="machine-grid">
        <button
          v-for="action in machineActions"
          :key="action.action"
          class="machine-button"
          :class="{
            active: activeCommand === action.action,
            homed: action.action === 'home' && isFullyHomed,
          }"
          type="button"
          :disabled="commandBusy"
          @click="emit('action', action.action)"
        >
          {{ action.title }}
        </button>
        <div class="machine-spacer"></div>
      </div>
    </article>

    <article v-for="action in baseActions" :key="action.title" class="action-card">
      <span class="accent" :style="{ background: action.accent }"></span>
      <strong>{{ action.title }}</strong>
      <p>{{ action.hint }}</p>
      <small>Coming soon</small>
    </article>

    <button
      class="action-card button-card"
      :class="{ disabled: !hasFan, active: activeCommand === 'fans' }"
      type="button"
      :disabled="!hasFan || commandBusy"
      @click="emit('action', 'fans')"
    >
      <span class="accent" style="background: #52f7d1"></span>
      <strong>Fans</strong>
      <p>Cooling and chamber</p>
      <small>{{ hasFan ? 'Available now' : 'No controllable fan detected' }}</small>
    </button>
  </section>
</template>

<style scoped>
.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.9rem;
}

.action-card {
  display: grid;
  gap: 0.45rem;
  min-height: 8.9rem;
  padding: 1rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.35rem;
  background: linear-gradient(180deg, rgba(18, 23, 37, 0.96), rgba(11, 15, 25, 0.96));
}

.machine-card {
  align-content: start;
}

.machine-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.55rem;
  margin-top: 0.15rem;
}

.machine-button,
.machine-spacer {
  min-height: 3rem;
  border-radius: 1rem;
}

.machine-button {
  border: 1px solid rgba(112, 130, 168, 0.16);
  background: rgba(255, 255, 255, 0.05);
  color: #f5f7ff;
  cursor: pointer;
  padding: 0.7rem;
  font-weight: 600;
}

.machine-button:hover {
  border-color: rgba(112, 130, 168, 0.28);
}

.machine-button:disabled {
  cursor: default;
}

.machine-button.active {
  border-color: rgba(112, 130, 168, 0.42);
  background: linear-gradient(180deg, rgba(27, 34, 54, 0.98), rgba(14, 18, 29, 0.98));
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.05);
}

.machine-button.homed {
  border-color: rgba(255, 208, 77, 0.65);
  box-shadow: inset 0 0 0 1px rgba(255, 208, 77, 0.18);
}

.machine-spacer {
  background: transparent;
}

.button-card {
  text-align: left;
  color: #f5f7ff;
  cursor: pointer;
}

.button-card:hover {
  border-color: rgba(112, 130, 168, 0.28);
}

.button-card.active {
  border-color: rgba(112, 130, 168, 0.42);
  background: linear-gradient(180deg, rgba(27, 34, 54, 0.98), rgba(14, 18, 29, 0.98));
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.05);
}

.button-card.disabled {
  opacity: 0.55;
  cursor: default;
}

.accent {
  width: 2.4rem;
  height: 0.35rem;
  border-radius: 999px;
}

.action-card strong {
  font-size: 1.05rem;
}

.action-card p,
.action-card small {
  margin: 0;
}

.action-card p {
  color: #a1abca;
}

.action-card small {
  margin-top: auto;
  color: #6e7997;
}

@media (min-width: 720px) {
  .grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
