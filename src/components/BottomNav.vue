<script setup lang="ts">
import { RouterLink, useRoute } from 'vue-router'

const route = useRoute()

const items = [
  { to: '/print', label: 'Print', icon: '▦' },
  { to: '/files', label: 'Files', icon: '□' },
  { to: '/console', label: 'Console', icon: '>_' },
  { to: '/settings', label: 'Settings', icon: '◎' },
]
</script>

<template>
  <nav class="bottom-nav">
    <RouterLink
      v-for="item in items"
      :key="item.to"
      :to="item.to"
      class="nav-link"
      :class="{ active: route.path === item.to }"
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
