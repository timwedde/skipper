import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import { MoonrakerClient, MoonrakerError } from '../services/moonraker'
import { resolveCurrentLayer, resolveTotalLayer } from '../utils/print-layers'
import type {
  AccessInfo,
  ConnectionProfile,
  FanStatus,
  JobQueueNotification,
  JobQueueStatus,
  MoonrakerTemperatureStore,
  NotificationMessage,
  PrintMetadata,
  PrinterInfo,
  PrinterObjectMap,
  RegisteredPrinter,
  ServerInfo,
  TemperatureSample,
  TemperatureSensorKind,
  TemperatureSensorOverview,
  TemperatureObjectStatus,
} from '../types/moonraker'

const STORAGE_KEY = 'skipper.printers'
const LEGACY_STORAGE_KEY = 'skipper.connection-profile'
const JOG_BOUNDARY_EPSILON = 0.001
const FAN_WRITE_GRACE_MS = 1500

interface PendingFanCommand {
  requestedPercent: number
  requestedNormalizedSpeed: number
  requestedAt: number
  expiresAt: number
}

type ConnectionIssueKind = 'cors-or-network' | 'other'

interface ConnectionIssue {
  kind: ConnectionIssueKind
  message: string
}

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

const GRAPH_WINDOW_SECONDS = 300

