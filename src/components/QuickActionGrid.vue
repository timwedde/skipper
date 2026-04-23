<script setup lang="ts">
defineProps<{
  hasFan: boolean
}>()

const baseActions = [
  { title: 'Move', hint: 'Jog axes soon', accent: '#8c6cff' },
  { title: 'Heat', hint: 'Preset targets', accent: '#ff8f4d' },
  { title: 'Home', hint: 'Safe controls later', accent: '#ffd04d' },
  { title: 'Extrude', hint: 'Load / unload', accent: '#54d9ff' },
  { title: 'Macros', hint: 'Custom actions', accent: '#5df3d2' },
  { title: 'Console', hint: 'Read-only next', accent: '#e38cff' },
]
</script>

<template>
  <section class="grid">
    <article v-for="action in baseActions" :key="action.title" class="action-card">
      <span class="accent" :style="{ background: action.accent }"></span>
      <strong>{{ action.title }}</strong>
      <p>{{ action.hint }}</p>
      <small>Coming soon</small>
    </article>

    <article v-if="hasFan" class="action-card">
      <span class="accent" style="background: #52f7d1"></span>
      <strong>Fans</strong>
      <p>Cooling and chamber</p>
      <small>Coming soon</small>
    </article>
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
