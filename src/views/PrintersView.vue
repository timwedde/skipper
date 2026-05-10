<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import ConnectionPanel from '../components/ConnectionPanel.vue'
import { useFullscreen } from '../composables/useFullscreen'
import { MoonrakerClient } from '../services/moonraker'
import { usePrinterStore } from '../stores/printer'
import type { ConnectionProfile, PrintMetadata, PrinterObjectMap } from '../types/moonraker'
import { measureInteractionPhaseOnNextFrame, startInteractionMeasure } from '../utils/performance'
import { resolveCurrentLayer, resolveTotalLayer } from '../utils/print-layers'

const router = useRouter()
const route = useRoute()
const store = usePrinterStore()
const { isFullscreen, toggle: toggleFullscreen } = useFullscreen()
const isEditMode = ref(false)
const isConnectionPanelOpen = ref(false)
const editingPrinterId = ref<string | null>(null)
const pendingRemovalPrinterId = ref<string | null>(null)
const overviewState = ref<Record<string, PrinterOverviewState>>({})
let refreshTimer: number | null = null
let scheduledRefreshFrame: number | null = null
let overviewRefreshGeneration = 0

const OVERVIEW_PROBE_CONCURRENCY = 3
const THUMBNAIL_PROBE_CONCURRENCY = 2

const printerCards = computed(() =>
  store.printers.map((printer) => {
    const isActive = store.activePrinterId === printer.id
    const cachedState = overviewState.value[printer.id] ?? null
    const liveState =
      isActive && store.isConnected
        ? { ...buildActivePrinterState(), thumbnailUrl: cachedState?.thumbnailUrl ?? '' }
        : cachedState
    const status = getPrinterStatus(liveState)

    return {
      id: printer.id,
      name: printer.profile.name || printer.profile.host || 'Unnamed printer',
      endpoint: printer.profile.host
        ? `${printer.profile.useTls ? 'https' : 'http'}://${printer.profile.host}:${printer.profile.port}`
        : 'No endpoint configured',
      statusLabel: status.label,
      statusTone: status.tone,
      progress:
        liveState?.hasActivePrint && typeof liveState.progress === 'number'
          ? Math.round(liveState.progress * 100)
          : null,
      eta:
        typeof liveState?.etaSeconds === 'number' && liveState.etaSeconds > 0
          ? formatDuration(liveState.etaSeconds)
          : null,
      layers:
        liveState?.currentLayer !== null && liveState?.currentLayer !== undefined
          ? liveState.totalLayer !== null && liveState.totalLayer !== undefined
            ? `${liveState.currentLayer} / ${liveState.totalLayer}`
            : `${liveState.currentLayer}`
          : null,
      nozzleTemp:
        typeof liveState?.nozzleTemp === 'number' ? formatTemperature(liveState.nozzleTemp) : null,
      bedTemp: typeof liveState?.bedTemp === 'number' ? formatTemperature(liveState.bedTemp) : null,
      thumbnailUrl: liveState?.thumbnailUrl ?? '',
      canOpen: status.tone !== 'offline',
      active: isActive,
    }
  }),
)

watch(
  () =>
    JSON.stringify(
      store.printers.map((printer) => ({
        id: printer.id,
        profile: printer.profile,
      })),
    ),
  () => {
    scheduleOverviewRefresh()
  },
)

onMounted(() => {
  measureInteractionPhaseOnNextFrame('openPrinterList', 'view-visible', true)
  scheduleOverviewRefresh()
  refreshTimer = window.setInterval(() => {
    scheduleOverviewRefresh()
  }, 15000)
})

onBeforeUnmount(() => {
  overviewRefreshGeneration += 1

  if (scheduledRefreshFrame !== null) {
    window.cancelAnimationFrame(scheduledRefreshFrame)
    scheduledRefreshFrame = null
  }

  if (refreshTimer !== null) {
    window.clearInterval(refreshTimer)
    refreshTimer = null
  }

  revokeOverviewThumbnailUrls(overviewState.value)
})

function openPrinter(printerId: string, canOpen: boolean) {
  if (isEditMode.value || !canOpen) {
    return
  }

  startInteractionMeasure('openPrinter')
  void router.push(`/printer/${printerId}/print`)
}

function handleSaved(printerId: string) {
  isConnectionPanelOpen.value = false
  isEditMode.value = false
  editingPrinterId.value = null
  pendingRemovalPrinterId.value = null
  void refreshOverviewStateForPrinter(printerId)
}

function openAddPrinterPanel() {
  editingPrinterId.value = null
  isConnectionPanelOpen.value = true
}

