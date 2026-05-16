<script setup lang="ts">
import { ChevronLeft, Maximize2, Minimize2 } from 'lucide-vue-next'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import CancelPrintPanel from '../components/CancelPrintPanel.vue'
import ConnectionPanel from '../components/ConnectionPanel.vue'
import CoolingPanel from '../components/CoolingPanel.vue'
import ExtrudePanel from '../components/ExtrudePanel.vue'
import HeatPanel from '../components/HeatPanel.vue'
import MobileHeatCard from '../components/MobileHeatCard.vue'
import MovePanel from '../components/MovePanel.vue'
import PrintControlBar from '../components/PrintControlBar.vue'
import QuickActionGrid from '../components/QuickActionGrid.vue'
import SensorOverviewCard from '../components/SensorOverviewCard.vue'
import ShutdownPanel from '../components/ShutdownPanel.vue'
import StatusHero from '../components/StatusHero.vue'
import TemperatureCard from '../components/TemperatureCard.vue'
import { useFullscreen } from '../composables/useFullscreen'
import { MoonrakerClient } from '../services/moonraker'
import { usePrinterStore } from '../stores/printer'
import { measureInteractionPhaseOnNextFrame, startInteractionMeasure } from '../utils/performance'

const store = usePrinterStore()
const route = useRoute()
const router = useRouter()
const { isFullscreen, toggle: toggleFullscreen } = useFullscreen()
const isConnectionPanelOpen = ref(false)
const activeHeater = ref<'extruder' | 'heater_bed' | null>(null)
const isCoolingPanelOpen = ref(false)
const isExtrudePanelOpen = ref(false)
const isMovePanelOpen = ref(false)
const isSensorOverviewOpen = ref(false)
const isShutdownPanelOpen = ref(false)
const isCancelPrintPanelOpen = ref(false)
const heroThumbnailUrl = ref('')

let thumbnailClient: MoonrakerClient | null = null
let thumbnailClientKey = ''
let thumbnailRequestId = 0

const etaLabel = computed(() => formatDuration(store.etaSeconds))
const estimatedCompletionLabel = computed(() => formatEstimatedCompletion(store.etaSeconds))
const showPrintMetrics = computed(
  () => store.isQueueStarting || store.isPaused || store.status.virtual_sdcard?.is_active === true,
)
const statusMessage = computed(
  () => store.status.print_stats?.message || store.printerInfo?.state_message || '',
)
const canClearPrintStats = computed(() => store.canClearPrintStats)
const showHeroThumbnail = computed(() => Boolean(store.status.print_stats?.filename))
const showHeroProgress = computed(() => store.isPrintControllable)
const showPrintHelper = computed(
  () => store.serverInfo?.klippy_state === 'shutdown' || canClearPrintStats.value,
)
const sensorOverviewSensors = computed(() =>
  store.temperatureSensors.filter(
    (sensor) => sensor.key !== 'extruder' && sensor.key !== 'heater_bed',
  ),
)
const showSensorOverview = computed(() => store.temperatureSensors.length > 0)
const offlineMessage = computed(() =>
  store.connectionIssue?.kind === 'cors-or-network'
    ? 'Moonraker is not allowing requests from this Skipper domain. Open the printer settings to see the required CORS entry.'
    : 'The printer is offline or shutting down.',
)
const printHelperTitle = computed(() => {
  if (store.serverInfo?.klippy_state === 'shutdown') {
    return 'Recovery required'
  }

  if (store.printState === 'complete') {
    return 'Print completed'
  }

  if (store.printState === 'cancelled') {
    return 'Print cancelled'
  }

  return 'No active job'
})
const printHelperCopy = computed(() => {
  if (store.serverInfo?.klippy_state === 'shutdown') {
    return 'Klippy is in shutdown after an emergency stop or critical fault. Run a firmware restart to recover before starting another print.'
  }

  if (store.printState === 'complete') {
    return 'Clear the completed job to reset the saved print stats and remove it from the current status card.'
  }

  if (store.printState === 'cancelled') {
    return 'Clear the cancelled job to reset the saved print stats and remove it from the current status card.'
  }

  return 'Open the Files tab to select a gcode file and start a print.'
})
const heroThumbnailPath = computed(() => {
  const thumbnails = store.metadata?.thumbnails
  const filename = store.metadata?.filename ?? store.status.print_stats?.filename

  if (!filename || !thumbnails?.length) {
    return ''
  }

  const selectedThumbnail = [...thumbnails]
    .sort((left, right) => left.width * left.height - right.width * right.height)
    .at(-1)

  if (!selectedThumbnail) {
    return ''
  }

  return resolveRelativePath(getParentPath(filename), selectedThumbnail.relative_path)
})