export const usePrinterStore = defineStore('printer', () => {
  const registry = loadPrinterRegistry()
  const printers = ref<RegisteredPrinter[]>(registry.printers)
  const activePrinterId = ref<string | null>(registry.activePrinterId)
  const knownPrinterCapabilities = ref<Record<string, { hasBed: boolean }>>({})
  const profile = ref(
    getProfileForPrinter(printers.value, activePrinterId.value) ?? { ...defaultProfile },
  )
  const isConnecting = ref(false)
  const isConnected = ref(false)
  const reconnectAttempt = ref(0)
  const connectionError = ref('')
  const connectionIssue = ref<ConnectionIssue | null>(null)
  const accessInfo = ref<AccessInfo | null>(null)
  const serverInfo = ref<ServerInfo | null>(null)
  const printerInfo = ref<PrinterInfo | null>(null)
  const objectNames = ref<string[]>([])
  const status = ref<PrinterObjectMap>({})
  const metadata = ref<PrintMetadata | null>(null)
  const jobQueue = ref<JobQueueStatus | null>(null)
  const temperatureStore = ref<MoonrakerTemperatureStore>({})
  const temperatureSeries = ref<Record<string, TemperatureSample[]>>({})
  const latestEventTime = ref<number | null>(null)
  const latestEventReceivedAt = ref<number | null>(null)
  const activeCommands = ref<string[]>([])
  const commandBusy = computed(() => activeCommands.value.length > 0)
  const activeCommand = computed(() => activeCommands.value.at(-1) ?? '')
  const recentCommand = ref('')
  const commandError = ref('')
  const pendingFanCommands = ref<Record<string, PendingFanCommand>>({})

  let client: MoonrakerClient | null = null
  let readyPollTimer: number | null = null
  let reconnectTimer: number | null = null
  let recentCommandTimer: number | null = null
  let pendingFanPruneTimer: number | null = null
  let reconnectEnabled = true
  let activeFilename = ''

  const printerName = computed(() => profile.value.name || profile.value.host || 'Printer')
  const connectionBadge = computed(() => {
    if (isConnecting.value) {
      return { label: 'Connecting', tone: 'warning' as const }
    }
    if (!isConnected.value) {
      return { label: 'Offline', tone: 'danger' as const }
    }
    if (serverInfo.value?.klippy_state === 'ready') {
      return { label: 'Online', tone: 'success' as const }
    }
    return { label: serverInfo.value?.klippy_state ?? 'Starting', tone: 'warning' as const }
  })

  const progress = computed(() => {
    const sdProgress = status.value.virtual_sdcard?.progress
    const displayProgress = status.value.display_status?.progress
    return Math.max(sdProgress ?? displayProgress ?? 0, 0)
  })

  const currentFile = computed(() => status.value.print_stats?.filename || 'No file selected')
  const printState = computed(() => {
    const klippyState = serverInfo.value?.klippy_state

    if (klippyState === 'shutdown') {
      return 'shutdown'
    }

    if (klippyState === 'startup') {
      return 'startup'
    }

    if (klippyState === 'disconnected') {
      return 'disconnected'
    }

    return status.value.print_stats?.state ?? status.value.webhooks?.state ?? 'offline'
  })
  const queueState = computed(() => jobQueue.value?.queue_state ?? 'ready')
  const isPrinting = computed(() => printState.value === 'printing')
  const isPaused = computed(() => printState.value === 'paused')
  const isPrintControllable = computed(
    () =>
      isPrinting.value ||
      isPaused.value ||
      queueState.value === 'loading' ||
      queueState.value === 'starting',
  )
  const isQueueStarting = computed(
    () => queueState.value === 'loading' || queueState.value === 'starting',
  )
  const canStartSelectedFile = computed(
    () =>
      isConnected.value &&
      serverInfo.value?.klippy_state === 'ready' &&
      !isPrinting.value &&
      !isPaused.value &&
      !isQueueStarting.value &&
      !activeCommands.value.includes('print-start'),
  )
  const canPausePrint = computed(
    () => isPrinting.value && !activeCommands.value.includes('print-pause'),
  )
  const canResumePrint = computed(
    () => isPaused.value && !activeCommands.value.includes('print-resume'),
  )
  const canCancelPrint = computed(
    () =>
      (isPrinting.value || isPaused.value || isQueueStarting.value) &&
      !activeCommands.value.includes('print-cancel'),
  )
  const canEmergencyStopPrint = computed(
    () => isPrintControllable.value && !activeCommands.value.includes('print-hard-stop'),
  )
  const canFirmwareRestart = computed(
    () =>
      serverInfo.value?.klippy_state === 'shutdown' &&
      !activeCommands.value.includes('firmware-restart'),
  )
  const canClearPrintStats = computed(
    () =>
      isConnected.value &&
      ['complete', 'cancelled'].includes(status.value.print_stats?.state ?? '') &&
      !activeCommands.value.includes('print-clear-stats'),
  )
  const currentLayer = computed(() => resolveCurrentLayer(status.value, metadata.value))
  const totalLayer = computed(() => resolveTotalLayer(status.value, metadata.value))
  const etaSeconds = computed(() => {
    const estimatedTime = metadata.value?.estimated_time
    const printDuration = status.value.print_stats?.print_duration ?? 0
    const progressValue = progress.value

    if (estimatedTime && estimatedTime > 0) {
      return Math.max(estimatedTime - printDuration, 0)
    }

    if (progressValue > 0) {
      return Math.max(printDuration / progressValue - printDuration, 0)
    }

    return 0
  })

  const hasBed = computed(() => {
    if (objectNames.value.includes('heater_bed') || 'heater_bed' in status.value) {
      return true
    }

    if ('heater_bed' in temperatureStore.value) {
      return true
    }

    const printerId = activePrinterId.value
    return printerId ? (knownPrinterCapabilities.value[printerId]?.hasBed ?? false) : false
  })
  const controllableFans = computed(() => getControllableFanNames(objectNames.value))
  const hasFan = computed(() => controllableFans.value.length > 0)
  const temperatureSensors = computed<TemperatureSensorOverview[]>(() => {
    const sensorKeys = new Set<string>()

    for (const objectName of objectNames.value) {
      if (isTemperatureObjectName(objectName)) {
        sensorKeys.add(objectName)
      }
    }

    for (const key of Object.keys(status.value)) {
      if (isTemperatureObjectName(key)) {
        sensorKeys.add(key)
      }
    }

    for (const key of Object.keys(temperatureStore.value)) {
      if (isTemperatureObjectName(key)) {
        sensorKeys.add(key)
      }
    }

    return [...sensorKeys].sort(compareTemperatureObjectNames).map((key) => {
      const liveStatus = getTemperatureObjectStatus(status.value[key])
      const storedStatus = temperatureStore.value[key]
      const metadata = getTemperatureSensorMetadata(key)

      return {
        key,
        label: metadata.label,
        kind: metadata.kind,
        current:
          liveStatus?.temperature ?? getLatestTemperatureStoreNumber(storedStatus?.temperatures),
        target: liveStatus?.target ?? getLatestTemperatureStoreNumber(storedStatus?.targets),
        power: liveStatus?.power ?? getLatestTemperatureStoreNumber(storedStatus?.powers),
        speed: liveStatus?.speed ?? getLatestTemperatureStoreNumber(storedStatus?.speeds),
        series: temperatureSeries.value[key] ?? [],
        isControllable: isControllableHeaterName(key),
      }
    })
  })
  const motionCommandActive = computed(
    () => activeCommands.value.includes('home') || activeCommands.value.includes('z-tilt'),
  )
  const isFullyHomed = computed(() => {
    const homedAxes = status.value.toolhead?.homed_axes ?? ''
    return homedAxes.includes('x') && homedAxes.includes('y') && homedAxes.includes('z')
  })
  const isZTiltComplete = computed(() => status.value.z_tilt?.applied === true)

  async function connect(overrides?: ConnectionProfile) {
    const nextProfile = overrides ? { ...overrides } : { ...profile.value }

    disconnect(false)
    reconnectEnabled = true
    profile.value = nextProfile
    if (activePrinterId.value) {
      savePrinter(nextProfile, activePrinterId.value)
    }
    isConnecting.value = true
    connectionError.value = ''
    connectionIssue.value = null
    reconnectAttempt.value = 0

    const nextClient = new MoonrakerClient(nextProfile)
    nextClient.onNotification = handleNotification
    nextClient.onClose = () => {
      if (client !== nextClient) {
        return
      }

      clearPendingFanCommands()
      isConnected.value = false
      if (reconnectEnabled) {
        scheduleReconnect()
      }
    }
    client = nextClient

    try {
      accessInfo.value = await nextClient.getAccessInfo()
      if (client !== nextClient) {
        return
      }

      if (nextProfile.authMode === 'password') {
        await nextClient.login()
        if (client !== nextClient) {
          return
        }
      }

      await nextClient.connectWebSocket()
      if (client !== nextClient) {
        return
      }

      isConnected.value = true
      isConnecting.value = false

      await refreshServerState()
    } catch (error) {
      if (client !== nextClient) {
        return
      }

      isConnecting.value = false
      isConnected.value = false
      const message = error instanceof Error ? error.message : 'Unable to connect to printer'
      connectionError.value = message
      connectionIssue.value =
        error instanceof MoonrakerError && error.kind === 'cors-or-network'
          ? { kind: 'cors-or-network', message }
          : { kind: 'other', message }
      scheduleReconnect()
      throw error
    }
  }

  function disconnect(clearError = true) {
    reconnectEnabled = false
    clearTimers()
    clearPendingFanCommands()
    client?.disconnect()
    client = null
    isConnected.value = false
    isConnecting.value = false
    serverInfo.value = null
    printerInfo.value = null
    objectNames.value = []
    status.value = {}
    metadata.value = null
    jobQueue.value = null
    temperatureStore.value = {}
    temperatureSeries.value = {}
    latestEventTime.value = null
    latestEventReceivedAt.value = null
    activeFilename = ''
    activeCommands.value = []
    clearRecentCommand()
    commandError.value = ''
    if (clearError) {
      connectionError.value = ''
      connectionIssue.value = null
    }
  }

  function getPrinter(printerId: string | null) {
    if (!printerId) {
      return null
    }

    return printers.value.find((printer) => printer.id === printerId) ?? null
  }

  function getPrinterProfile(printerId: string | null) {
    return getPrinter(printerId)?.profile ?? null
  }

  function findDuplicatePrinter(
    nextProfile: ConnectionProfile,
    excludedPrinterId: string | null = null,
  ) {
    const endpoint = getPrinterEndpointKey(nextProfile)

    return (
      printers.value.find(
        (printer) =>
          printer.id !== excludedPrinterId && getPrinterEndpointKey(printer.profile) === endpoint,
      ) ?? null
    )
  }

  function createPrinter(nextProfile: ConnectionProfile) {
    const sanitizedProfile = sanitizeProfile(nextProfile)
    if (findDuplicatePrinter(sanitizedProfile)) {
      return null
    }

    const printerId = createPrinterId()
    printers.value = [...printers.value, { id: printerId, profile: { ...sanitizedProfile } }]
    persistPrinterRegistry(printers.value, activePrinterId.value)
    return printerId
  }

  function updatePrinter(printerId: string, nextProfile: ConnectionProfile) {
    if (!getPrinter(printerId)) {
      return false
    }

    const sanitizedProfile = sanitizeProfile(nextProfile)
    if (findDuplicatePrinter(sanitizedProfile, printerId)) {
      return false
    }

    printers.value = printers.value.map((printer) =>
      printer.id === printerId ? { ...printer, profile: { ...sanitizedProfile } } : printer,
    )

    if (activePrinterId.value === printerId) {
      profile.value = { ...sanitizedProfile }
    }

    persistPrinterRegistry(printers.value, activePrinterId.value)
    return true
  }

  function setActivePrinter(printerId: string | null) {
    if (printerId === null) {
      activePrinterId.value = null
      profile.value = { ...defaultProfile }
      persistPrinterRegistry(printers.value, activePrinterId.value)
      return true
    }

    const nextPrinter = getPrinter(printerId)

    if (!nextPrinter) {
      return false
    }

    activePrinterId.value = printerId
    profile.value = { ...nextPrinter.profile }
    persistPrinterRegistry(printers.value, activePrinterId.value)
    return true
  }

  function removePrinter(printerId: string) {
    const printerToRemove = getPrinter(printerId)

    if (!printerToRemove) {
      return { removed: false, nextActivePrinterId: activePrinterId.value, removedWasActive: false }
    }

    const removedWasActive = activePrinterId.value === printerId

    if (removedWasActive) {
      disconnect(false)
    }

    const nextPrinters = printers.value.filter((printer) => printer.id !== printerId)
    const nextActivePrinterId = removedWasActive
      ? (nextPrinters[0]?.id ?? null)
      : activePrinterId.value &&
          nextPrinters.some((printer) => printer.id === activePrinterId.value)
        ? activePrinterId.value
        : (nextPrinters[0]?.id ?? null)

    printers.value = nextPrinters
    activePrinterId.value = nextActivePrinterId
    profile.value = getProfileForPrinter(nextPrinters, nextActivePrinterId) ?? { ...defaultProfile }
    persistPrinterRegistry(printers.value, activePrinterId.value)

    return { removed: true, nextActivePrinterId, removedWasActive }
  }

  function savePrinter(
    nextProfile: ConnectionProfile,
    printerId: string | null = activePrinterId.value,
  ) {
    if (printerId) {
      updatePrinter(printerId, nextProfile)
      return printerId
    }

    return createPrinter(nextProfile)
  }

  async function activatePrinter(printerId: string, autoConnect = true) {
    const nextPrinter = getPrinter(printerId)

    if (!nextPrinter) {
      return false
    }

    const isSamePrinter = activePrinterId.value === printerId

    if (isSamePrinter && (!autoConnect || isConnected.value || isConnecting.value)) {
      return true
    }

    if (!isSamePrinter) {
      disconnect(false)
    }

    setActivePrinter(printerId)

    if (autoConnect && profile.value.host && !isConnected.value && !isConnecting.value) {
      window.setTimeout(() => {
        if (activePrinterId.value !== printerId || isConnected.value || isConnecting.value) {
          return
        }

        void connect().catch(() => undefined)
      }, 0)
    }

    return true
  }

  async function refreshServerState() {
    if (!client) {
      return
    }

    serverInfo.value = await client.getServerInfo()

    if (serverInfo.value.klippy_state === 'ready') {
      await initializePrinterData()
      return
    }

    startReadyPolling()
  }

  async function initializePrinterData() {
    if (!client) {
      return
    }

    clearReadyPoll()
    clearPendingFanCommands()
    const [nextPrinterInfo, nextObjectNames, nextJobQueue, nextTemperatureStore] =
      await Promise.all([
        client.getPrinterInfo(),
        client.listObjects(),
        client.getJobQueueStatus().catch(() => null),
        client
          .getTemperatureStore()
          .then(trimTemperatureStore)
          .catch(() => ({})),
      ])
    printerInfo.value = nextPrinterInfo
    objectNames.value = nextObjectNames
    jobQueue.value = nextJobQueue
    temperatureStore.value = nextTemperatureStore
    if (activePrinterId.value) {
      knownPrinterCapabilities.value = {
        ...knownPrinterCapabilities.value,
        [activePrinterId.value]: {
          hasBed: nextObjectNames.includes('heater_bed'),
        },
      }
    }

    const initial = await client.subscribeToObjects(buildSubscribedObjects(nextObjectNames))
    updateEventClock(initial.eventtime)
    temperatureSeries.value = buildSeededTemperatureSeries(nextTemperatureStore, initial.eventtime)
    mergeStatus(initial.status)
    await syncMetadata()
  }

  async function syncMetadata() {
    const filename = status.value.print_stats?.filename ?? ''
    if (!filename) {
      resetDerivedPrintState()
      return
    }

    if (filename === activeFilename && metadata.value) {
      return
    }

    activeFilename = filename

    try {
      metadata.value = (await client?.getMetadata(filename)) ?? null
    } catch {
      metadata.value = null
    }
  }

  function resetDerivedPrintState() {
    metadata.value = null
    activeFilename = ''

    if (!status.value.print_stats?.info) {
      return
    }

    status.value = {
      ...status.value,
      print_stats: {
        ...status.value.print_stats,
        info: undefined,
      },
    }
  }

  function handleNotification(message: NotificationMessage) {
    switch (message.method) {
      case 'notify_status_update': {
        const [changes, eventtime] = message.params ?? []
        if (typeof eventtime === 'number') {
          updateEventClock(eventtime)
        }
        if (changes && typeof changes === 'object') {
          mergeStatus(changes as PrinterObjectMap)
          void syncMetadata()
        }
        break
      }
      case 'notify_klippy_ready': {
        void refreshServerState()
        break
      }
      case 'notify_klippy_shutdown': {
        if (serverInfo.value) {
          serverInfo.value = { ...serverInfo.value, klippy_state: 'shutdown' }
        }
        break
      }
      case 'notify_klippy_disconnected': {
        clearPendingFanCommands()
        if (serverInfo.value) {
          serverInfo.value = {
            ...serverInfo.value,
            klippy_state: 'disconnected',
            klippy_connected: false,
          }
        }
        startReadyPolling()
        break
      }
      case 'notify_job_queue_changed': {
        const [payload] = message.params ?? []
        if (payload && typeof payload === 'object') {
          mergeJobQueueNotification(payload as JobQueueNotification)
        }
        break
      }
      default:
        break
    }
  }

  function mergeJobQueueNotification(notification: JobQueueNotification) {
    jobQueue.value = {
      queued_jobs: notification.updated_queue ?? jobQueue.value?.queued_jobs ?? [],
      queue_state: notification.queue_state,
    }
  }

  function mergeStatus(changes: PrinterObjectMap) {
    const nextStatus: PrinterObjectMap = { ...status.value }

    for (const [key, value] of Object.entries(changes)) {
      nextStatus[key] = mergePrinterStatusValue(nextStatus[key], value)
    }

    status.value = nextStatus
    reconcilePendingFanCommands(changes, nextStatus)

    if (latestEventTime.value === null) {
      return
    }

    for (const key of Object.keys(changes)) {
      if (!isTemperatureObjectName(key)) {
        continue
      }

      const sensorStatus = getTemperatureObjectStatus(nextStatus[key])

      if (typeof sensorStatus?.temperature === 'number') {
        pushTemperaturePoint(key, sensorStatus.temperature, latestEventTime.value)
      }
    }
  }

  function pushTemperaturePoint(key: string, value: number, time: number) {
    const existing = temperatureSeries.value[key] ?? []
    const lastSample = existing.at(-1)
    const nextSamples =
      lastSample && Math.abs(lastSample.time - time) < 0.0001
        ? [...existing.slice(0, -1), { time, value }]
        : [...existing, { time, value }]

    temperatureSeries.value = {
      ...temperatureSeries.value,
      [key]: trimTemperatureSamples(nextSamples, time),
    }
  }

  function mergePrinterStatusValue(previous: unknown, next: unknown): unknown {
    if (!isPlainObject(previous) || !isPlainObject(next)) {
      return next
    }

    const merged: Record<string, unknown> = { ...previous }

    for (const [key, value] of Object.entries(next)) {
      merged[key] = mergePrinterStatusValue(merged[key], value)
    }

    return merged
  }

  function isPlainObject(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
  }

  function updateEventClock(eventtime: number) {
    latestEventTime.value = eventtime
    latestEventReceivedAt.value = performance.now()
  }

  function startReadyPolling() {
    clearReadyPoll()
    readyPollTimer = window.setInterval(() => {
      void refreshServerState().catch(() => undefined)
    }, 2000)
  }

  function clearReadyPoll() {
    if (readyPollTimer !== null) {
      window.clearInterval(readyPollTimer)
      readyPollTimer = null
    }
  }

  function scheduleReconnect() {
    clearReconnectTimer()
    reconnectAttempt.value += 1
    const delay = Math.min(1000 * 2 ** Math.min(reconnectAttempt.value, 4), 15000)
    reconnectTimer = window.setTimeout(() => {
      void connect().catch(() => undefined)
    }, delay)
  }

  function clearReconnectTimer() {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  function clearTimers() {
    clearReadyPoll()
    clearReconnectTimer()
    clearRecentCommand()
  }

  async function runGcodeScript(script: string, action = '', lingerMs = 0) {
    if (!client) {
      throw new Error('Printer is not connected')
    }

    if (action) {
      activeCommands.value = [...activeCommands.value, action]
    }
    commandError.value = ''

    try {
      await client.runGcodeScript(script)
    } catch (error) {
      commandError.value = error instanceof Error ? error.message : 'Command failed'
      throw error
    } finally {
      if (action) {
        const index = activeCommands.value.lastIndexOf(action)
        if (index !== -1) {
          activeCommands.value = [
            ...activeCommands.value.slice(0, index),
            ...activeCommands.value.slice(index + 1),
          ]
        }
      }
      if (lingerMs > 0 && action) {
        setRecentCommand(action, lingerMs)
      }
    }
  }

  async function setExtruderTemperature(target: number) {
    await runGcodeScript(
      `SET_HEATER_TEMPERATURE HEATER=extruder TARGET=${Math.max(target, 0)}`,
      'heat',
    )
  }

  async function setBedTemperature(target: number) {
    await runGcodeScript(
      `SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=${Math.max(target, 0)}`,
      'heat',
    )
  }

  async function turnOffHeaters() {
    await runGcodeScript('TURN_OFF_HEATERS', 'heat')
  }

  async function homeAllAxes() {
    await runGcodeScript('G28', 'home')
  }

  async function zTiltAdjust() {
    await runGcodeScript('Z_TILT_ADJUST', 'z-tilt')
  }

  async function disableMotors() {
    await runGcodeScript('M84', 'motors-off', 600)
  }

  async function jogToolhead(axis: 'X' | 'Y' | 'Z', distance: number) {
    const normalizedDistance = Number(distance.toFixed(3))

    if (!Number.isFinite(normalizedDistance) || normalizedDistance === 0) {
      return
    }

    const feedrate = axis === 'Z' ? 900 : 6000
    const clampedDistance = clampJogDistance(axis, normalizedDistance)

    if (clampedDistance === 0) {
      return
    }

    try {
      await runGcodeScript(buildJogScript(axis, clampedDistance, feedrate), 'move', 350)
    } catch (error) {
      if (!isMoveOutOfRangeError(error)) {
        throw error
      }

      const retryDistance = getRetryJogDistance(axis, clampedDistance, error)

      if (retryDistance === 0 || retryDistance === clampedDistance) {
        throw error
      }

      await runGcodeScript(buildJogScript(axis, retryDistance, feedrate), 'move', 350)
    }
  }

  async function extrudeFilament(lengthMm: number, feedRateMmPerSecond: number) {
    const normalizedLength = Number(lengthMm.toFixed(2))
    const normalizedFeedRate = Number(feedRateMmPerSecond.toFixed(2))

    if (!Number.isFinite(normalizedLength) || normalizedLength === 0) {
      return
    }

    if (!Number.isFinite(normalizedFeedRate) || normalizedFeedRate <= 0) {
      throw new Error('Extrusion feed rate must be greater than zero')
    }

    const feedRateMmPerMinute = Math.round(normalizedFeedRate * 60)
    await runGcodeScript(
      `SAVE_GCODE_STATE NAME=SKIPPER_EXTRUDE\nM83\nG1 E${normalizedLength} F${feedRateMmPerMinute}\nRESTORE_GCODE_STATE NAME=SKIPPER_EXTRUDE`,
      'extrude',
      450,
    )
  }

  async function shutdownMachine() {
    if (!client) {
      throw new Error('Printer is not connected')
    }

    activeCommands.value = [...activeCommands.value, 'shutdown']
    commandError.value = ''

    try {
      await client.shutdownMachine()
    } catch (error) {
      commandError.value = error instanceof Error ? error.message : 'Shutdown failed'
      throw error
    } finally {
      const index = activeCommands.value.lastIndexOf('shutdown')
      if (index !== -1) {
        activeCommands.value = [
          ...activeCommands.value.slice(0, index),
          ...activeCommands.value.slice(index + 1),
        ]
      }
      setRecentCommand('shutdown', 1200)
    }
  }

  async function refreshJobQueueState() {
    if (!client) {
      return null
    }

    const nextJobQueue = await client.getJobQueueStatus()
    jobQueue.value = nextJobQueue
    return nextJobQueue
  }

  async function runClientCommand<T>(
    action: string,
    callback: (nextClient: MoonrakerClient) => Promise<T>,
    errorMessage: string,
    options?: {
      lingerMs?: number
      refreshQueueAfter?: boolean
    },
  ) {
    if (!client) {
      throw new Error('Printer is not connected')
    }

    activeCommands.value = [...activeCommands.value, action]
    commandError.value = ''

    try {
      const result = await callback(client)

      if (options?.refreshQueueAfter) {
        await refreshJobQueueState().catch(() => null)
      }

      return result
    } catch (error) {
      if (options?.refreshQueueAfter) {
        await refreshJobQueueState().catch(() => null)
      }

      commandError.value = error instanceof Error ? error.message : errorMessage
      throw error
    } finally {
      const index = activeCommands.value.lastIndexOf(action)
      if (index !== -1) {
        activeCommands.value = [
          ...activeCommands.value.slice(0, index),
          ...activeCommands.value.slice(index + 1),
        ]
      }

      if (options?.lingerMs) {
        setRecentCommand(action, options.lingerMs)
      }
    }
  }

  async function startPrint(filename: string) {
    if (!filename) {
      throw new Error('Select a file to start')
    }

    if (!isConnected.value) {
      throw new Error('Printer is not connected')
    }

    if (serverInfo.value?.klippy_state !== 'ready') {
      throw new Error('Klipper is not ready yet')
    }

    if (isPrinting.value || isPaused.value || isQueueStarting.value) {
      throw new Error('Finish or stop the current job before starting another file')
    }

    return runClientCommand(
      'print-start',
      async (nextClient) => {
        resetDerivedPrintState()

        if (!isFullyHomed.value) {
          await nextClient.runGcodeScript('G28')
        }

        const queueAfterEnqueue = await nextClient.enqueueJobs([filename], false)
        jobQueue.value = queueAfterEnqueue

        const queuedJob = [...queueAfterEnqueue.queued_jobs]
          .reverse()
          .find((job) => job.filename === filename)

        if (!queuedJob) {
          throw new Error('Moonraker did not return the queued job')
        }

        const queueAfterJump = await nextClient.jumpQueuedJob(queuedJob.job_id)
        jobQueue.value = queueAfterJump

        const queueAfterStart = await nextClient.startJobQueue()
        jobQueue.value = queueAfterStart
        return queueAfterStart
      },
      'Unable to start print',
      { lingerMs: 1200, refreshQueueAfter: true },
    )
  }

  async function pausePrint() {
    if (!isPrinting.value) {
      throw new Error('No active print to pause')
    }

    await runClientCommand(
      'print-pause',
      (nextClient) => nextClient.pausePrint(),
      'Unable to pause print',
      { lingerMs: 900 },
    )
  }

  async function resumePrint() {
    if (!isPaused.value) {
      throw new Error('Print is not paused')
    }

    await runClientCommand(
      'print-resume',
      (nextClient) => nextClient.resumePrint(),
      'Unable to resume print',
      { lingerMs: 900 },
    )
  }

  async function cancelPrint() {
    if (!isPrinting.value && !isPaused.value && !isQueueStarting.value) {
      throw new Error('No active print to stop')
    }

    await runClientCommand(
      'print-cancel',
      async (nextClient) => {
        if (isQueueStarting.value) {
          const queueAfterPause = await nextClient.pauseJobQueue()
          jobQueue.value = queueAfterPause

          const jobToRemove = queueAfterPause.queued_jobs[0]
          if (jobToRemove) {
            const queueAfterRemoval = await nextClient.removeQueuedJobs([jobToRemove.job_id])
            jobQueue.value = queueAfterRemoval
          }

          if (isPrinting.value || isPaused.value) {
            await nextClient.cancelPrint()
          }

          return 'ok'
        }

        return nextClient.cancelPrint()
      },
      'Unable to stop print',
      { lingerMs: 1200, refreshQueueAfter: true },
    )
  }

  async function emergencyStopPrint() {
    if (!isPrintControllable.value) {
      throw new Error('No active print to emergency stop')
    }

    await runClientCommand(
      'print-hard-stop',
      async (nextClient) => {
        await nextClient.emergencyStop()
        if (serverInfo.value) {
          serverInfo.value = {
            ...serverInfo.value,
            klippy_state: 'shutdown',
            klippy_connected: false,
          }
        }
        return 'ok'
      },
      'Emergency stop failed',
      { lingerMs: 1200, refreshQueueAfter: true },
    )
  }

  async function firmwareRestartPrinter() {
    if (serverInfo.value?.klippy_state !== 'shutdown') {
      throw new Error('Firmware restart is only available while Klippy is shut down')
    }

    await runClientCommand(
      'firmware-restart',
      async (nextClient) => {
        await nextClient.firmwareRestart()
        if (serverInfo.value) {
          serverInfo.value = {
            ...serverInfo.value,
            klippy_state: 'startup',
            klippy_connected: true,
          }
        }
        return 'ok'
      },
      'Firmware restart failed',
      { lingerMs: 1200 },
    )
  }

  async function clearPrintStats() {
    if (!['complete', 'cancelled'].includes(status.value.print_stats?.state ?? '')) {
      throw new Error('Print stats can only be cleared after a completed or cancelled print')
    }

    await runClientCommand(
      'print-clear-stats',
      (nextClient) => nextClient.runGcodeScript('SDCARD_RESET_FILE'),
      'Unable to clear print stats',
      { lingerMs: 900 },
    )
  }

  function clampJogDistance(axis: 'X' | 'Y' | 'Z', distance: number) {
    const axisIndex = getAxisIndex(axis)
    const toolhead = status.value.toolhead
    const minimum = toolhead?.axis_minimum?.[axisIndex]
    const maximum = toolhead?.axis_maximum?.[axisIndex]
    const position = toolhead?.position?.[axisIndex]

    return clampJogDistanceWithBounds(distance, position, minimum, maximum)
  }

  function getRetryJogDistance(axis: 'X' | 'Y' | 'Z', attemptedDistance: number, error: unknown) {
    const axisIndex = getAxisIndex(axis)
    const toolhead = status.value.toolhead
    const minimum = toolhead?.axis_minimum?.[axisIndex]
    const maximum = toolhead?.axis_maximum?.[axisIndex]
    const outOfRangePosition = parseOutOfRangeAxisPosition(error, axisIndex)

    if (typeof outOfRangePosition !== 'number') {
      return clampJogDistance(axis, attemptedDistance)
    }

    const actualPosition = outOfRangePosition - attemptedDistance
    return clampJogDistanceWithBounds(attemptedDistance, actualPosition, minimum, maximum)
  }

  function clampJogDistanceWithBounds(
    distance: number,
    position: number | undefined,
    minimum: number | undefined,
    maximum: number | undefined,
  ) {
    if (
      typeof position !== 'number' ||
      typeof minimum !== 'number' ||
      typeof maximum !== 'number'
    ) {
      return distance
    }

    if (distance > 0) {
      return Number(
        Math.min(distance, Math.max(maximum - JOG_BOUNDARY_EPSILON - position, 0)).toFixed(3),
      )
    }

    return Number(
      Math.max(distance, Math.min(minimum + JOG_BOUNDARY_EPSILON - position, 0)).toFixed(3),
    )
  }

  async function setFanSpeed(fanName: string, speedPercent: number) {
    const clampedSpeed = normalizeFanSpeedPercent(speedPercent)
    const normalizedSpeed = Number((clampedSpeed / 100).toFixed(2))
    const fanArgument = fanName === 'fan' ? '' : ` FAN=${fanName.replace('fan_generic ', '')}`
    registerPendingFanCommand(fanName, clampedSpeed, normalizedSpeed)

    try {
      await runGcodeScript(
        `SET_FAN_SPEED${fanArgument} SPEED=${normalizedSpeed.toFixed(2)}`,
        'fans',
      )
    } catch (error) {
      clearPendingFanCommand(fanName)
      throw error
    }
  }

  function getFanStatus(fanName: string) {
    const rawStatus = status.value[fanName]

    if (!rawStatus || typeof rawStatus !== 'object') {
      return null
    }

    return rawStatus as FanStatus
  }

  function getDisplayedFanSpeed(fanName: string) {
    const pendingCommand = pendingFanCommands.value[fanName]

    if (pendingCommand) {
      return pendingCommand.requestedPercent
    }

    return getFanSpeedPercent(getFanStatus(fanName))
  }

  function isFanWritePending(fanName: string) {
    return fanName in pendingFanCommands.value
  }

  function registerPendingFanCommand(
    fanName: string,
    requestedPercent: number,
    requestedNormalizedSpeed: number,
  ) {
    const requestedAt = Date.now()
    pendingFanCommands.value = {
      ...pendingFanCommands.value,
      [fanName]: {
        requestedPercent,
        requestedNormalizedSpeed,
        requestedAt,
        expiresAt: requestedAt + FAN_WRITE_GRACE_MS,
      },
    }
    schedulePendingFanCommandPrune()
  }

  function reconcilePendingFanCommands(changes: PrinterObjectMap, nextStatus: PrinterObjectMap) {
    pruneExpiredPendingFanCommands()

    for (const fanName of Object.keys(changes)) {
      const pendingCommand = pendingFanCommands.value[fanName]

      if (!pendingCommand || !isControllableFanName(fanName)) {
        continue
      }

      const actualStatus = nextStatus[fanName] as FanStatus | undefined
      const actualPercent = getFanSpeedPercent(actualStatus)

      if (
        isMatchingFanSpeed(
          actualStatus?.speed,
          pendingCommand.requestedNormalizedSpeed,
          actualPercent,
          pendingCommand.requestedPercent,
        )
      ) {
        clearPendingFanCommand(fanName)
        continue
      }

      // Klipper can transiently echo 1.0 after a non-100% fan write.
      if (isIgnorableKlipperFanEcho(actualPercent, pendingCommand.requestedPercent)) {
        continue
      }
    }
  }

  function clearPendingFanCommand(fanName: string) {
    if (!(fanName in pendingFanCommands.value)) {
      return
    }

    const nextPendingFanCommands = { ...pendingFanCommands.value }
    delete nextPendingFanCommands[fanName]
    pendingFanCommands.value = nextPendingFanCommands
    schedulePendingFanCommandPrune()
  }

  function clearPendingFanCommands() {
    if (pendingFanPruneTimer !== null) {
      window.clearTimeout(pendingFanPruneTimer)
      pendingFanPruneTimer = null
    }

    pendingFanCommands.value = {}
  }

  function pruneExpiredPendingFanCommands() {
    const now = Date.now()
    let nextPendingFanCommands: Record<string, PendingFanCommand> | null = null

    for (const [fanName, pendingCommand] of Object.entries(pendingFanCommands.value)) {
      if (pendingCommand.expiresAt > now) {
        continue
      }

      if (!nextPendingFanCommands) {
        nextPendingFanCommands = { ...pendingFanCommands.value }
      }

      delete nextPendingFanCommands[fanName]
    }

    if (nextPendingFanCommands) {
      pendingFanCommands.value = nextPendingFanCommands
    }

    schedulePendingFanCommandPrune()
  }

  function schedulePendingFanCommandPrune() {
    if (pendingFanPruneTimer !== null) {
      window.clearTimeout(pendingFanPruneTimer)
      pendingFanPruneTimer = null
    }

    const nextExpiration = Object.values(pendingFanCommands.value).reduce<number | null>(
      (currentMinimum, pendingCommand) =>
        currentMinimum === null
          ? pendingCommand.expiresAt
          : Math.min(currentMinimum, pendingCommand.expiresAt),
      null,
    )

    if (nextExpiration === null) {
      return
    }

    pendingFanPruneTimer = window.setTimeout(
      () => {
        pendingFanPruneTimer = null
        pruneExpiredPendingFanCommands()
      },
      Math.max(nextExpiration - Date.now(), 0),
    )
  }

  function setRecentCommand(action: string, lingerMs: number) {
    clearRecentCommand()
    recentCommand.value = action
    recentCommandTimer = window.setTimeout(() => {
      recentCommand.value = ''
      recentCommandTimer = null
    }, lingerMs)
  }

  function clearRecentCommand() {
    if (recentCommandTimer !== null) {
      window.clearTimeout(recentCommandTimer)
      recentCommandTimer = null
    }
    recentCommand.value = ''
  }

  return {
    profile,
    printers,
    activePrinterId,
    isConnecting,
    isConnected,
    connectionError,
    connectionIssue,
    accessInfo,
    serverInfo,
    printerInfo,
    objectNames,
    status,
    metadata,
    jobQueue,
    temperatureStore,
    temperatureSeries,
    latestEventTime,
    latestEventReceivedAt,
    activeCommands,
    commandBusy,
    activeCommand,
    recentCommand,
    commandError,
    printerName,
    connectionBadge,
    progress,
    currentFile,
    printState,
    queueState,
    isPrinting,
    isPaused,
    isPrintControllable,
    isQueueStarting,
    canStartSelectedFile,
    canPausePrint,
    canResumePrint,
    canCancelPrint,
    canEmergencyStopPrint,
    canFirmwareRestart,
    canClearPrintStats,
    currentLayer,
    totalLayer,
    etaSeconds,
    hasBed,
    hasFan,
    controllableFans,
    temperatureSensors,
    motionCommandActive,
    isFullyHomed,
    isZTiltComplete,
    connect,
    disconnect,
    createPrinter,
    updatePrinter,
    removePrinter,
    setActivePrinter,
    getPrinterProfile,
    findDuplicatePrinter,
    savePrinter,
    activatePrinter,
    refreshServerState,
    setExtruderTemperature,
    setBedTemperature,
    turnOffHeaters,
    homeAllAxes,
    zTiltAdjust,
    disableMotors,
    jogToolhead,
    extrudeFilament,
    startPrint,
    pausePrint,
    resumePrint,
    cancelPrint,
    emergencyStopPrint,
    firmwareRestartPrinter,
    clearPrintStats,
    shutdownMachine,
    setFanSpeed,
    getFanStatus,
    getDisplayedFanSpeed,
    isFanWritePending,
  }
})

function buildSubscribedObjects(objectNames: string[]) {
  const subscribedObjects: Record<string, string[] | null> = {
    webhooks: null,
    print_stats: null,
    virtual_sdcard: null,
    display_status: null,
    gcode_move: ['gcode_position'],
    toolhead: ['position', 'axis_minimum', 'axis_maximum', 'homed_axes', 'extruder'],
    idle_timeout: ['state', 'printing_time'],
  }

  for (const objectName of getTemperatureObjectNames(objectNames)) {
    subscribedObjects[objectName] = getTemperatureSubscriptionFields(objectName)
  }

  if (objectNames.includes('z_tilt')) {
    subscribedObjects.z_tilt = ['applied']
  }

  for (const fanName of getControllableFanNames(objectNames)) {
    subscribedObjects[fanName] = ['speed', 'rpm']
  }

  return subscribedObjects
}

function getTemperatureObjectNames(objectNames: string[]) {
  return objectNames.filter(isTemperatureObjectName)
}

function isTemperatureObjectName(objectName: string) {
  return (
    objectName === 'extruder' ||
    objectName === 'heater_bed' ||
    objectName.startsWith('temperature_sensor ') ||
    objectName.startsWith('temperature_fan ') ||
    objectName.startsWith('heater_generic ')
  )
}

function isControllableHeaterName(objectName: string) {
  return objectName === 'extruder' || objectName === 'heater_bed'
}

function getTemperatureSubscriptionFields(objectName: string) {
  if (objectName === 'extruder') {
    return ['temperature', 'target', 'power', 'can_extrude']
  }

  if (objectName === 'heater_bed') {
    return ['temperature', 'target', 'power']
  }

  if (objectName.startsWith('temperature_fan ')) {
    return ['temperature', 'target', 'power', 'speed']
  }

  if (objectName.startsWith('heater_generic ')) {
    return ['temperature', 'target', 'power']
  }

  return ['temperature']
}

function getTemperatureObjectStatus(value: unknown) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  return value as TemperatureObjectStatus
}