function openEditPrinterPanel(printerId: string) {
  editingPrinterId.value = printerId
  isConnectionPanelOpen.value = true
}

function closeConnectionPanel() {
  isConnectionPanelOpen.value = false
  editingPrinterId.value = null
}

function handleConnectionActionClick(event: MouseEvent, action: () => void) {
  event.stopPropagation()
  action()
}

function toggleEditMode() {
  isEditMode.value = !isEditMode.value
  if (!isEditMode.value) {
    pendingRemovalPrinterId.value = null
  }
}

function requestRemoval(printerId: string) {
  pendingRemovalPrinterId.value = printerId
}

function cancelRemoval() {
  pendingRemovalPrinterId.value = null
}

async function confirmRemoval(printerId: string) {
  const { removed, removedWasActive } = store.removePrinter(printerId)

  if (!removed) {
    pendingRemovalPrinterId.value = null
    return
  }

  const nextState = { ...overviewState.value }
  revokeOverviewThumbnailUrls({ [printerId]: nextState[printerId] })
  delete nextState[printerId]
  overviewState.value = nextState
  pendingRemovalPrinterId.value = null

  if (removedWasActive && typeof route.params.printerId === 'string') {
    await router.replace('/printers')
  }
}

const pendingRemovalPrinterName = computed(() => {
  if (!pendingRemovalPrinterId.value) {
    return ''
  }

  const printer = store.printers.find((entry) => entry.id === pendingRemovalPrinterId.value)
  return printer?.profile.name || printer?.profile.host || 'this printer'
})

function getPrinterStatus(state: PrinterOverviewState | null) {
  if (!state?.reachable) {
    return { label: 'Offline', tone: 'offline' }
  }

  const klippyState = state.klippyState.toLowerCase()
  const printState = state.printState.toLowerCase()

  if (klippyState.includes('shutdown')) {
    return { label: 'Shutdown', tone: 'warning' }
  }

  if (klippyState.includes('startup')) {
    return { label: 'Restarting', tone: 'warning' }
  }

  if (klippyState.includes('error')) {
    return { label: 'Attention', tone: 'warning' }
  }

  if (printState.includes('print')) {
    return { label: 'Printing', tone: 'printing' }
  }

  if (printState.includes('pause')) {
    return { label: 'Paused', tone: 'paused' }
  }

  if (printState.includes('error') || printState.includes('shutdown')) {
    return { label: 'Attention', tone: 'warning' }
  }

  return { label: 'Idle', tone: 'idle' }
}

function scheduleOverviewRefresh() {
  if (scheduledRefreshFrame !== null) {
    window.cancelAnimationFrame(scheduledRefreshFrame)
  }

  scheduledRefreshFrame = window.requestAnimationFrame(() => {
    scheduledRefreshFrame = null
    void refreshOverviewStates()
  })
}

async function refreshOverviewStates() {
  const generation = ++overviewRefreshGeneration
  const printers = [...store.printers]
  syncOverviewPrinterIds(printers.map((printer) => printer.id))

  const enrichmentQueue = await mapWithConcurrency(
    printers,
    OVERVIEW_PROBE_CONCURRENCY,
    async (printer) => {
      const result = await probePrinterStatus(printer.profile)

      if (!isCurrentOverviewRefresh(generation)) {
        return null
      }

      const currentState = overviewState.value[printer.id]
      setOverviewPrinterState(printer.id, {
        ...result.state,
        thumbnailPath: result.needsEnrichment ? (currentState?.thumbnailPath ?? '') : '',
        thumbnailUrl: result.needsEnrichment ? (currentState?.thumbnailUrl ?? '') : '',
      })

      return result.needsEnrichment ? { printerId: printer.id, profile: printer.profile } : null
    },
  )

  if (!isCurrentOverviewRefresh(generation)) {
    return
  }

  const printersToEnrich = enrichmentQueue.filter(
    (entry): entry is { printerId: string; profile: ConnectionProfile } => entry !== null,
  )

  if (printersToEnrich.length === 0) {
    return
  }

  requestAnimationFrame(() => {
    if (!isCurrentOverviewRefresh(generation)) {
      return
    }

    void enrichOverviewStates(printersToEnrich, generation)
  })
}