watch(
  [() => store.profile, heroThumbnailPath, () => store.isConnected],
  () => {
    void loadHeroThumbnail()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  clearHeroThumbnail()
})

onMounted(() => {
  measureInteractionPhaseOnNextFrame('openPrinter', 'view-visible', true)
})

watch(
  () => route.params.printerId,
  (printerId, previousPrinterId) => {
    if (typeof printerId !== 'string' || printerId === previousPrinterId) {
      return
    }

    measureInteractionPhaseOnNextFrame('openPrinter', 'view-visible', true)
  },
)

watch(activeHeater, (heater) => {
  if (heater !== null) {
    measureInteractionPhaseOnNextFrame('openHeaterPanel', 'panel-visible', true)
  }
})

watch(isCoolingPanelOpen, (open) => {
  if (open) {
    measureInteractionPhaseOnNextFrame("handleAction('fans')", 'panel-visible', true)
  }
})

watch(isSensorOverviewOpen, (open) => {
  if (open) {
    measureInteractionPhaseOnNextFrame('openSensorOverview', 'panel-visible', true)
  }
})

function openConnectionPanel() {
  isConnectionPanelOpen.value = true
}

function openPrinterList() {
  startInteractionMeasure('openPrinterList')
  void router.push('/printers')
}

function handleShutdownConfirmed() {
  isShutdownPanelOpen.value = false
  void router.replace('/printers')
}

function openCancelPrintPanel() {
  isCancelPrintPanelOpen.value = true
}

function handleCancelPrintConfirmed() {
  isCancelPrintPanelOpen.value = false
}

function handlePausePrint() {
  void store.pausePrint().catch(() => undefined)
}

function handleResumePrint() {
  void store.resumePrint().catch(() => undefined)
}

function handleFirmwareRestart() {
  void store.firmwareRestartPrinter().catch(() => undefined)
}

function handleClearPrintStats() {
  void store.clearPrintStats().catch(() => undefined)
}

function openSensorOverview() {
  startInteractionMeasure('openSensorOverview')
  isSensorOverviewOpen.value = true
}

function openHeaterPanel(heater: 'extruder' | 'heater_bed') {
  if (store.motionCommandActive) {
    return
  }

  startInteractionMeasure('openHeaterPanel')
  activeHeater.value = heater
}

function handleAction(action: string) {
  if (action === 'fans') {
    startInteractionMeasure("handleAction('fans')")
    isCoolingPanelOpen.value = true
    return
  }

  if (action === 'move') {
    isMovePanelOpen.value = true
    return
  }

  if (action === 'extrude') {
    isExtrudePanelOpen.value = true
    return
  }

  if (action === 'shutdown') {
    isShutdownPanelOpen.value = true
    return
  }

  if (action === 'home') {
    void store.homeAllAxes()
    return
  }

  if (action === 'z-tilt') {
    void store.zTiltAdjust()
    return
  }

  if (action === 'motors-off') {
    void store.disableMotors()
  }
}

function formatDuration(totalSeconds: number) {
  if (!totalSeconds) {
    return 'Estimating'
  }

  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)

  if (hours > 0) {
    return `${hours}h ${minutes}m left`
  }

  return `${minutes}m left`
}

function formatEstimatedCompletion(totalSeconds: number) {
  if (!totalSeconds) {
    return 'Estimating'
  }

  const completionDate = new Date(Date.now() + totalSeconds * 1000)
  const now = new Date()
  const isSameDay =
    completionDate.getFullYear() === now.getFullYear() &&
    completionDate.getMonth() === now.getMonth() &&
    completionDate.getDate() === now.getDate()

  return new Intl.DateTimeFormat(undefined, {
    ...(isSameDay ? {} : { dateStyle: 'medium' }),
    hour12: false,
    timeStyle: 'short',
  }).format(completionDate)
}

