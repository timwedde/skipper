<script setup lang="ts">
import { useOnlineStatus } from '../composables/useOnlineStatus'

const { isOnline } = useOnlineStatus()
</script>

<template>
  <div v-if="!isOnline" class="offline-banner" role="status" aria-live="polite">
    <strong>App offline.</strong>
    <span
      >Skipper’s UI is available, but printer control still needs network access to each Moonraker
      endpoint.</span
    >
  </div>
</template>

<style scoped>
.offline-banner {
  position: sticky;
  top: max(0.75rem, env(safe-area-inset-top, 0px));
  z-index: 40;
  display: flex;
  gap: 0.45rem;
  align-items: center;
  width: min(100%, 72rem);
  margin: 0 auto 0.85rem;
  padding: 0.85rem 1rem;
  border: 1px solid rgba(255, 189, 89, 0.35);
  border-radius: 1rem;
  background: rgba(40, 25, 7, 0.92);
  color: #ffdba2;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.24);
  backdrop-filter: blur(18px);
}

.offline-banner strong {
  color: #fff0c8;
}

@media (max-width: 640px) {
  .offline-banner {
    flex-direction: column;
    align-items: flex-start;
    margin-bottom: 0.75rem;
  }
}
</style>