async function refreshOverviewStateForPrinter(printerId: string) {
  const printer = store.printers.find((entry) => entry.id === printerId)

  if (!printer) {
    const nextState = { ...overviewState.value }
    revokeOverviewThumbnailUrls({ [printerId]: nextState[printerId] })
    delete nextState[printerId]
    overviewState.value = nextState
    return
  }

  const generation = ++overviewRefreshGeneration
  const result = await probePrinterStatus(printer.profile)

  if (!isCurrentOverviewRefresh(generation)) {
    return
  }

  const currentState = overviewState.value[printerId]
  setOverviewPrinterState(printerId, {
    ...result.state,
    thumbnailPath: result.needsEnrichment ? (currentState?.thumbnailPath ?? '') : '',
    thumbnailUrl: result.needsEnrichment ? (currentState?.thumbnailUrl ?? '') : '',
  })

  if (!result.needsEnrichment) {
    return
  }

  requestAnimationFrame(() => {
    if (!isCurrentOverviewRefresh(generation)) {
      return
    }

    void enrichOverviewStates([{ printerId, profile: printer.profile }], generation)
  })
}

async function probePrinterStatus(profile: ConnectionProfile) {
  if (!profile.host) {
    return { state: buildOfflineState(), needsEnrichment: false }
  }

  const client = new MoonrakerClient(profile)

  try {
    await client.getAccessInfo()

    if (profile.authMode === 'password') {
      if (!profile.password) {
        return { state: buildOfflineState(), needsEnrichment: false }
      }

      await client.login()
    }

    const [printerInfo, result] = await Promise.all([
      client.getPrinterInfo(),
      client.queryObjects({
        webhooks: null,
        print_stats: null,
        virtual_sdcard: ['progress', 'file_position', 'is_active'],
        display_status: ['progress'],
        gcode_move: ['gcode_position'],
        extruder: ['temperature'],
        heater_bed: ['temperature'],
      }),
    ])

    const filename = result.status.print_stats?.filename ?? ''

    return {
      state: buildOverviewState(printerInfo.state, result.status, null),
      needsEnrichment: Boolean(filename),
    }
  } catch {
    return { state: buildOfflineState(), needsEnrichment: false }
  }
}

async function enrichOverviewStates(
  printers: Array<{ printerId: string; profile: ConnectionProfile }>,
  generation: number,
) {
  await mapWithConcurrency(
    printers,
    THUMBNAIL_PROBE_CONCURRENCY,
    async ({ printerId, profile }) => {
      const nextState = await enrichOverviewState(printerId, profile)

      if (!nextState) {
        return
      }

      if (!isCurrentOverviewRefresh(generation)) {
        if (
          nextState.thumbnailUrl &&
          nextState.thumbnailUrl !== overviewState.value[printerId]?.thumbnailUrl
        ) {
          URL.revokeObjectURL(nextState.thumbnailUrl)
        }
        return
      }

      setOverviewPrinterState(printerId, nextState)
    },
  )
}

async function enrichOverviewState(printerId: string, profile: ConnectionProfile) {
  const currentState = overviewState.value[printerId]
  if (!currentState?.reachable || !profile.host) {
    return null
  }

  const client = new MoonrakerClient(profile)

  try {
    await client.getAccessInfo()

    if (profile.authMode === 'password') {
      if (!profile.password) {
        return {
          ...currentState,
          currentLayer: null,
          totalLayer: null,
          thumbnailPath: '',
          thumbnailUrl: '',
        }
      }

      await client.login()
    }

    const statusResult = await client.queryObjects({
      webhooks: null,
      print_stats: null,
      virtual_sdcard: ['progress', 'file_position', 'is_active'],
      display_status: ['progress'],
      gcode_move: ['gcode_position'],
      extruder: ['temperature'],
      heater_bed: ['temperature'],
    })
    const filename = statusResult.status.print_stats?.filename ?? ''

    if (!filename) {
      return {
        ...buildOverviewState(currentState.klippyState, statusResult.status, null),
        thumbnailPath: '',
        thumbnailUrl: '',
      }
    }

    const metadata = await client.getMetadata(filename).catch(() => null)
    const thumbnailPath = metadata ? getThumbnailPath(filename, metadata.thumbnails) : ''
    let thumbnailUrl = currentState.thumbnailPath === thumbnailPath ? currentState.thumbnailUrl : ''

    if (!thumbnailUrl && thumbnailPath) {
      thumbnailUrl = await client
        .downloadFile('gcodes', thumbnailPath)
        .then((blob) => URL.createObjectURL(blob))
        .catch(() => '')
    }

    return {
      ...buildOverviewState(currentState.klippyState, statusResult.status, metadata, thumbnailUrl),
      thumbnailPath,
      thumbnailUrl,
    }
  } catch {
    return null
  }
}

