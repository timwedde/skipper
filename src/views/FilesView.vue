<script setup lang="ts">
import { usePrinterStore } from '../stores/printer'

const store = usePrinterStore()
</script>

<template>
  <section class="placeholder-page">
    <p class="eyebrow">Files</p>
    <h1>Print files are next.</h1>
    <p>
      The first version is focused on connection and live read-only status. The files view will use
      Moonraker's `server.files.get_directory` and `server.files.metadata` APIs next.
    </p>

    <article class="placeholder-card">
      <strong>Connected printer</strong>
      <span>{{ store.printerName }}</span>
      <small>{{ store.profile.host || 'No printer configured yet' }}</small>
    </article>
  </section>
</template>

<style scoped>
.placeholder-page {
  display: grid;
  gap: 1rem;
  padding-top: 0.75rem;
}

.eyebrow {
  margin: 0;
  color: #56f07d;
  font-size: 0.82rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

h1,
p {
  margin: 0;
}

p {
  color: #a8b2cf;
}

.placeholder-card {
  display: grid;
  gap: 0.35rem;
  padding: 1.2rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.4rem;
  background: rgba(16, 21, 34, 0.92);
}

.placeholder-card small {
  color: #77829f;
}
</style>