async function loadHeroThumbnail() {
  const thumbnailPath = heroThumbnailPath.value
  const requestId = ++thumbnailRequestId

  clearHeroThumbnail()

  if (!thumbnailPath || !store.isConnected) {
    return
  }

  try {
    const client = await getThumbnailClient()
    const blob = await client.downloadFile('gcodes', thumbnailPath)

    if (requestId !== thumbnailRequestId) {
      return
    }

    heroThumbnailUrl.value = URL.createObjectURL(blob)
  } catch {
    if (requestId === thumbnailRequestId) {
      clearHeroThumbnail()
    }
  }
}

async function getThumbnailClient() {
  const nextKey = JSON.stringify(store.profile)
  if (thumbnailClient && thumbnailClientKey === nextKey) {
    return thumbnailClient
  }

  const nextClient = new MoonrakerClient({ ...store.profile })
  if (store.profile.authMode === 'password') {
    await nextClient.login()
  }

  thumbnailClient = nextClient
  thumbnailClientKey = nextKey
  return nextClient
}

function clearHeroThumbnail() {
  if (heroThumbnailUrl.value) {
    URL.revokeObjectURL(heroThumbnailUrl.value)
    heroThumbnailUrl.value = ''
  }
}

function getParentPath(path: string) {
  const segments = path.split('/')
  segments.pop()
  return segments.join('/')
}

function resolveRelativePath(basePath: string, relativePath: string) {
  const segments = basePath.split('/').filter(Boolean)

  for (const segment of relativePath.split('/')) {
    if (!segment || segment === '.') {
      continue
    }

    if (segment === '..') {
      segments.pop()
      continue
    }

    segments.push(segment)
  }

  return segments.join('/')
}
</script>