function buildActivePrinterState(): PrinterOverviewState {
  return {
    reachable: true,
    klippyState: store.serverInfo?.klippy_state ?? 'ready',
    printState: store.printState,
    hasActivePrint: store.isPrinting || store.isPaused || store.isQueueStarting,
    progress: store.progress,
    etaSeconds: store.etaSeconds,
    currentLayer: store.currentLayer,
    totalLayer: store.totalLayer,
    nozzleTemp: store.status.extruder?.temperature,
    bedTemp: store.hasBed ? store.status.heater_bed?.temperature : null,
    thumbnailPath: '',
    thumbnailUrl: '',
  }
}

function buildOverviewState(
  klippyState: string,
  status: PrinterObjectMap,
  metadata: PrintMetadata | null,
  thumbnailUrl = '',
): PrinterOverviewState {
  const progress = status.virtual_sdcard?.progress ?? status.display_status?.progress ?? null
  const printState = status.print_stats?.state ?? status.webhooks?.state ?? 'idle'
  const hasActivePrint =
    printState.toLowerCase().includes('print') ||
    printState.toLowerCase().includes('pause') ||
    status.virtual_sdcard?.is_active === true
  const printDuration = status.print_stats?.print_duration ?? 0
  const etaSeconds =
    hasActivePrint && typeof progress === 'number' && progress > 0
      ? Math.max(printDuration / progress - printDuration, 0)
      : null

  return {
    reachable: true,
    klippyState,
    printState,
    hasActivePrint,
    progress,
    etaSeconds,
    currentLayer: resolveCurrentLayer(status, metadata),
    totalLayer: resolveTotalLayer(status, metadata),
    nozzleTemp: status.extruder?.temperature,
    bedTemp: status.heater_bed?.temperature ?? null,
    thumbnailPath: '',
    thumbnailUrl,
  }
}

function buildOfflineState(): PrinterOverviewState {
  return {
    reachable: false,
    klippyState: 'offline',
    printState: 'offline',
    hasActivePrint: false,
    progress: null,
    etaSeconds: null,
    currentLayer: null,
    totalLayer: null,
    nozzleTemp: null,
    bedTemp: null,
    thumbnailPath: '',
    thumbnailUrl: '',
  }
}

function getThumbnailPath(
  filename: string,
  thumbnails: Array<{ width: number; height: number; relative_path: string }> | undefined,
) {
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

function revokeOverviewThumbnailUrls(states: Record<string, PrinterOverviewState | undefined>) {
  for (const state of Object.values(states)) {
    if (state?.thumbnailUrl) {
      URL.revokeObjectURL(state.thumbnailUrl)
    }
  }
}

function setOverviewPrinterState(printerId: string, nextState: PrinterOverviewState) {
  const previousState = overviewState.value[printerId]

  if (
    previousState?.thumbnailUrl &&
    previousState.thumbnailUrl !== nextState.thumbnailUrl &&
    previousState.thumbnailPath !== nextState.thumbnailPath
  ) {
    URL.revokeObjectURL(previousState.thumbnailUrl)
  }

  overviewState.value = {
    ...overviewState.value,
    [printerId]: nextState,
  }
}

function syncOverviewPrinterIds(printerIds: string[]) {
  const validPrinterIds = new Set(printerIds)
  const nextState = { ...overviewState.value }
  let changed = false

  for (const [printerId, state] of Object.entries(nextState)) {
    if (validPrinterIds.has(printerId)) {
      continue
    }

    if (state.thumbnailUrl) {
      URL.revokeObjectURL(state.thumbnailUrl)
    }

    delete nextState[printerId]
    changed = true
  }

  if (changed) {
    overviewState.value = nextState
  }
}

function isCurrentOverviewRefresh(generation: number) {
  return generation === overviewRefreshGeneration
}

async function mapWithConcurrency<TItem, TResult>(
  items: TItem[],
  concurrency: number,
  task: (item: TItem, index: number) => Promise<TResult>,
) {
  const results = Array.from({ length: items.length }) as TResult[]
  let nextIndex = 0

  async function worker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex
      nextIndex += 1
      results[currentIndex] = await task(items[currentIndex]!, currentIndex)
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()))

  return results
}

function formatDuration(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)

  if (hours > 0) {
    return `${hours}h ${minutes}m`
  }

  return `${minutes}m`
}

function formatTemperature(value: number | undefined) {
  return typeof value === 'number' ? `${value.toFixed(1)}°C` : '—'
}

type PrinterOverviewState = {
  reachable: boolean
  klippyState: string
  printState: string
  hasActivePrint: boolean
  progress: number | null
  etaSeconds: number | null
  currentLayer: number | null
  totalLayer: number | null
  nozzleTemp: number | null | undefined
  bedTemp: number | null | undefined
  thumbnailPath: string
  thumbnailUrl: string
}
</script>

