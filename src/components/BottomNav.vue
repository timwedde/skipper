<script setup lang="ts">
import { computed } from 'vue'
import { FolderOpen, Printer, Terminal } from 'lucide-vue-next'
import { RouterLink, useRoute } from 'vue-router'

const route = useRoute()
const printerId = computed(() =>
  typeof route.params.printerId === 'string' ? route.params.printerId : '',
)

const items = [
  { path: 'print', label: 'Print', icon: Printer },
  { path: 'files', label: 'Files', icon: FolderOpen },
  { path: 'console', label: 'Console', icon: Terminal },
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
      <component :is="item.icon" class="nav-icon" aria-hidden="true" />
      <span>{{ item.label }}</span>
    </RouterLink>
  </nav>
</template>

<style scoped>
.bottom-nav {
  position: sticky;
  bottom: 0;
  min-height: var(--bottom-nav-height);
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.35rem;
  padding: 0.55rem 0.75rem calc(0.55rem + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid rgba(132, 149, 188, 0.14);
  background: rgba(7, 10, 17, 0.94);
  backdrop-filter: blur(14px);
}

.nav-link {
  display: grid;
  justify-items: center;
  gap: 0.2rem;
  padding: 0.3rem 0.15rem;
  color: #8b93ab;
  font-size: 0.75rem;
  line-height: 1.1;
}

.nav-icon {
  width: 1rem;
  height: 1rem;
  stroke-width: 2.1;
}

.nav-link.active {
  color: #56f07d;
}

@media (min-width: 720px) {
  .bottom-nav {
    gap: 0.5rem;
    padding: 0.75rem 0.9rem calc(0.75rem + env(safe-area-inset-bottom, 0px));
  }

  .nav-link {
    gap: 0.3rem;
    padding: 0.35rem 0.2rem;
    font-size: 0.8rem;
  }

  .nav-icon {
    width: 1.1rem;
    height: 1.1rem;
  }
}
</style>
