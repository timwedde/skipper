<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'

import { usePrinterStore } from '../stores/printer'
import type { ConnectionProfile } from '../types/moonraker'

const defaultProfile: ConnectionProfile = {
  name: '',
  host: '',
  port: 7125,
  useTls: false,
  authMode: 'none',
  username: '',
  password: '',
  apiKey: '',
}

const props = defineProps<{
  open: boolean
  dismissible?: boolean
  printerId?: string | null
}>()

const emit = defineEmits<{
  close: []
  saved: [printerId: string]
}>()

const store = usePrinterStore()
const corsOrigin = window.location.origin

const draft = reactive<ConnectionProfile>({ ...defaultProfile })
const isSaving = ref(false)
const saveError = ref('')
const panelTitle = computed(() => (props.printerId ? 'Edit Printer' : 'Add Printer'))
const canDismiss = computed(() => props.dismissible !== false)
const canSubmit = computed(() => Boolean(draft.host.trim()) && !isSaving.value)
const duplicatePrinter = computed(() =>
  store.findDuplicatePrinter({ ...draft }, props.printerId ?? null),
)
const duplicatePrinterLabel = computed(
  () =>
    duplicatePrinter.value?.profile.name ||
    duplicatePrinter.value?.profile.host ||
    'another printer',
)
const duplicateMessage = computed(() =>
  duplicatePrinter.value ? `This printer is already saved as ${duplicatePrinterLabel.value}.` : '',
)
const formError = computed(() => saveError.value || (isSaving.value ? '' : duplicateMessage.value))
const showCorsHelp = computed(() => store.connectionIssue?.kind === 'cors-or-network')

watch(
  () => [props.open, props.printerId],
  ([open]) => {
    if (open) {
      isSaving.value = false
      saveError.value = ''
      Object.assign(draft, getDraftProfile())
    }
  },
)

function persistDraft() {
  if (props.printerId) {
    return store.updatePrinter(props.printerId, { ...draft }) ? props.printerId : null
  }

  return store.createPrinter({ ...draft })
}

async function save() {
  if (!canSubmit.value) {
    return
  }

  if (duplicatePrinter.value) {
    saveError.value = duplicateMessage.value
    return
  }

  saveError.value = ''
  isSaving.value = true

  const shouldReconnectActivePrinter =
    Boolean(props.printerId) && props.printerId === store.activePrinterId
  const printerId = persistDraft()

  if (!printerId) {
    isSaving.value = false
    saveError.value = duplicateMessage.value || 'Unable to save printer.'
    return
  }

  if (shouldReconnectActivePrinter) {
    store.disconnect(false)
  }

  if (shouldReconnectActivePrinter || !props.printerId) {
    try {
      await store.activatePrinter(printerId)
    } catch {
      isSaving.value = false
      saveError.value = store.connectionError || 'Unable to connect to printer.'
      // Keep the updated printer saved even if reconnect fails.
      return
    }
  }

  isSaving.value = false
  emit('saved', printerId)
  emit('close')
}

function getDraftProfile() {
  const source = props.printerId ? store.getPrinterProfile(props.printerId) : null
  return source ? { ...source } : { ...defaultProfile }
}

function closePanel() {
  if (!canDismiss.value) {
    return
  }

  emit('close')
}
</script>

<template>
  <div v-if="open" class="backdrop" @click.self="closePanel">
    <section class="panel">
      <header class="panel-header">
        <div>
          <p class="eyebrow">Connect</p>
          <h2>{{ panelTitle }}</h2>
        </div>
        <button v-if="canDismiss" class="ghost-button" type="button" @click="closePanel">
          Cancel
        </button>
      </header>

      <form class="form" @submit.prevent="save">
        <label>
          <span>Name</span>
          <input v-model.trim="draft.name" type="text" placeholder="Voron 2.4" />
        </label>

        <div class="row two-up">
          <label>
            <span>Host or IP</span>
            <input
              v-model.trim="draft.host"
              type="text"
              placeholder="printer.local or 192.168.1.50"
            />
          </label>

          <label>
            <span>Port</span>
            <input v-model.number="draft.port" type="number" min="1" max="65535" />
          </label>
        </div>

        <p v-if="formError" class="form-error" role="alert">
          {{ formError }}
        </p>

        <div v-if="showCorsHelp" class="cors-help" role="alert" aria-live="assertive">
          <p><strong>Skipper could not reach Moonraker.</strong></p>
          <p>
            Allow local-network access in your browser. If the printer address is correct, add this
            site to Moonraker’s CORS allowlist:
          </p>
          <pre>