function getTemperatureSensorMetadata(objectName: string): {
  label: string
  kind: TemperatureSensorKind
} {
  if (objectName === 'extruder') {
    return { label: 'Extruder', kind: 'Hotend' }
  }

  if (objectName === 'heater_bed') {
    return { label: 'Heated Bed', kind: 'Bed' }
  }

  if (objectName.startsWith('temperature_sensor ')) {
    return {
      label: formatTemperatureObjectLabel(objectName, 'temperature_sensor '),
      kind: 'Sensor',
    }
  }

  if (objectName.startsWith('temperature_fan ')) {
    return {
      label: formatTemperatureObjectLabel(objectName, 'temperature_fan '),
      kind: 'Temperature fan',
    }
  }

  return {
    label: formatTemperatureObjectLabel(objectName, 'heater_generic '),
    kind: 'Generic heater',
  }
}

function compareTemperatureObjectNames(left: string, right: string) {
  const priorityDifference =
    getTemperatureObjectPriority(left) - getTemperatureObjectPriority(right)

  if (priorityDifference !== 0) {
    return priorityDifference
  }

  const leftLabel = getTemperatureSensorMetadata(left).label
  const rightLabel = getTemperatureSensorMetadata(right).label
  return leftLabel.localeCompare(rightLabel, undefined, { sensitivity: 'base' })
}

