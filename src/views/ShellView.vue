<script setup lang="ts">
import { computed, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'

import AppOfflineBanner from '../components/AppOfflineBanner.vue'
import AppUpdateBanner from '../components/AppUpdateBanner.vue'
import BottomNav from '../components/BottomNav.vue'
import { usePrinterStore } from '../stores/printer'

const route = useRoute()
const router = useRouter()
const store = usePrinterStore()

const isPrinterActive = computed(() => typeof route.params.printerId === 'string')

watch(
  () => route.params.printerId,
  (printerId) => {
    if (typeof printerId !== 'string') {
      return
    }

    void store.activatePrinter(printerId).then((activated) => {
      if (!activated) {
        void router.replace('/printers')
      }
    })
  },
  { immediate: true },
)

watch(
  [() => route.name, () => route.params.printerId, () => store.printerName],
  ([routeName, printerId, printerName]) => {
    if (printerId && printerName) {
      document.title = `${printerName} - Skipper`
    } else if (routeName === 'printers') {
      document.title = 'Skipper'
    } else {
      document.title = 'Skipper'
    }
  },
  { immediate: true },
)
</script>

<template>
  <div class="shell" :class="{ 'has-bottom-nav': isPrinterActive }">
    <main class="shell-main">
      <AppOfflineBanner />
      <RouterView />
    </main>
    <AppUpdateBanner :raised="isPrinterActive" />
    <BottomNav v-if="isPrinterActive" />
  </div>
</template>

<style scoped>
.shell {
  min-height: var(--app-height);
  display: grid;
  grid-template-rows: 1fr auto;
}

.shell-main {
  width: min(100%, 72rem);
  margin: 0 auto;
  padding: 1rem 1rem 1.4rem;
}

.shell.has-bottom-nav .shell-main {
  min-height: calc(var(--app-height) - var(--bottom-nav-height));
}
</style>