[authorization]
cors_domains:
  {{ corsOrigin }}</pre>
          <p>Restart Moonraker after saving the config, then try again.</p>
        </div>

        <label>
          <span>Authentication</span>
          <select v-model="draft.authMode">
            <option value="none">Trusted / none</option>
            <option value="password">Username + password</option>
            <option value="apiKey">API key</option>
          </select>
        </label>

        <label class="toggle">
          <input v-model="draft.useTls" type="checkbox" />
          <span>Use HTTPS / WSS</span>
        </label>

        <template v-if="draft.authMode === 'password'">
          <div class="row two-up">
            <label>
              <span>Username</span>
              <input v-model.trim="draft.username" type="text" placeholder="moonraker user" />
            </label>

            <label>
              <span>Password</span>
              <input v-model="draft.password" type="password" placeholder="Password" />
            </label>
          </div>
        </template>

        <template v-else-if="draft.authMode === 'apiKey'">
          <label>
            <span>API key</span>
            <input
              v-model.trim="draft.apiKey"
              type="password"
              placeholder="Paste Moonraker API key"
            />
          </label>
        </template>

        <div class="actions">
          <button class="primary-button" type="submit" :disabled="!canSubmit">Save</button>
        </div>
      </form>
    </section>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 30;
  display: grid;
  place-items: center;
  overflow-y: auto;
  padding: max(1rem, env(safe-area-inset-top, 0px)) 1rem max(1rem, env(safe-area-inset-bottom, 0px));
  background: rgba(2, 4, 10, 0.72);
}

.panel {
  width: min(100%, 38rem);
  margin: 0 auto;
  padding: 1.25rem;
  max-height: calc(100dvh - 2rem);
  overflow-y: auto;
  border: 1px solid rgba(122, 140, 180, 0.22);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(19, 24, 38, 0.98), rgba(10, 13, 22, 0.98));
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
}

.panel-header,
.actions,
.row {
  display: flex;
  gap: 0.85rem;
}

.panel-header,
.actions {
  align-items: center;
}

.panel-header {
  justify-content: space-between;
}

.actions {
  justify-content: flex-end;
}

.form-error {
  margin: 0;
  color: #ff8a8a;
  font-size: 0.95rem;
}

.cors-help {
  display: grid;
  gap: 0.45rem;
  padding: 0.9rem 1rem;
  border: 1px solid rgba(255, 138, 138, 0.22);
  border-radius: 1rem;
  background: rgba(255, 138, 138, 0.08);
}

.cors-help p,
.cors-help pre {
  margin: 0;
}

.cors-help p {
  color: #f4f7ff;
  line-height: 1.45;
}

.cors-help pre {
  overflow-x: auto;
  padding: 0.85rem 0.95rem;
  border-radius: 0.85rem;
  background: rgba(10, 13, 22, 0.72);
  color: #dce4fb;
  font:
    0.9rem/1.45 'SFMono-Regular',
    Consolas,
    'Liberation Mono',
    Menlo,
    monospace;
}

.eyebrow {
  margin: 0 0 0.2rem;
  color: #56f07d;
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

h2 {
  margin: 0;
  font-size: 1.35rem;
}

.form {
  display: grid;
  gap: 0.95rem;
  margin-top: 1.1rem;
}

label {
  display: grid;
  gap: 0.45rem;
}

span {
  color: #bbc4da;
  font-size: 0.9rem;
}

input,
select {
  width: 100%;
  padding: 0.85rem 0.95rem;
  border: 1px solid rgba(122, 140, 180, 0.16);
  border-radius: 0.95rem;
  background: rgba(255, 255, 255, 0.05);
  color: #f5f7ff;
}

.two-up > * {
  flex: 1;
}

.row {
  flex-wrap: wrap;
}

.toggle {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.toggle input {
  width: auto;
}

.primary-button,
.secondary-button,
.ghost-button {
  border: 0;
  border-radius: 999px;
  color: #f5f7ff;
  cursor: pointer;
}

.primary-button {
  padding: 0.85rem 1.15rem;
  background: linear-gradient(135deg, #3ee86b, #27c85f);
  color: #06110b;
  font-weight: 700;
}

.secondary-button,
.ghost-button {
  padding: 0.75rem 1rem;
  background: rgba(255, 255, 255, 0.08);
}

.primary-button:disabled {
  opacity: 0.6;
  cursor: default;
}

.error-message {
  margin: 0;
  color: #ff7f91;
  font-size: 0.9rem;
}

@media (max-width: 719px) {
  .backdrop {
    place-items: start center;
    padding-top: calc(max(1rem, env(safe-area-inset-top, 0px)) + 1rem);
  }

  .panel {
    padding: 1rem;
    border-radius: 1.25rem;
    max-height: calc(100dvh - 3rem);
  }

  .two-up > * {
    min-width: 100%;
  }
}
</style>