function getTemperatureObjectPriority(objectName: string) {
  if (objectName === 'extruder') {
    return 0
  }

  if (objectName === 'heater_bed') {
    return 1
  }

  return 2
}

function formatTemperatureObjectLabel(objectName: string, prefix: string) {
  const rawName = objectName.slice(prefix.length)
  return rawName
    .split(/[_-]+/g)
    .filter(Boolean)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ')
}

function getControllableFanNames(objectNames: string[]) {
  return objectNames.filter(
    (objectName) => objectName === 'fan' || objectName.startsWith('fan_generic '),
  )
}

function isControllableFanName(objectName: string) {
  return objectName === 'fan' || objectName.startsWith('fan_generic ')
}

function normalizeFanSpeedPercent(speedPercent: number) {
  return Math.min(Math.max(Math.round(speedPercent), 0), 100)
}

function getFanSpeedPercent(fanStatus: FanStatus | null | undefined) {
  const rawSpeed = fanStatus?.speed

  if (typeof rawSpeed !== 'number') {
    return 0
  }

  return normalizeFanSpeedPercent(rawSpeed * 100)
}

function isIgnorableKlipperFanEcho(actualPercent: number, requestedPercent: number) {
  return actualPercent === 100 && requestedPercent !== 100
}

function isMatchingFanSpeed(
  actualSpeed: number | undefined,
  requestedNormalizedSpeed: number,
  actualPercent: number,
  requestedPercent: number,
) {
  if (
    typeof actualSpeed === 'number' &&
    Math.abs(actualSpeed - requestedNormalizedSpeed) < 0.0001
  ) {
    return true
  }

  return actualPercent === requestedPercent
}

