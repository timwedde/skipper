<script setup lang="ts">
defineProps<{
  hasFan: boolean
}>()

const emit = defineEmits<{
  action: [action: string]
}>()

const baseActions = [
  { title: 'Move', hint: 'Jog axes soon', accent: '#8c6cff' },
  { title: 'Home', hint: 'Home all axes', accent: '#ffd04d', available: true },
  { title: 'Extrude', hint: 'Load / unload', accent: '#54d9ff' },
  { title: 'Macros', hint: 'Custom actions', accent: '#5df3d2' },
  { title: 'Console', hint: 'Read-only next', accent: '#e38cff' },
]
</script>

<template>
  <section class="grid">
    <component
      :is="action.available ? 'button' : 'article'"
      v-for="action in baseActions"
      :key="action.title"
      class="action-card"
      :class="{ 'button-card': action.available }"
      :type="action.available ? 'button' : undefined"
      @click="action.available && emit('action', action.title.toLowerCase())"
    >
      <span class="accent" :style="{ background: action.accent }"></span>
      <strong>{{ action.title }}</strong>
      <p>{{ action.hint }}</p>
      <small>{{ action.available ? 'Available now' : 'Coming soon' }}</small>
    </component>

    <button
      class="action-card button-card"
      :class="{ disabled: !hasFan }"
      type="button"
      :disabled="!hasFan"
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

.button-card {
  text-align: left;
  color: #f5f7ff;
  cursor: pointer;
}

.button-card:hover {
  border-color: rgba(112, 130, 168, 0.28);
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
