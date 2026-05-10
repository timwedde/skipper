<script setup lang="ts">
import { Download, X } from 'lucide-vue-next'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

const INSTALL_PROMPT_DISMISSED_KEY = 'skipper.install-prompt-dismissed'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

const deferredPrompt = ref<BeforeInstallPromptEvent | null>(null)
const isInstalling = ref(false)
const isDismissed = ref(false)
const isInstalled = ref(false)

const shouldShowPrompt = computed(
  () => !isInstalled.value && !isDismissed.value && deferredPrompt.value !== null,
)

function detectInstalledState() {
  const isStandaloneDisplayMode = window.matchMedia('(display-mode: standalone)').matches
  const isIosStandalone =
    'standalone' in navigator &&
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  isInstalled.value = isStandaloneDisplayMode || isIosStandalone
}

function handleBeforeInstallPrompt(event: Event) {
  event.preventDefault()

  if (window.localStorage.getItem(INSTALL_PROMPT_DISMISSED_KEY) === 'true') {
    deferredPrompt.value = null
    return
  }

  deferredPrompt.value = event as BeforeInstallPromptEvent
}

function handleAppInstalled() {
  isInstalled.value = true
  deferredPrompt.value = null
  window.localStorage.removeItem(INSTALL_PROMPT_DISMISSED_KEY)
}

function dismissPrompt() {
  isDismissed.value = true
  deferredPrompt.value = null
  window.localStorage.setItem(INSTALL_PROMPT_DISMISSED_KEY, 'true')
}

async function installApp() {
  if (!deferredPrompt.value || isInstalling.value) {
    return
  }

  isInstalling.value = true

  try {
    await deferredPrompt.value.prompt()
    const choice = await deferredPrompt.value.userChoice

    if (choice.outcome === 'accepted') {
      handleAppInstalled()
      return
    }

    dismissPrompt()
  } finally {
    isInstalling.value = false
  }
}

onMounted(() => {
  detectInstalledState()
  isDismissed.value = window.localStorage.getItem(INSTALL_PROMPT_DISMISSED_KEY) === 'true'

  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
  window.addEventListener('appinstalled', handleAppInstalled)
})

onBeforeUnmount(() => {
  window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
  window.removeEventListener('appinstalled', handleAppInstalled)
})
</script>

<template>
  <section v-if="shouldShowPrompt" class="install-card" aria-label="Install Skipper">
    <div class="install-copy">
      <p class="install-eyebrow">Install app</p>
      <strong>Keep Skipper on this device</strong>
      <span>Open it from the home screen and keep the UI available after first load.</span>
    </div>

    <div class="install-actions">
      <button
        class="dismiss-button"
        type="button"
        aria-label="Dismiss install prompt"
        @click="dismissPrompt"
      >
        <X aria-hidden="true" />
      </button>

      <button class="install-button" type="button" :disabled="isInstalling" @click="installApp">
        <Download aria-hidden="true" />
        {{ isInstalling ? 'Installing…' : 'Install' }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.install-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 1rem 1.05rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.35rem;
  background:
    linear-gradient(180deg, rgba(18, 23, 37, 0.96), rgba(11, 15, 25, 0.96)),
    radial-gradient(circle at top right, rgba(109, 211, 255, 0.12), transparent 42%);
  box-shadow: 0 14px 34px rgba(0, 0, 0, 0.18);
}

.install-copy {
  display: grid;
  gap: 0.2rem;
  min-width: 0;
}

.install-copy strong,
.install-copy span,
.install-eyebrow {
  margin: 0;
}

.install-eyebrow {
  color: #9eb2d8;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.install-copy strong {
  font-size: 0.98rem;
}

.install-copy span {
  color: rgba(245, 247, 255, 0.72);
  font-size: 0.92rem;
  line-height: 1.4;
}

.install-actions {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  flex-shrink: 0;
}

.dismiss-button,
.install-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  border-radius: 999px;
  border: 0;
}

.dismiss-button {
  width: 2.4rem;
  height: 2.4rem;
  background: rgba(255, 255, 255, 0.06);
  color: rgba(245, 247, 255, 0.72);
}

.install-button {
  min-height: 2.55rem;
  padding: 0 1rem;
  background: linear-gradient(135deg, #7be0ff, #43baff);
  color: #05101b;
  font-weight: 700;
}

.dismiss-button svg,
.install-button svg {
  width: 1rem;
  height: 1rem;
}

@media (max-width: 700px) {
  .install-card {
    align-items: flex-start;
    flex-direction: column;
  }

  .install-actions {
    width: 100%;
    justify-content: space-between;
  }
}
</style>