function loadPrinterRegistry() {
  const rawValue = window.localStorage.getItem(STORAGE_KEY)

  if (rawValue) {
    try {
      const parsed = JSON.parse(rawValue) as {
        printers?: RegisteredPrinter[]
        activePrinterId?: string | null
      }
      const printers = (parsed.printers ?? [])
        .filter((printer) => printer && typeof printer.id === 'string' && printer.profile)
        .map((printer) => ({
          id: printer.id,
          profile: sanitizeProfile(printer.profile),
        }))
      const activePrinterId =
        typeof parsed.activePrinterId === 'string' &&
        printers.some((printer) => printer.id === parsed.activePrinterId)
          ? parsed.activePrinterId
          : (printers[0]?.id ?? null)

      return { printers, activePrinterId }
    } catch {
      return { printers: [], activePrinterId: null }
    }
  }

  const legacyRawValue = window.localStorage.getItem(LEGACY_STORAGE_KEY)

  if (!legacyRawValue) {
    return { printers: [], activePrinterId: null }
  }

  try {
    const legacyProfile = sanitizeProfile(JSON.parse(legacyRawValue) as Partial<ConnectionProfile>)
    const hasLegacyHost = legacyProfile.host.trim().length > 0

    if (!hasLegacyHost) {
      return { printers: [], activePrinterId: null }
    }

    const migratedPrinterId = createPrinterId()
    const printers = [{ id: migratedPrinterId, profile: legacyProfile }]
    persistPrinterRegistry(printers, migratedPrinterId)
    window.localStorage.removeItem(LEGACY_STORAGE_KEY)
    return { printers, activePrinterId: migratedPrinterId }
  } catch {
    return { printers: [], activePrinterId: null }
  }
}

