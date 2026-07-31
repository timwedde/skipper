<script setup lang="ts">
import { RefreshCw, X } from 'lucide-vue-next'
import { onBeforeUnmount, ref } from 'vue'
import { registerSW } from 'virtual:pwa-register'

defineProps<{
  raised?: boolean
}>()

const updateAvailable = ref(false)
const isUpdating = ref(false)
let updateCheckTimer: number | null = null

const updateServiceWorker = registerSW({
  immediate: true,
  onNeedRefresh() {
    updateAvailable.value = true
  },
  onRegisteredSW(_scriptUrl, registration) {
    if (!registration) {
      return
    }

    updateCheckTimer = window.setInterval(
      () => {
        if (navigator.onLine && !registration.installing) {
          void registration.update().catch(() => undefined)
        }
      },
      60 * 60 * 1000,
    )
  },
})

onBeforeUnmount(() => {
  if (updateCheckTimer !== null) {
    window.clearInterval(updateCheckTimer)
  }
})

function dismiss() {
  updateAvailable.value = false
}

async function reload() {
  isUpdating.value = true

  try {
    await updateServiceWorker(true)
  } catch {
    isUpdating.value = false
  }
}
</script>

<template>
  <aside
    v-if="updateAvailable"
    class="update-banner"
    :class="{ raised }"
    role="status"
    aria-live="polite"
  >
    <div class="update-icon" aria-hidden="true">
      <RefreshCw />
    </div>

    <div class="update-copy">
      <strong>Skipper update available</strong>
      <p>Reload when you’re ready to use the latest version.</p>
    </div>

    <div class="update-actions">
      <button class="later-button" type="button" :disabled="isUpdating" @click="dismiss">
        <X aria-hidden="true" />
        <span>Later</span>
      </button>
      <button class="reload-button" type="button" :disabled="isUpdating" @click="reload">
        <RefreshCw :class="{ spinning: isUpdating }" aria-hidden="true" />
        {{ isUpdating ? 'Updating…' : 'Reload' }}
      </button>
    </div>
  </aside>
</template>

<style scoped>
.update-banner {
  position: fixed;
  right: max(1rem, env(safe-area-inset-right, 0px));
  bottom: max(1rem, env(safe-area-inset-bottom, 0px));
  z-index: 50;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.8rem;
  width: min(calc(100% - 2rem), 30rem);
  padding: 0.95rem;
  border: 1px solid rgba(70, 167, 255, 0.34);
  border-radius: 1.1rem;
  background: rgba(12, 17, 29, 0.96);
  color: #f5f7ff;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.48);
  backdrop-filter: blur(18px);
}

.update-banner.raised {
  bottom: calc(var(--bottom-nav-height) + max(1rem, env(safe-area-inset-bottom, 0px)));
}

.update-icon {
  display: grid;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 0.8rem;
  background: rgba(70, 167, 255, 0.14);
  color: #46a7ff;
}

.update-icon svg,
.update-actions svg {
  width: 1rem;
  height: 1rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
}

.update-copy {
  min-width: 0;
}

.update-copy strong,
.update-copy p {
  margin: 0;
}

.update-copy strong {
  display: block;
  font-size: 0.95rem;
}

.update-copy p {
  margin-top: 0.2rem;
  color: #aeb8cf;
  font-size: 0.8rem;
  line-height: 1.4;
}

.update-actions {
  grid-column: 1 / -1;
  display: flex;
  justify-content: flex-end;
  gap: 0.55rem;
}

.update-actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  min-height: 2.5rem;
  padding: 0 0.9rem;
  border: 0;
  border-radius: 999px;
  font: inherit;
  font-size: 0.82rem;
  font-weight: 750;
}

.later-button {
  background: rgba(255, 255, 255, 0.08);
  color: #d6dced;
}

.reload-button {
  background: #46a7ff;
  color: #041321;
}

.update-actions button:disabled {
  cursor: wait;
  opacity: 0.66;
}

.spinning {
  animation: spin 900ms linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 520px) {
  .update-banner {
    right: 0.75rem;
    bottom: max(0.75rem, env(safe-area-inset-bottom, 0px));
    width: calc(100% - 1.5rem);
  }

  .update-banner.raised {
    bottom: calc(var(--bottom-nav-height) + 0.75rem);
  }

  .update-actions button {
    flex: 1;
  }
}
</style>