<template>
  <div class="printers-view">
    <header class="topbar">
      <div class="topbar-left">
        <div class="topbar-icon-shell" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M7 8V4h10v4" />
            <path d="M6 17H5a2 2 0 0 1-2-2v-5a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v5a2 2 0 0 1-2 2h-1" />
            <path d="M7 14h10v6H7z" />
          </svg>
        </div>

        <div class="topbar-title">
          <h1>Printers</h1>
        </div>
      </div>

      <button class="topbar-button mobile-only" type="button" @click="toggleFullscreen">
        <svg v-if="isFullscreen" class="topbar-icon" viewBox="0 0 24 24" aria-hidden="true">
          <polyline points="4 14 10 14 10 20" />
          <polyline points="20 10 14 10 14 4" />
          <line x1="14" y1="10" x2="21" y2="3" />
          <line x1="3" y1="21" x2="10" y2="14" />
        </svg>
        <svg v-else class="topbar-icon" viewBox="0 0 24 24" aria-hidden="true">
          <polyline points="15 3 21 3 21 9" />
          <polyline points="9 21 3 21 3 15" />
          <line x1="14" y1="10" x2="21" y2="3" />
          <line x1="3" y1="21" x2="10" y2="14" />
        </svg>
      </button>

      <div class="topbar-actions">
        <button
          v-if="isEditMode"
          class="topbar-button add-printer"
          type="button"
          @click="openAddPrinterPanel"
          aria-label="Add printer"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5v14" />
            <path d="M5 12h14" />
          </svg>
        </button>

        <button class="topbar-button edit-toggle" type="button" @click="toggleEditMode">
          {{ isEditMode ? 'Done' : 'Edit' }}
        </button>
      </div>
    </header>

    <section v-if="printerCards.length > 0" class="printer-list">
      <article
        v-for="printer in printerCards"
        :key="printer.id"
        class="printer-card"
        :class="[`tone-${printer.statusTone}`, { active: printer.active, editing: isEditMode }]"
        @click="openPrinter(printer.id, printer.canOpen)"
        @keydown.enter="openPrinter(printer.id, printer.canOpen)"
        @keydown.space.prevent="openPrinter(printer.id, printer.canOpen)"
        :tabindex="printer.canOpen ? 0 : -1"
        :aria-disabled="!printer.canOpen"
        role="button"
      >
        <div class="media-shell" :class="{ 'edit-surface': isEditMode }">
          <button
            v-if="isEditMode"
            class="surface-action"
            type="button"
            aria-label="Edit printer"
            @click="handleConnectionActionClick($event, () => openEditPrinterPanel(printer.id))"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
            </svg>
          </button>

          <img
            v-else-if="printer.thumbnailUrl"
            class="media-thumbnail"
            :src="printer.thumbnailUrl"
            :alt="`${printer.name} thumbnail`"
          />
          <div v-else class="media-badge">{{ printer.name.slice(0, 1).toUpperCase() }}</div>
        </div>

        <div class="card-body">
          <div class="card-header">
            <div>
              <strong>{{ printer.name }}</strong>
              <p class="status-row">
                <span class="status-dot"></span>
                {{ printer.statusLabel }}
              </p>
            </div>
          </div>

          <div v-if="printer.progress !== null" class="progress-row">
            <div class="progress-track">
              <span class="progress-fill" :style="{ width: `${printer.progress}%` }"></span>
            </div>
            <span class="progress-value">{{ printer.progress }}%</span>
          </div>

          <div class="metric-row">
            <template v-if="printer.eta && printer.layers">
              <div class="metric-pill">
                <span class="metric-icon">◷</span>
                <div>
                  <strong>{{ printer.eta }}</strong>
                  <small>left</small>
                </div>
              </div>

              <div class="metric-pill">
                <span class="metric-icon">▤</span>
                <div>
                  <strong>{{ printer.layers }}</strong>
                  <small>layers</small>
                </div>
              </div>
            </template>

            <template v-else-if="printer.nozzleTemp">
              <div class="metric-pill">
                <span class="metric-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d="M9 4.5h6" />
                    <path d="M8 4.5h8v5l-2.25 3.25v2.25l-1.75 2.5-1.75-2.5v-2.25L8 9.5Z" />
                    <path d="M11 17.5h2" />
                    <path d="M12 20v.5" />
                    <path d="M9 8h6" />
                  </svg>
                </span>
                <div>
                  <strong>{{ printer.nozzleTemp }}</strong>
                  <small>Nozzle</small>
                </div>
              </div>

              <div v-if="printer.bedTemp" class="metric-pill">
                <span class="metric-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d="M4 9.5h16" />
                    <path d="M6 9.5v5h12v-5" />
                    <path d="M8 14.5v1.5" />
                    <path d="M12 14.5v1.5" />
                    <path d="M16 14.5v1.5" />
                    <path d="M8 5.5c0 1-.75 1.4-.75 2.4S8 9.3 8 10.3" />
                    <path d="M12 4.5c0 1-.75 1.4-.75 2.4S12 8.3 12 9.3" />
                    <path d="M16 5.5c0 1-.75 1.4-.75 2.4S16 9.3 16 10.3" />
                  </svg>
                </span>
                <div>
                  <strong>{{ printer.bedTemp }}</strong>
                  <small>Bed</small>
                </div>
              </div>

              <div v-else class="metric-pill wide">
                <div>
                  <strong>{{ printer.endpoint }}</strong>
                  <small>Endpoint</small>
                </div>
              </div>
            </template>

            <template v-else>
              <div class="metric-pill wide">
                <div>
                  <strong>{{ printer.endpoint }}</strong>
                  <small>Saved locally on this device</small>
                </div>
              </div>
            </template>
          </div>
        </div>

        <div class="card-rail" :class="{ 'delete-surface': isEditMode }">
          <button
            v-if="isEditMode"
            class="surface-action"
            type="button"
            aria-label="Remove printer"
            @click="handleConnectionActionClick($event, () => requestRemoval(printer.id))"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 6h18" />
              <path d="M8 6V4h8v2" />
              <path d="M19 6l-1 14H6L5 6" />
              <path d="M10 11v6" />
              <path d="M14 11v6" />
            </svg>
          </button>

          <svg v-else viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </div>
      </article>
    </section>

    <section v-else class="empty-state">
      <strong>No printers registered yet</strong>
      <p>Add your first Moonraker printer to start using the control pages on this device.</p>
    </section>

    <ConnectionPanel
      :open="isConnectionPanelOpen"
      :printer-id="editingPrinterId"
      :dismissible="true"
      @close="closeConnectionPanel"
      @saved="handleSaved"
    />

    <div v-if="pendingRemovalPrinterId" class="dialog-backdrop" @click.self="cancelRemoval">
      <section class="dialog">
        <header class="dialog-header">
          <div>
            <p class="eyebrow">Remove Printer</p>
            <h2>Delete {{ pendingRemovalPrinterName }}</h2>
          </div>
          <button class="ghost-button" type="button" @click="cancelRemoval">Cancel</button>
        </header>

        <p class="dialog-copy">
          This removes the printer from this device. You can add it again later with the same
          connection details.
        </p>

        <div class="dialog-actions">
          <button
            class="danger-button"
            type="button"
            @click="confirmRemoval(pendingRemovalPrinterId)"
          >
            Remove
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.printers-view {
  --destructive-accent: #ff5d68;
  --destructive-accent-hover: #ff737c;
  --destructive-shadow: rgba(255, 93, 104, 0.24);
  --destructive-focus-ring: rgba(255, 93, 104, 0.45);
  --print-accent-start: #1fce72;
  --print-accent-end: #10975f;
  --print-accent-foreground: #04150d;
}