function persistPrinterRegistry(printers: RegisteredPrinter[], activePrinterId: string | null) {
  window.localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      printers: printers.map((printer) => ({
        id: printer.id,
        profile: persistedProfile(printer.profile),
      })),
      activePrinterId,
    }),
  )
}

function getProfileForPrinter(printers: RegisteredPrinter[], printerId: string | null) {
  const printer = printers.find((entry) => entry.id === printerId)
  return printer ? { ...printer.profile } : null
}

function sanitizeProfile(profile: Partial<ConnectionProfile>) {
  return {
    ...defaultProfile,
    ...profile,
  }
}

function persistedProfile(profile: ConnectionProfile) {
  return {
    ...sanitizeProfile(profile),
    password: '',
    apiKey: '',
  }
}

function getPrinterEndpointKey(profile: ConnectionProfile) {
  const sanitizedProfile = sanitizeProfile(profile)
  return JSON.stringify({
    host: sanitizedProfile.host.trim().toLowerCase(),
    port: sanitizedProfile.port,
    useTls: sanitizedProfile.useTls,
  })
}

function createPrinterId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }

  return `printer-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`
}

function buildJogScript(axis: 'X' | 'Y' | 'Z', distance: number, feedrate: number) {
  return `SAVE_GCODE_STATE NAME=SKIPPER_MOVE\nG91\nG0 ${axis}${distance} F${feedrate}\nRESTORE_GCODE_STATE NAME=SKIPPER_MOVE`
}