<template>
  <div class="print-view">
    <template v-if="store.isConnected || store.isConnecting">
      <header class="topbar">
        <button class="topbar-button" type="button" @click="openPrinterList">
          <ChevronLeft class="topbar-icon" aria-hidden="true" />
        </button>

        <div class="printer-summary">
          <p class="topbar-label">Printer</p>
          <button class="printer-trigger" type="button" @click="openConnectionPanel">
            {{ store.printerName }}
          </button>
        </div>

        <div class="topbar-actions">
          <button class="topbar-button mobile-only" type="button" @click="toggleFullscreen">
            <Minimize2 v-if="isFullscreen" class="topbar-icon" aria-hidden="true" />
            <Maximize2 v-else class="topbar-icon" aria-hidden="true" />
          </button>
          <span class="status-pill" :class="store.connectionBadge.tone">
            {{ store.connectionBadge.label }}
          </span>
        </div>
      </header>

      <StatusHero
        :file-name="store.currentFile"
        :state-label="store.printState"
        :progress="store.progress"
        :show-progress="showHeroProgress"
        :show-print-metrics="showPrintMetrics"
        :eta-label="etaLabel"
        :estimated-completion-label="estimatedCompletionLabel"
        :current-layer="store.currentLayer"
        :total-layer="store.totalLayer"
        :status-message="statusMessage"
        :thumbnail-url="heroThumbnailUrl"
        :show-thumbnail="showHeroThumbnail"
      />

      <PrintControlBar
        v-if="store.isPrintControllable"
        :is-printing="store.isPrinting"
        :is-paused="store.isPaused"
        :is-queue-starting="store.isQueueStarting"
        :can-pause="store.canPausePrint"
        :can-resume="store.canResumePrint"
        :can-cancel="store.canCancelPrint"
        :command-error="store.commandError"
        @pause="handlePausePrint"
        @resume="handleResumePrint"
        @cancel="openCancelPrintPanel"
      />
      <section v-else-if="showPrintHelper" class="print-helper">
        <p class="eyebrow">Print Controls</p>
        <h2>{{ printHelperTitle }}</h2>
        <p>{{ printHelperCopy }}</p>
        <button
          v-if="store.serverInfo?.klippy_state === 'shutdown'"
          class="helper-button"
          type="button"
          :disabled="!store.canFirmwareRestart"
          @click="handleFirmwareRestart"
        >
          {{
            store.activeCommands.includes('firmware-restart')
              ? 'Restarting Firmware…'
              : 'Firmware Restart'
          }}
        </button>
        <button
          v-else-if="canClearPrintStats"
          class="helper-button secondary"
          type="button"
          :disabled="!store.canClearPrintStats"
          @click="handleClearPrintStats"
        >
          {{
            store.activeCommands.includes('print-clear-stats')
              ? 'Clearing Print Stats…'
              : 'Clear Print Stats'
          }}
        </button>
        <p v-if="store.commandError" class="helper-error">{{ store.commandError }}</p>
      </section>

      <section class="mobile-temperature-section">
        <MobileHeatCard
          v-if="store.hasBed"
          :extruder-current="store.status.extruder?.temperature"
          :extruder-target="store.status.extruder?.target"
          :extruder-series="store.temperatureSeries.extruder"
          :bed-current="store.status.heater_bed?.temperature"
          :bed-target="store.status.heater_bed?.target"
          :bed-series="store.temperatureSeries.heater_bed"
          :latest-event-time="store.latestEventTime"
          :latest-event-received-at="store.latestEventReceivedAt"
          @select="openHeaterPanel"
        />

        <TemperatureCard
          v-else
          title="Extruder"
          color="#ff5d68"
          :current="store.status.extruder?.temperature"
          :target="store.status.extruder?.target"
          :series="store.temperatureSeries.extruder"
          :latest-event-time="store.latestEventTime"
          :latest-event-received-at="store.latestEventReceivedAt"
          interactive
          :disabled="store.motionCommandActive"
          @click="openHeaterPanel('extruder')"
        />
      </section>

      <section class="section-grid desktop-temperature-section">
        <TemperatureCard
          title="Extruder"
          color="#ff5d68"
          :current="store.status.extruder?.temperature"
          :target="store.status.extruder?.target"
          :series="store.temperatureSeries.extruder"
          :latest-event-time="store.latestEventTime"
          :latest-event-received-at="store.latestEventReceivedAt"
          interactive
          :disabled="store.motionCommandActive"
          @click="openHeaterPanel('extruder')"
        />

        <TemperatureCard
          v-if="store.hasBed"
          title="Heated Bed"
          color="#46a7ff"
          :current="store.status.heater_bed?.temperature"
          :target="store.status.heater_bed?.target"
          :series="store.temperatureSeries.heater_bed"
          :latest-event-time="store.latestEventTime"
          :latest-event-received-at="store.latestEventReceivedAt"
          interactive
          :disabled="store.motionCommandActive"
          @click="openHeaterPanel('heater_bed')"
        />
      </section>

      <QuickActionGrid
        :has-fan="store.hasFan"
        :command-busy="store.commandBusy"
        :active-commands="store.activeCommands"
        :recent-command="store.recentCommand"
        :is-fully-homed="store.isFullyHomed"
        :is-z-tilt-complete="store.isZTiltComplete"
        :motion-command-active="store.motionCommandActive"
        :disabled="store.isPrintControllable"
        :is-printing="store.isPrinting"
        :show-machine-card="!store.isPrintControllable"
        @action="handleAction"
      >
        <SensorOverviewCard
          v-if="showSensorOverview"
          :open="isSensorOverviewOpen"
          :sensors="sensorOverviewSensors"
          :total-count="sensorOverviewSensors.length"
          :latest-event-time="store.latestEventTime"
          :latest-event-received-at="store.latestEventReceivedAt"
          @open="openSensorOverview"
          @close="isSensorOverviewOpen = false"
        />
      </QuickActionGrid>

      <ConnectionPanel
        :open="isConnectionPanelOpen"
        :printer-id="store.activePrinterId"
        @close="isConnectionPanelOpen = false"
      />
      <HeatPanel
        :open="activeHeater !== null"
        :heater="activeHeater"
        :disabled="store.motionCommandActive"
        @close="activeHeater = null"
      />
      <ExtrudePanel :open="isExtrudePanelOpen" @close="isExtrudePanelOpen = false" />
      <MovePanel :open="isMovePanelOpen" @close="isMovePanelOpen = false" />
      <ShutdownPanel
        :open="isShutdownPanelOpen"
        @close="isShutdownPanelOpen = false"
        @confirmed="handleShutdownConfirmed"
      />
      <CancelPrintPanel
        :open="isCancelPrintPanelOpen"
        @close="isCancelPrintPanelOpen = false"
        @confirmed="handleCancelPrintConfirmed"
      />
      <CoolingPanel :open="isCoolingPanelOpen" @close="isCoolingPanelOpen = false" />
    </template>

    <section v-else class="offline-state">
      <strong>Printer unavailable</strong>
      <p>{{ offlineMessage }}</p>
      <button class="topbar-button offline-action" type="button" @click="openPrinterList">
        Back
      </button>
    </section>
  </div>
