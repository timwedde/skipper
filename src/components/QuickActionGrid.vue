<script setup lang="ts">
import { computed } from 'vue'

const emit = defineEmits<{
  action: [action: string]
}>()

const baseActions = [
  {
    title: 'Move',
    action: 'move',
    hint: 'Jog axes',
    accent: '#8c6cff',
    available: true,
    requiresHomed: true,
  },
  {
    title: 'Extrude',
    action: 'extrude',
    hint: 'Load / Unload Filament',
    accent: '#54d9ff',
    available: true,
  },
]

const machineActions = [
  { title: 'Home', action: 'home', requiresHomed: false },
  { title: 'Z-Tilt', action: 'z-tilt', requiresHomed: true },
  { title: 'Motors Off', action: 'motors-off', requiresHomed: false },
  { title: 'Shutdown', action: 'shutdown', requiresHomed: false, danger: true },
]

const props = defineProps<{
  hasFan: boolean
  commandBusy: boolean
  activeCommands: string[]
  recentCommand: string
  isFullyHomed: boolean
  isZTiltComplete: boolean
  motionCommandActive: boolean
  disabled: boolean
  isPrinting: boolean
  showMachineCard: boolean
}>()

const visibleBaseActions = computed(() =>
  props.isPrinting
    ? baseActions.filter((action) => !['move', 'extrude'].includes(action.action))
    : baseActions,
)
</script>

<template>
  <section class="grid">
    <article v-if="showMachineCard" class="action-card machine-card" :class="{ disabled }">
      <span class="accent" style="background: #ffd04d"></span>
      <strong>Machine</strong>
      <div class="machine-grid">
        <button
          v-for="action in machineActions"
          :key="action.action"
          class="machine-button"
          :class="{
            active: activeCommands.includes(action.action) || recentCommand === action.action,
            homed: action.action === 'home' && isFullyHomed,
            leveled: action.action === 'z-tilt' && isZTiltComplete,
            danger: action.danger,
            unavailable: action.requiresHomed && (!isFullyHomed || activeCommands.includes('home')),
          }"
          type="button"
          :disabled="
            disabled ||
            commandBusy ||
            (action.requiresHomed && (!isFullyHomed || activeCommands.includes('home')))
          "
          @click="emit('action', action.action)"
        >
          {{ action.title }}
        </button>
      </div>
    </article>

    <component
      :is="action.available ? 'button' : 'article'"
      v-for="action in visibleBaseActions"
      :key="action.title"
      class="action-card"
      :class="{
        'button-card': action.available,
        disabled:
          ((action.action === 'move' || action.action === 'extrude') && motionCommandActive) ||
          (action.requiresHomed && !isFullyHomed),
      }"
      :type="action.available ? 'button' : undefined"
      :disabled="
        disabled ||
        ((action.action === 'move' || action.action === 'extrude') && motionCommandActive) ||
        (action.requiresHomed && !isFullyHomed)
      "
      @click="action.available && emit('action', action.action)"
    >
      <span class="accent" :style="{ background: action.accent }"></span>
      <strong>{{ action.title }}</strong>
      <p>{{ action.hint }}</p>
      <small v-if="!action.available">Coming soon</small>
    </component>

    <button
      v-if="hasFan"
      class="action-card button-card"
      :class="{
        disabled: motionCommandActive,
        active: activeCommands.includes('fans') || recentCommand === 'fans',
      }"
      type="button"
      :disabled="motionCommandActive || activeCommands.includes('fans')"
      @click="emit('action', 'fans')"
    >
      <span class="accent" style="background: #52f7d1"></span>
      <strong>Fans</strong>
      <p>Print and Chamber Cooling</p>
    </button>

    <slot />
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

.action-card.disabled {
  pointer-events: none;
}

.machine-card {
  align-content: start;
  grid-column: span 2;
}

.machine-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.55rem;
  margin-top: 0.15rem;
}

.machine-button {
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

.machine-button.danger {
  border-color: rgba(255, 111, 125, 0.24);
  background: rgba(101, 25, 35, 0.28);
}

.machine-button.danger:hover {
  border-color: rgba(255, 111, 125, 0.42);
}

.machine-button:disabled {
  cursor: not-allowed;
}

.machine-button.unavailable {
  opacity: 0.42;
  border-color: rgba(112, 130, 168, 0.1);
  background: rgba(255, 255, 255, 0.025);
  color: #7b859f;
  box-shadow: none;
}

.machine-button.unavailable:hover {
  border-color: rgba(112, 130, 168, 0.1);
}

.machine-button.active {
  border-color: rgba(255, 208, 77, 0.88);
  background:
    linear-gradient(
      120deg,
      rgba(255, 208, 77, 0.38),
      rgba(255, 179, 71, 0.18),
      rgba(255, 208, 77, 0.38)
    ),
    linear-gradient(180deg, rgba(27, 34, 54, 0.98), rgba(14, 18, 29, 0.98));
  background-size:
    220% 220%,
    100% 100%;
  box-shadow:
    inset 0 0 0 1px rgba(255, 208, 77, 0.3),
    0 0 0 1px rgba(255, 208, 77, 0.24),
    0 0 24px rgba(255, 208, 77, 0.18);
  animation: machine-action-running 1.4s linear infinite;
}

.machine-button.homed {
  border: 2px solid rgba(255, 208, 77, 0.95);
  box-shadow:
    inset 0 0 0 1px rgba(255, 208, 77, 0.3),
    0 0 0 1px rgba(255, 208, 77, 0.22),
    0 0 22px rgba(255, 208, 77, 0.14);
}

.machine-button.leveled {
  border: 2px solid rgba(255, 208, 77, 0.95);
  box-shadow:
    inset 0 0 0 1px rgba(255, 208, 77, 0.3),
    0 0 0 1px rgba(255, 208, 77, 0.22),
    0 0 22px rgba(255, 208, 77, 0.14);
}

@keyframes machine-action-running {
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
  .machine-card {
    grid-column: span 1;
  }

  .grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