.printers-view {
  display: grid;
  gap: 1rem;
  align-content: start;
}

.topbar,
.topbar-left,
.topbar-actions {
  display: flex;
  align-items: center;
}

.topbar {
  justify-content: space-between;
  gap: 0.9rem;
  min-height: 2.8rem;
}

.topbar-left {
  gap: 0.9rem;
  flex: 1;
  min-width: 0;
}

.topbar-icon-shell {
  display: grid;
  place-items: center;
  width: 2.8rem;
  height: 2.8rem;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  color: #f5f7ff;
}

.topbar-icon-shell svg,
.topbar-button svg,
.card-rail svg {
  width: 1.2rem;
  height: 1.2rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.topbar-title {
  min-width: 0;
}

h1,
.empty-state p,
.status-row,
.metric-pill strong,
.metric-pill small {
  margin: 0;
}

h1 {
  font-size: 1.2rem;
  font-weight: 700;
  line-height: 1.1;
}

.topbar-button {
  width: 2.8rem;
  height: 2.8rem;
  border: 0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  color: #f5f7ff;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition:
    transform 140ms ease,
    background-color 140ms ease,
    color 140ms ease,
    box-shadow 140ms ease,
    opacity 140ms ease;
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
.printer-card:focus-visible,
.surface-action:focus-visible,
.ghost-button:focus-visible {
  outline: none;
  box-shadow:
    0 0 0 2px rgba(9, 13, 24, 0.92),
    0 0 0 4px rgba(70, 167, 255, 0.5);
}

.danger-button:focus-visible,
.card-rail.delete-surface .surface-action:focus-visible {
  outline: none;
  box-shadow:
    0 0 0 2px rgba(9, 13, 24, 0.92),
    0 0 0 4px var(--destructive-focus-ring);
}

.topbar-button.add-printer {
  background: rgba(71, 211, 94, 0.14);
  color: #47d35e;
  margin-right: 0.7rem;
}

.topbar-button.add-printer:hover,
.topbar-button.add-printer:focus-visible {
  background: rgba(71, 211, 94, 0.22);
  color: #6ef07c;
  box-shadow:
    0 0 0 2px rgba(9, 13, 24, 0.92),
    0 0 0 4px rgba(71, 211, 94, 0.34),
    0 0 0 5px rgba(71, 211, 94, 0.16),
    0 0 24px rgba(71, 211, 94, 0.18);
}

.topbar-button.edit-toggle {
  width: auto;
  padding: 0 1rem;
  font-weight: 700;
}

.printer-list {
  display: grid;
  gap: 1rem;
}

.printer-card {
  display: grid;
  grid-template-columns: minmax(5.8rem, 7rem) minmax(0, 1fr) 4rem;
  gap: 0.85rem;
  align-items: stretch;
  width: 100%;
  min-height: 10.5rem;
  padding: 0.85rem;
  border: 1px solid rgba(112, 130, 168, 0.14);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(18, 23, 37, 0.98), rgba(12, 16, 27, 0.98));
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    transform 160ms ease,
    border-color 160ms ease,
    box-shadow 160ms ease,
    background 160ms ease,
    opacity 160ms ease;
}

.printer-card.editing {
  cursor: default;
}

.printer-card[aria-disabled='true'] {
  cursor: default;
}

.printer-card.active {
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.03);
}