</template>

<style scoped>
.print-view {
  display: grid;
  align-content: start;
  gap: 1rem;
  min-height: 100%;
}

.print-helper {
  display: grid;
  gap: 0.45rem;
  padding: 1.1rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(18, 23, 37, 0.96), rgba(10, 13, 22, 0.98));
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.22);
}

.helper-button {
  width: fit-content;
  min-width: 12rem;
  margin-top: 0.35rem;
  border: 0;
  border-radius: 999px;
  padding: 0.85rem 1.05rem;
  background: linear-gradient(135deg, #46a7ff, #2c7fd8);
  color: #f5f7ff;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.helper-button.secondary {
  background: linear-gradient(135deg, #e7edf9, #c5d2ec);
  color: #111727;
}

.helper-button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.helper-error {
  margin: 0.2rem 0 0;
  color: #ff8495;
}

.topbar,
.topbar-actions {
  display: flex;
  align-items: center;
}

.topbar {
  justify-content: space-between;
  gap: 0.9rem;
  min-height: 2.8rem;
}

.topbar-button,
.printer-trigger {
  border: 0;
  background: rgba(255, 255, 255, 0.08);
  color: #f5f7ff;
  transition:
    transform 140ms ease,
    background-color 140ms ease,
    color 140ms ease,
    box-shadow 140ms ease,
    opacity 140ms ease;
}

.topbar-button {
  width: 2.8rem;
  height: 2.8rem;
  border-radius: 999px;
  font-size: 1.2rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.topbar-button:hover,
.topbar-button:focus-visible {
  background: rgba(255, 255, 255, 0.14);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08);
}

.topbar-button:active {
  transform: scale(0.94);
}

.topbar-button:focus-visible,
.printer-trigger:focus-visible {
  outline: none;
  box-shadow:
    0 0 0 2px rgba(9, 13, 24, 0.92),
    0 0 0 4px rgba(70, 167, 255, 0.5);
}

.topbar-icon {
  width: 1.2rem;
  height: 1.2rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.printer-summary {
  flex: 1;
  min-width: 0;
}

.topbar-label {
  margin: 0;
  color: #7c88a9;
  font-size: 0.78rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.printer-trigger {
  margin-top: 0.15rem;
  padding: 0;
  background: transparent;
  font-size: 1.2rem;
  font-weight: 700;
  text-align: left;
  line-height: 1.1;
  cursor: pointer;
}

.printer-trigger:hover,
.printer-trigger:focus-visible {
  color: #ffffff;
  text-shadow: 0 0 18px rgba(255, 255, 255, 0.16);
}

.printer-trigger:active {
  transform: translateY(1px);
}

.topbar-actions {
  gap: 0.7rem;
}

.mobile-only {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.status-pill {
  padding: 0.7rem 1rem;
  border-radius: 999px;
  font-weight: 700;
}

.status-pill.success {
  background: rgba(50, 222, 97, 0.14);
  color: #5af182;
}

.status-pill.warning {
  background: rgba(255, 190, 73, 0.14);
  color: #ffd068;
}

.status-pill.danger {
  background: rgba(255, 90, 109, 0.14);
  color: #ff8495;
}

.eyebrow,
.print-helper h2,
.print-helper p {
  margin: 0;
}

.eyebrow {
  color: #56f07d;
  font-size: 0.82rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.print-helper p:last-child {
  color: #a9b2cf;
  line-height: 1.5;
}

.section-grid {
  display: grid;
  gap: 0.9rem;
}

.offline-state {
  display: grid;
  justify-items: start;
  gap: 0.75rem;
  padding: 1.2rem;
  border: 1px solid rgba(122, 140, 180, 0.18);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(19, 24, 38, 0.98), rgba(10, 13, 22, 0.98));
}

.offline-state strong,
.offline-state p {
  margin: 0;
}

.offline-state p {
  color: #a9b2cf;
}

.offline-action {
  padding-inline: 1rem;
  width: auto;
}

.desktop-temperature-section {
  display: none;
}

@media (min-width: 720px) {
  .mobile-only {
    display: none;
  }

  .mobile-temperature-section {
    display: none;
  }

  .desktop-temperature-section {
    display: grid;
  }

  .section-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
