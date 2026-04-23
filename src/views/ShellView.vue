<script setup lang="ts">
import { onMounted } from 'vue'
import { RouterView } from 'vue-router'

import BottomNav from '../components/BottomNav.vue'
import { usePrinterStore } from '../stores/printer'

const store = usePrinterStore()

onMounted(() => {
  if (store.profile.host && !store.isConnected && !store.isConnecting) {
    void store.connect().catch(() => undefined)
  }
})
</script>

<template>
  <div class="shell">
    <main class="shell-main">
      <RouterView />
    </main>
    <BottomNav />
  </div>
</template>

<style scoped>
.shell {
  min-height: 100vh;
  display: grid;
  grid-template-rows: 1fr auto;
}

.shell-main {
  width: min(100%, 72rem);
  margin: 0 auto;
  padding: 1rem 1rem 1.4rem;
}
</style>
