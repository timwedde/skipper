<script setup lang="ts">
import { ref } from 'vue'

import ConnectionPanel from '../components/ConnectionPanel.vue'
import { usePrinterStore } from '../stores/printer'

const store = usePrinterStore()
const isConnectionPanelOpen = ref(false)
</script>

<template>
  <section class="settings-page">
    <p class="eyebrow">Settings</p>
    <h1>Connection profile</h1>

    <article class="settings-card">
      <div>
        <span class="label">Printer</span>
        <strong>{{ store.printerName }}</strong>
      </div>
      <div>
        <span class="label">Endpoint</span>
        <strong>
          {{
            store.profile.host
              ? `${store.profile.useTls ? 'https' : 'http'}://${store.profile.host}:${store.profile.port}`
              : 'Not configured'
          }}
        </strong>
      </div>
      <div>
        <span class="label">Auth mode</span>
        <strong>{{ store.profile.authMode }}</strong>
      </div>
      <div>
        <span class="label">Moonraker API</span>
        <strong>{{ store.serverInfo?.api_version_string ?? 'Unknown' }}</strong>
      </div>
    </article>

    <article class="settings-card compact">
      <div>
        <span class="label">Authorization info</span>
        <strong>
          {{
            store.accessInfo
              ? `${store.accessInfo.trusted ? 'Trusted' : 'Restricted'}${store.accessInfo.login_required ? ' / Login required' : ''}`
              : 'Unknown until connected'
          }}
        </strong>
      </div>
      <button class="primary-button" type="button" @click="isConnectionPanelOpen = true">
        Edit Connection
      </button>
    </article>

    <ConnectionPanel
      :open="isConnectionPanelOpen"
      :printer-id="store.activePrinterId"
      @close="isConnectionPanelOpen = false"
    />
  </section>
</template>

<style scoped>
.settings-page {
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

h1 {
  margin: 0;
}

.settings-card {
  display: grid;
  gap: 1rem;
  padding: 1.2rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.4rem;
  background: rgba(16, 21, 34, 0.92);
}

.label {
  display: block;
  margin-bottom: 0.25rem;
  color: #8691b1;
  font-size: 0.82rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.compact {
  align-items: center;
}

.primary-button {
  justify-self: start;
  padding: 0.85rem 1.15rem;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #3ee86b, #27c85f);
  color: #06110b;
  font-weight: 700;
}

@media (min-width: 720px) {
  .settings-card {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .compact {
    grid-template-columns: 1fr auto;
  }
}
</style>