.printer-card:not(.editing):not([aria-disabled='true']):hover,
.printer-card:not(.editing):not([aria-disabled='true']):focus-visible {
  border-color: rgba(112, 130, 168, 0.28);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.04);
}

.media-shell {
  display: grid;
  place-items: center;
  min-height: 7.2rem;
  border-radius: 1.15rem;
  background: linear-gradient(180deg, rgba(44, 51, 68, 0.92), rgba(31, 37, 50, 0.98));
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.04);
}

.media-thumbnail {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  object-fit: cover;
}

.media-shell.edit-surface {
  background: #ffd04d;
  color: #3a2a00;
  box-shadow: none;
}

.surface-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 7.2rem;
  height: 100%;
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: inherit;
  cursor: pointer;
  transition:
    transform 140ms ease,
    background-color 140ms ease,
    box-shadow 140ms ease,
    opacity 140ms ease;
}

.surface-action:hover,
.surface-action:focus-visible {
  background: rgba(255, 255, 255, 0.08);
}

.surface-action:active {
  transform: scale(0.97);
}

.surface-action svg {
  width: 1.2rem;
  height: 1.2rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.media-badge {
  display: grid;
  place-items: center;
  width: 3.35rem;
  height: 3.35rem;
  border-radius: 0.95rem;
  background: rgba(255, 255, 255, 0.08);
  color: #f5f7ff;
  font-size: 1.65rem;
  font-weight: 800;
}

.card-body {
  display: grid;
  min-width: 0;
  gap: 0.65rem;
  padding: 0.05rem 0;
}

.card-header {
  display: flex;
  gap: 0.65rem;
  align-items: flex-start;
  justify-content: space-between;
}

.card-header strong {
  display: block;
  font-size: clamp(1.15rem, 4vw, 1.7rem);
  line-height: 1.05;
}

.status-row {
  gap: 0.5rem;
  margin-top: 0.35rem;
  font-size: 0.85rem;
  font-weight: 600;
}

.status-dot {
  width: 0.72rem;
  height: 0.72rem;
  border-radius: 50%;
  background: currentColor;
  box-shadow: 0 0 18px currentColor;
}

.tone-printing .status-row,
.tone-printing .progress-value,
.tone-printing .progress-fill {
  color: #47d35e;
}

.tone-printing .card-rail {
  color: var(--print-accent-foreground);
  background: linear-gradient(135deg, var(--print-accent-start), var(--print-accent-end));
}

.tone-printing .card-rail svg {
  color: var(--print-accent-foreground);
}

.tone-paused .status-row,
.tone-paused .progress-value,
.tone-paused .progress-fill {
  color: #f7a132;
}

.tone-paused .card-rail {
  color: #f7a132;
  background: rgba(247, 161, 50, 0.18);
}

.tone-idle .status-row,
.tone-idle .card-rail {
  color: #39a0ff;
}

.tone-idle .card-rail {
  background: #39a0ff;
}

.printer-card .card-rail.delete-surface {
  border-radius: 1.15rem;
  background: var(--destructive-accent);
  color: #fff3f5;
}

.tone-offline .status-row,
.tone-offline .card-rail,
.tone-saved .status-row,
.tone-saved .card-rail,
.tone-warning .status-row,
.tone-warning .card-rail {
  color: #9aa3bc;
}

.tone-offline .card-rail,
.tone-saved .card-rail,
.tone-warning .card-rail {
  background: rgba(154, 163, 188, 0.18);
}

.dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: rgba(2, 4, 10, 0.72);
}