function isMoveOutOfRangeError(error: unknown) {
  return error instanceof Error && error.message.includes('Move out of range:')
}

function parseOutOfRangeAxisPosition(error: unknown, axisIndex: number) {
  if (!(error instanceof Error)) {
    return null
  }

  const match = error.message.match(
    /Move out of range:\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/,
  )

  if (!match) {
    return null
  }

  const value = Number(match[axisIndex + 1])
  return Number.isFinite(value) ? value : null
}

function getAxisIndex(axis: 'X' | 'Y' | 'Z') {
  if (axis === 'X') {
    return 0
  }

  if (axis === 'Y') {
    return 1
  }

  return 2
}

function trimTemperatureStore(store: MoonrakerTemperatureStore) {
  return Object.fromEntries(
    Object.entries(store).map(([key, value]) => [
      key,
      {
        ...value,
        temperatures: value.temperatures?.slice(-GRAPH_WINDOW_SECONDS),
        targets: value.targets?.slice(-GRAPH_WINDOW_SECONDS),
        powers: value.powers?.slice(-GRAPH_WINDOW_SECONDS),
        speeds: value.speeds?.slice(-GRAPH_WINDOW_SECONDS),
      },
    ]),
  ) as MoonrakerTemperatureStore
}

function buildSeededTemperatureSeries(store: MoonrakerTemperatureStore, referenceTime: number) {
  return Object.fromEntries(
    Object.entries(store).map(([key, sensor]) => {
      const values = sensor.temperatures ?? []
      const samples = values.flatMap((value, index) => {
        if (typeof value !== 'number') {
          return []
        }

        return {
          time: referenceTime - (values.length - 1 - index),
          value,
        }
      })

      return [key, trimTemperatureSamples(samples, referenceTime)]
    }),
  ) as Record<string, TemperatureSample[]>
}

function getLatestTemperatureStoreNumber(values?: Array<number | null>) {
  if (!values?.length) {
    return undefined
  }

  for (let index = values.length - 1; index >= 0; index -= 1) {
    const value = values[index]

    if (typeof value === 'number') {
      return value
    }
  }

  return undefined
}

function trimTemperatureSamples(samples: TemperatureSample[], referenceTime: number) {
  const cutoff = referenceTime - GRAPH_WINDOW_SECONDS
  return samples.filter((sample) => sample.time >= cutoff)
}
