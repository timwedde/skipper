<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'

const route = useRoute()
const printerId = computed(() =>
  typeof route.params.printerId === 'string' ? route.params.printerId : '',
)

const items = [
  { path: 'print', label: 'Print', icon: '▦' },
  { path: 'files', label: 'Files', icon: '□' },
  { path: 'console', label: 'Console', icon: '>_' },
  { path: 'settings', label: 'Settings', icon: '◎' },
]
</script>

<template>
  <nav class="bottom-nav">
    <RouterLink
      v-for="item in items"
      :key="item.path"
      :to="`/printer/${printerId}/${item.path}`"
      class="nav-link"
      :class="{ active: route.name === item.path }"
    >
      <span class="nav-icon">{{ item.icon }}</span>
      <span>{{ item.label }}</span>
    </RouterLink>
  </nav>
</template>

<style scoped>
.bottom-nav {
  position: sticky;
  bottom: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.5rem;
  padding: 0.85rem 0.9rem calc(0.85rem + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid rgba(132, 149, 188, 0.14);
  background: rgba(7, 10, 17, 0.94);
  backdrop-filter: blur(22px);
}

.nav-link {
  display: grid;
  justify-items: center;
  gap: 0.3rem;
  padding: 0.4rem 0.2rem;
  color: #8b93ab;
  font-size: 0.8rem;
}

.nav-icon {
  font-size: 1.1rem;
  letter-spacing: -0.08em;
}

.nav-link.active {
  color: #56f07d;
}
</style>