.dialog {
  width: min(100%, 26rem);
  padding: 1.25rem;
  border: 1px solid rgba(122, 140, 180, 0.22);
  border-radius: 1.4rem;
  background: linear-gradient(180deg, rgba(19, 24, 38, 0.98), rgba(10, 13, 22, 0.98));
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
}

.dialog-header,
.dialog-actions {
  display: flex;
  align-items: center;
}

.dialog-header {
  justify-content: space-between;
  gap: 0.8rem;
}

.dialog-copy {
  margin: 1rem 0 0;
  color: #bbc4da;
}

.dialog-actions {
  justify-content: flex-end;
  margin-top: 1.2rem;
}

.ghost-button,
.danger-button {
  border: 0;
  border-radius: 999px;
  font: inherit;
}

.ghost-button {
  padding: 0.6rem 0.95rem;
  background: rgba(255, 255, 255, 0.08);
  color: #f5f7ff;
  cursor: pointer;
  transition:
    transform 140ms ease,
    background-color 140ms ease,
    box-shadow 140ms ease;
}

.danger-button {
  padding: 0.75rem 1.1rem;
  background: linear-gradient(135deg, var(--destructive-accent), var(--destructive-accent-hover));
  color: #240606;
  font-weight: 700;
  cursor: pointer;
  transition:
    transform 140ms ease,
    filter 140ms ease,
    box-shadow 140ms ease;
}

.ghost-button:hover,
.ghost-button:focus-visible {
  background: rgba(255, 255, 255, 0.14);
}

.ghost-button:active,
.danger-button:active {
  transform: scale(0.97);
}

.danger-button:hover,
.danger-button:focus-visible {
  filter: brightness(1.05);
  box-shadow: 0 10px 24px var(--destructive-shadow);
}

.progress-row {
  gap: 0.8rem;
}

.progress-track {
  flex: 1;
  height: 0.62rem;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.progress-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: currentColor;
}

.progress-value {
  font-size: 0.88rem;
  font-weight: 700;
}

.metric-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.55rem;
  padding-top: 0.6rem;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}

.metric-pill {
  display: flex;
  gap: 0.7rem;
  align-items: center;
  min-width: 0;
}

.metric-pill.wide {
  grid-column: span 2;
}

.metric-icon {
  display: grid;
  place-items: center;
  width: 2.45rem;
  height: 2.45rem;
  flex: 0 0 auto;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 0.8rem;
  color: #c9d0e4;
  font-size: 1rem;
}

.metric-icon svg {
  width: 1.3rem;
  height: 1.3rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.metric-pill strong {
  display: block;
  font-size: 0.92rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.metric-pill small {
  display: block;
  margin-top: 0.1rem;
  color: #8d96b0;
  font-size: 0.8rem;
}

.card-rail {
  display: grid;
  place-items: center;
  align-self: center;
  min-height: 100%;
  border-radius: 1.15rem;
  background: rgba(154, 163, 188, 0.18);
}

.card-rail svg {
  width: 1.55rem;
  height: 1.55rem;
  color: #f5f7ff;
}

.empty-state {
  display: grid;
  gap: 0.6rem;
  padding: 1.2rem;
  border: 1px solid rgba(112, 130, 168, 0.14);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(18, 23, 37, 0.98), rgba(12, 16, 27, 0.98));
}

.empty-state p {
  color: #9ba5c2;
}

@media (max-width: 410px) {
  .metric-icon {
    display: none;
  }
}

@media (max-width: 719px) {
  .printer-card {
    grid-template-columns: minmax(5rem, 5.8rem) minmax(0, 1fr) 3.4rem;
    gap: 0.7rem;
    min-height: 9.35rem;
    padding: 0.8rem;
  }

  .media-shell {
    min-height: 6rem;
  }

  .card-header strong {
    font-size: 1.05rem;
  }

  .topbar-icon-shell {
    display: none;
  }
}

@media (min-width: 720px) {
  .mobile-only {
    display: none;
  }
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

@media (min-width: 960px) {
  .printer-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
