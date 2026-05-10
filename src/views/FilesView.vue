<script setup lang="ts">
import { Folder } from 'lucide-vue-next'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { MoonrakerClient } from '../services/moonraker'
import { usePrinterStore } from '../stores/printer'
import type { MoonrakerDirectoryInfo, MoonrakerFileInfo, PrintMetadata } from '../types/moonraker'

interface DirectoryEntry extends MoonrakerDirectoryInfo {
  path: string
}

interface PrintableFileEntry extends MoonrakerFileInfo {
  path: string
}

const ROOT = 'gcodes'
const HIDDEN_DIRECTORY_NAMES = new Set(['thumbs', '.thumbs'])
const PRINTABLE_EXTENSIONS = ['.gcode', '.gco', '.g', '.gc']

const store = usePrinterStore()
const router = useRouter()

const currentRelativePath = ref('')
const directories = ref<DirectoryEntry[]>([])
const files = ref<PrintableFileEntry[]>([])
const isLoading = ref(false)
const loadError = ref('')
const selectedFilePath = ref('')
const selectedFileMetadata = ref<PrintMetadata | null>(null)
const selectedFileMetadataPath = ref('')
const isMetadataLoading = ref(false)
const metadataError = ref('')
const isDesktopPointer = ref(false)
const activePreviewActionPath = ref('')
const pendingDeletePath = ref('')
const pendingStartPrintPath = ref('')
const isDeleting = ref(false)
const deleteError = ref('')
const isMobileTitleExpanded = ref(false)
const startPrintError = ref('')

const thumbnailUrls = ref<Record<string, string>>({})
const thumbnailLoadFailures = ref<Record<string, boolean>>({})

let fileClient: MoonrakerClient | null = null
let fileClientKey = ''
let directoryRequestId = 0
let metadataRequestId = 0
let thumbnailGeneration = 0
let desktopPointerQuery: MediaQueryList | null = null
const pendingThumbnailFetches = new Map<string, Promise<string | null>>()

const isOffline = computed(() => !store.isConnected && !store.isConnecting)
const currentDirectoryPath = computed(() =>
  currentRelativePath.value ? `${ROOT}/${currentRelativePath.value}` : ROOT,
)
const pathSegments = computed(() =>
  currentRelativePath.value
    ? currentRelativePath.value.split('/').map((segment, index, segments) => ({
        label: segment,
        path: segments.slice(0, index + 1).join('/'),
      }))
    : [],
)
const selectedFile = computed(
  () => files.value.find((file) => file.path === selectedFilePath.value) ?? null,
)
const selectedFileDetails = computed(() => {
  const selected = selectedFile.value
  if (!selected) {
    return null
  }

  return {
    ...selected,
    ...(selectedFileMetadataPath.value === selected.path ? selectedFileMetadata.value : null),
  }
})
const hasFiles = computed(() => directories.value.length > 0 || files.value.length > 0)
const selectedPreviewUrl = computed(() => {
  const selected = selectedFile.value
  if (!selected) {
    return ''
  }

  const thumbnailPath = getThumbnailPath(selected, 'large')
  if (!thumbnailPath) {
    return ''
  }

  return thumbnailUrls.value[thumbnailPath] ?? ''
})
const startPrintBusy = computed(() => store.activeCommands.includes('print-start'))
const canStartSelectedFile = computed(
  () => Boolean(selectedFileDetails.value) && store.canStartSelectedFile,
)
const startPrintLabel = computed(() => (startPrintBusy.value ? 'Starting…' : 'Start Print'))
const startPrintHelper = computed(() => {
  if (!selectedFileDetails.value) {
    return ''
  }

  if (!store.isConnected) {
    return store.isConnecting
      ? 'Waiting for printer connection.'
      : 'Reconnect to the printer before starting this file.'
  }

  if (store.serverInfo?.klippy_state !== 'ready') {
    return 'Klipper must be ready before starting a print.'
  }

  if (store.isPrinting || store.isPaused || store.isQueueStarting) {
    return 'Finish or stop the current job before starting another file.'
  }

  if (startPrintBusy.value) {
    return 'Moonraker is loading the selected file now.'
  }

  if (!store.isFullyHomed) {
    return 'This printer is not fully homed yet. Starting this file will home the machine first.'
  }

  return 'Queue this file next and switch to the live print view.'
})

watch(
  [() => store.activePrinterId, () => store.isConnected],
  ([printerId, isConnected], previousValues) => {
    const previousPrinterId = previousValues?.[0]

    if (printerId !== previousPrinterId) {
      resetViewState()
      fileClient = null
      fileClientKey = ''
    }

    if (!isConnected) {
      directoryRequestId += 1
      metadataRequestId += 1
      clearSelection()
      directories.value = []
      files.value = []
      isLoading.value = false
      loadError.value = ''
      resetThumbnailState()
      return
    }

    void loadDirectory()
  },
  { immediate: true },
)

watch(currentRelativePath, () => {
  if (!store.isConnected) {
    return
  }

  clearSelection()
  void loadDirectory()
})

watch(selectedFilePath, (path) => {
  activePreviewActionPath.value = ''
  metadataError.value = ''
  isMobileTitleExpanded.value = false
  startPrintError.value = ''

  if (!path || !store.isConnected) {
    selectedFileMetadata.value = null
    selectedFileMetadataPath.value = ''
    isMetadataLoading.value = false
    return
  }

  void loadSelectedFileMetadata(path)
})

onBeforeUnmount(() => {
  desktopPointerQuery?.removeEventListener('change', syncDesktopPointerState)
  resetThumbnailState()
})

onMounted(() => {
  if (typeof window === 'undefined') {
    return
  }

  desktopPointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)')
  syncDesktopPointerState()
  desktopPointerQuery.addEventListener('change', syncDesktopPointerState)
})

function navigateToDirectory(path: string) {
  currentRelativePath.value = path
}

function navigateUp() {
  if (!currentRelativePath.value) {
    return
  }

  const segments = currentRelativePath.value.split('/')
  segments.pop()
  currentRelativePath.value = segments.join('/')
}

function selectFile(path: string) {
  selectedFilePath.value = path
}

function closeSelection() {
  isMobileTitleExpanded.value = false
  clearSelection()
}

function toggleMobileTitleExpanded() {
  isMobileTitleExpanded.value = !isMobileTitleExpanded.value
}

function syncDesktopPointerState() {
  isDesktopPointer.value = desktopPointerQuery?.matches ?? false
  if (isDesktopPointer.value) {
    activePreviewActionPath.value = ''
  }
}

function togglePreviewActions(path: string) {
  if (isDesktopPointer.value) {
    return
  }

  activePreviewActionPath.value = activePreviewActionPath.value === path ? '' : path
}

function openPreviewActions(path: string) {
  if (!isDesktopPointer.value) {
    return
  }

  activePreviewActionPath.value = path
}

function hidePreviewActions(path?: string) {
  if (!path || activePreviewActionPath.value === path) {
    activePreviewActionPath.value = ''
  }
}

function requestDelete(path: string) {
  activePreviewActionPath.value = ''
  pendingDeletePath.value = path
  deleteError.value = ''
}

function requestStartPrint(path: string) {
  if (startPrintBusy.value) {
    return
  }

  pendingStartPrintPath.value = path
  startPrintError.value = ''
}

function cancelStartPrint() {
  if (startPrintBusy.value) {
    return
  }

  pendingStartPrintPath.value = ''
}

async function confirmStartPrint() {
  if (!pendingStartPrintPath.value || startPrintBusy.value) {
    return
  }

  startPrintError.value = ''

  try {
    await store.startPrint(pendingStartPrintPath.value)
    pendingStartPrintPath.value = ''

    if (store.activePrinterId) {
      await router.push(`/printer/${store.activePrinterId}/print`)
    }
  } catch (error) {
    startPrintError.value = error instanceof Error ? error.message : 'Unable to start print'
  }
}

function cancelDelete() {
  if (isDeleting.value) {
    return
  }

  pendingDeletePath.value = ''
  deleteError.value = ''
}

async function confirmDelete() {
  if (!pendingDeletePath.value || isDeleting.value) {
    return
  }

  isDeleting.value = true
  deleteError.value = ''

  try {
    const client = await getFileClient()
    await client.deleteFile(ROOT, pendingDeletePath.value)
    pendingDeletePath.value = ''
    clearSelection()
    resetThumbnailState()
    await loadDirectory()
  } catch (error) {
    deleteError.value = error instanceof Error ? error.message : 'Unable to delete file'
  } finally {
    isDeleting.value = false
  }
}

async function loadDirectory() {
  const requestId = ++directoryRequestId
  isLoading.value = true
  loadError.value = ''

  try {
    const client = await getFileClient()
    const result = await client.getDirectory(currentDirectoryPath.value, true)

    if (requestId !== directoryRequestId) {
      return
    }

    directories.value = [...result.dirs]
      .filter((entry) => !HIDDEN_DIRECTORY_NAMES.has(entry.dirname.toLowerCase()))
      .map((entry) => ({
        ...entry,
        path: joinRelativePath(currentRelativePath.value, entry.dirname),
      }))
      .sort((left, right) => left.dirname.localeCompare(right.dirname))

    files.value = [...result.files]
      .filter((entry) => isPrintableFile(entry.filename))
      .map((entry) => ({
        ...entry,
        path: joinRelativePath(currentRelativePath.value, entry.filename),
      }))
      .sort(
        (left, right) =>
          right.modified - left.modified || left.filename.localeCompare(right.filename),
      )

    if (
      selectedFilePath.value &&
      !files.value.some((file) => file.path === selectedFilePath.value)
    ) {
      clearSelection()
    }

    void prefetchVisibleThumbnails(files.value)
  } catch (error) {
    if (requestId !== directoryRequestId) {
      return
    }

    directories.value = []
    files.value = []
    loadError.value = error instanceof Error ? error.message : 'Unable to load files'
  } finally {
    if (requestId === directoryRequestId) {
      isLoading.value = false
    }
  }
}

async function loadSelectedFileMetadata(path: string) {
  const requestId = ++metadataRequestId
  isMetadataLoading.value = true

  try {
    const client = await getFileClient()
    const metadata = await client.getMetadata(path)

    if (requestId !== metadataRequestId || selectedFilePath.value !== path) {
      return
    }

    selectedFileMetadata.value = metadata
    selectedFileMetadataPath.value = path

    const selected = selectedFile.value
    if (selected) {
      void ensureThumbnailUrlForFile(selected, 'large')
    }
  } catch (error) {
    if (requestId !== metadataRequestId || selectedFilePath.value !== path) {
      return
    }

    metadataError.value = error instanceof Error ? error.message : 'Unable to load file metadata'
  } finally {
    if (requestId === metadataRequestId && selectedFilePath.value === path) {
      isMetadataLoading.value = false
    }
  }
}

async function prefetchVisibleThumbnails(nextFiles: PrintableFileEntry[]) {
  const visibleFiles = nextFiles.slice(0, 18)
  await Promise.allSettled(visibleFiles.map((file) => ensureThumbnailUrlForFile(file, 'large')))
}

async function ensureThumbnailUrlForFile(file: PrintableFileEntry, variant: 'large') {
  const thumbnailPath = getThumbnailPath(file, variant)
  if (!thumbnailPath) {
    return null
  }

  return ensureThumbnailUrl(thumbnailPath)
}

async function ensureThumbnailUrl(path: string) {
  const existingUrl = thumbnailUrls.value[path]
  if (existingUrl) {
    return existingUrl
  }

  if (thumbnailLoadFailures.value[path]) {
    return null
  }

  const pendingFetch = pendingThumbnailFetches.get(path)
  if (pendingFetch) {
    return pendingFetch
  }

  const generation = thumbnailGeneration
  const nextFetch = (async () => {
    try {
      const client = await getFileClient()
      const blob = await client.downloadFile(ROOT, path)
      const objectUrl = URL.createObjectURL(blob)

      if (generation !== thumbnailGeneration) {
        URL.revokeObjectURL(objectUrl)
        return null
      }

      thumbnailUrls.value = {
        ...thumbnailUrls.value,
        [path]: objectUrl,
      }

      return objectUrl
    } catch {
      thumbnailLoadFailures.value = {
        ...thumbnailLoadFailures.value,
        [path]: true,
      }
      return null
    } finally {
      pendingThumbnailFetches.delete(path)
    }
  })()

  pendingThumbnailFetches.set(path, nextFetch)
  return nextFetch
}

async function getFileClient() {
  const nextKey = JSON.stringify(store.profile)
  if (fileClient && fileClientKey === nextKey) {
    return fileClient
  }

  const nextClient = new MoonrakerClient({ ...store.profile })
  if (store.profile.authMode === 'password') {
    await nextClient.login()
  }

  fileClient = nextClient
  fileClientKey = nextKey
  return nextClient
}

function clearSelection() {
  activePreviewActionPath.value = ''
  selectedFilePath.value = ''
  selectedFileMetadata.value = null
  selectedFileMetadataPath.value = ''
  isMetadataLoading.value = false
  metadataError.value = ''
  pendingStartPrintPath.value = ''
  pendingDeletePath.value = ''
  deleteError.value = ''
}

function resetViewState() {
  directoryRequestId += 1
  metadataRequestId += 1
  currentRelativePath.value = ''
  directories.value = []
  files.value = []
  loadError.value = ''
  clearSelection()
  resetThumbnailState()
}

function resetThumbnailState() {
  thumbnailGeneration += 1

  for (const url of Object.values(thumbnailUrls.value)) {
    URL.revokeObjectURL(url)
  }

  thumbnailUrls.value = {}
  thumbnailLoadFailures.value = {}
  pendingThumbnailFetches.clear()
}

function isPrintableFile(filename: string) {
  const normalized = filename.toLowerCase()
  return PRINTABLE_EXTENSIONS.some((extension) => normalized.endsWith(extension))
}

function getThumbnailPath(file: PrintableFileEntry, variant: 'large') {
  const thumbnails = file.thumbnails
  if (!thumbnails?.length) {
    return ''
  }

  const sortedThumbnails = [...thumbnails].sort(
    (left, right) => left.width * left.height - right.width * right.height,
  )
  const selectedThumbnail = variant === 'large' ? sortedThumbnails.at(-1) : null
  if (!selectedThumbnail) {
    return ''
  }

  return resolveRelativePath(getParentPath(file.path), selectedThumbnail.relative_path)
}

function joinRelativePath(basePath: string, leaf: string) {
  return [basePath, leaf].filter(Boolean).join('/')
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

function formatDate(timestamp?: number) {
  if (!timestamp) {
    return 'Unavailable'
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(timestamp * 1000)
}

function formatRelativeDate(timestamp?: number) {
  if (!timestamp) {
    return 'Unavailable'
  }

  const elapsedSeconds = Math.round(timestamp - Date.now() / 1000)
  const absoluteSeconds = Math.abs(elapsedSeconds)
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

  if (absoluteSeconds < 60) {
    return formatter.format(elapsedSeconds, 'second')
  }

  if (absoluteSeconds < 3600) {
    return formatter.format(Math.round(elapsedSeconds / 60), 'minute')
  }

  if (absoluteSeconds < 86400) {
    return formatter.format(Math.round(elapsedSeconds / 3600), 'hour')
  }

  if (absoluteSeconds < 604800) {
    return formatter.format(Math.round(elapsedSeconds / 86400), 'day')
  }

  if (absoluteSeconds < 2629800) {
    return formatter.format(Math.round(elapsedSeconds / 604800), 'week')
  }

  if (absoluteSeconds < 31557600) {
    return formatter.format(Math.round(elapsedSeconds / 2629800), 'month')
  }

  return formatter.format(Math.round(elapsedSeconds / 31557600), 'year')
}

function formatBytes(bytes?: number) {
  if (typeof bytes !== 'number' || Number.isNaN(bytes)) {
    return 'Unavailable'
  }

  if (bytes < 1024) {
    return `${bytes} B`
  }

  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unitIndex = 0

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }

  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unitIndex]}`
}

function formatDuration(totalSeconds?: number) {
  if (!totalSeconds) {
    return 'Unavailable'
  }

  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)

  if (hours > 0) {
    return `${hours}h ${minutes}m`
  }

  return `${minutes}m`
}

function formatMillimeters(value?: number) {
  if (typeof value !== 'number') {
    return 'Unavailable'
  }

  return `${value.toFixed(value >= 10 ? 1 : 2)} mm`
}

function formatFilamentLength(value?: number) {
  if (typeof value !== 'number') {
    return 'Unavailable'
  }

  if (value >= 1000) {
    return `${(value / 1000).toFixed(2)} m`
  }

  return `${value.toFixed(0)} mm`
}

function formatFilamentWeight(value?: number) {
  if (typeof value !== 'number') {
    return 'Unavailable'
  }

  return `${value.toFixed(value >= 100 ? 0 : 1)} g`
}

function getPrimaryMetadataHint(file: PrintableFileEntry) {
  if (file.estimated_time) {
    return formatDuration(file.estimated_time)
  }

  if (file.slicer) {
    return file.slicer
  }

  return 'Metadata pending'
}

function hasThumbnail(file: PrintableFileEntry) {
  return Boolean(getThumbnailPath(file, 'large'))
}

function getThumbnailUrl(file: PrintableFileEntry, variant: 'large') {
  const thumbnailPath = getThumbnailPath(file, variant)
  if (!thumbnailPath) {
    return ''
  }

  return thumbnailUrls.value[thumbnailPath] ?? ''
}

function getFilamentWeightHint(file: PrintableFileEntry) {
  return formatFilamentWeight(file.filament_weight_total)
}

function getDeleteLabel(path: string) {
  return path.split('/').at(-1) ?? path
}
</script>

<template>
  <div class="files-view">
    <template v-if="store.isConnected || store.isConnecting">
      <header class="topbar">
        <p class="eyebrow">Files</p>
        <span :class="['status-pill', store.connectionBadge.tone]">
          {{ store.connectionBadge.label }}
        </span>
      </header>

      <div class="toolbar">
        <div v-if="pathSegments.length" class="breadcrumbs" aria-label="Current folder">
          <template v-for="segment in pathSegments" :key="segment.path">
            <span v-if="segment.path !== pathSegments[0]?.path" class="crumb-separator">/</span>
            <button
              class="crumb"
              type="button"
              :disabled="segment.path === currentRelativePath"
              @click="navigateToDirectory(segment.path)"
            >
              {{ segment.label }}
            </button>
          </template>
        </div>

        <div v-else class="toolbar-spacer"></div>

        <button v-if="currentRelativePath" class="ghost-button" type="button" @click="navigateUp">
          Up
        </button>
      </div>

      <p v-if="loadError" class="error-banner">{{ loadError }}</p>

      <section v-if="directories.length" class="directory-section">
        <div class="section-heading">
          <p class="section-label">Folders</p>
        </div>

        <div class="directory-grid">
          <button
            v-for="directory in directories"
            :key="directory.path"
            class="directory-card"
            type="button"
            @click="navigateToDirectory(directory.path)"
          >
            <div class="directory-icon" aria-hidden="true">
              <Folder />
            </div>
            <div>
              <strong>{{ directory.dirname }}</strong>
              <p>{{ formatDate(directory.modified) }}</p>
            </div>
          </button>
        </div>
      </section>

      <div class="section-heading file-count-row">
        <span>{{ files.length }} file{{ files.length === 1 ? '' : 's' }}</span>
      </div>

      <section class="browser-shell">
        <div class="browser-main">
          <section class="file-section">
            <div v-if="isLoading" class="empty-state loading-state">
              <strong>Loading files</strong>
              <p>Fetching the current `gcodes` directory from Moonraker.</p>
            </div>

            <div v-else-if="!hasFiles" class="empty-state">
              <strong>This folder is empty</strong>
              <p>No printable files or subfolders were found in this directory.</p>
            </div>

            <div v-else class="file-list">
              <button
                v-for="file in files"
                :key="file.path"
                class="file-card"
                :class="{ selected: file.path === selectedFilePath }"
                type="button"
                @click="selectFile(file.path)"
              >
                <div class="file-preview" :class="{ placeholder: !getThumbnailUrl(file, 'large') }">
                  <img
                    v-if="getThumbnailUrl(file, 'large')"
                    :src="getThumbnailUrl(file, 'large')"
                    :alt="`${file.filename} thumbnail`"
                  />
                  <div v-else class="file-preview-fallback">
                    <span>{{ hasThumbnail(file) ? 'LOAD' : 'GCODE' }}</span>
                  </div>
                </div>

                <div class="file-copy">
                  <strong>{{ file.filename }}</strong>
                  <p>{{ formatBytes(file.size) }} · {{ formatRelativeDate(file.modified) }}</p>
                  <div class="meta-pills">
                    <span class="meta-pill">{{ getPrimaryMetadataHint(file) }}</span>
                    <span class="meta-pill meta-pill-secondary">
                      {{ getFilamentWeightHint(file) }}
                    </span>
                  </div>
                </div>
              </button>
            </div>
          </section>
        </div>

        <div class="desktop-rail">
          <aside class="detail-card desktop-detail" :class="{ empty: !selectedFileDetails }">
            <template v-if="selectedFileDetails">
              <div class="detail-header">
                <div class="detail-header-copy">
                  <p class="eyebrow">File</p>
                  <h2>{{ selectedFileDetails.filename || selectedFileDetails.path }}</h2>
                </div>
              </div>

              <p v-if="startPrintError" class="error-banner compact">{{ startPrintError }}</p>
              <p v-else-if="startPrintHelper" class="helper-copy">{{ startPrintHelper }}</p>

              <div
                class="detail-preview-shell"
                :class="{
                  open: activePreviewActionPath === selectedFileDetails.path,
                }"
                @mouseenter="openPreviewActions(selectedFileDetails.path)"
                @mouseleave="hidePreviewActions(selectedFileDetails.path)"
              >
                <button
                  class="detail-preview detail-preview-button"
                  :class="{
                    placeholder: !selectedPreviewUrl,
                    open: activePreviewActionPath === selectedFileDetails.path,
                  }"
                  type="button"
                  @click="togglePreviewActions(selectedFileDetails.path)"
                >
                  <img
                    v-if="selectedPreviewUrl"
                    :src="selectedPreviewUrl"
                    :alt="`${selectedFileDetails.filename} preview`"
                  />
                  <div v-else class="detail-preview-fallback">No preview thumbnail</div>
                </button>
                <div
                  v-if="activePreviewActionPath === selectedFileDetails.path"
                  class="detail-preview-overlay"
                >
                  <button
                    class="primary-button"
                    type="button"
                    :disabled="!canStartSelectedFile"
                    @click.stop="requestStartPrint(selectedFileDetails.path)"
                  >
                    {{ startPrintLabel }}
                  </button>
                  <button
                    class="danger-button"
                    type="button"
                    @click.stop="requestDelete(selectedFileDetails.path)"
                  >
                    Delete File
                  </button>
                </div>
              </div>

              <p v-if="metadataError" class="error-banner compact">{{ metadataError }}</p>
              <p v-else-if="isMetadataLoading" class="helper-copy">
                Refreshing metadata from Moonraker.
              </p>

              <dl class="detail-metrics">
                <div>
                  <dt>Modified</dt>
                  <dd>{{ formatDate(selectedFileDetails.modified) }}</dd>
                </div>
                <div>
                  <dt>Size</dt>
                  <dd>{{ formatBytes(selectedFileDetails.size) }}</dd>
                </div>
                <div>
                  <dt>Estimated time</dt>
                  <dd>{{ formatDuration(selectedFileDetails.estimated_time) }}</dd>
                </div>
                <div>
                  <dt>Slicer</dt>
                  <dd>
                    {{
                      selectedFileDetails.slicer
                        ? `${selectedFileDetails.slicer}${selectedFileDetails.slicer_version ? ` ${selectedFileDetails.slicer_version}` : ''}`
                        : 'Unavailable'
                    }}
                  </dd>
                </div>
                <div>
                  <dt>Object height</dt>
                  <dd>{{ formatMillimeters(selectedFileDetails.object_height) }}</dd>
                </div>
                <div>
                  <dt>Layer height</dt>
                  <dd>{{ formatMillimeters(selectedFileDetails.layer_height) }}</dd>
                </div>
                <div>
                  <dt>First layer</dt>
                  <dd>{{ formatMillimeters(selectedFileDetails.first_layer_height) }}</dd>
                </div>
                <div>
                  <dt>Filament</dt>
                  <dd>{{ formatFilamentLength(selectedFileDetails.filament_total) }}</dd>
                </div>
                <div>
                  <dt>Weight</dt>
                  <dd>{{ formatFilamentWeight(selectedFileDetails.filament_weight_total) }}</dd>
                </div>
              </dl>
            </template>
            <template v-else>
              <div class="detail-empty-state">
                <p class="eyebrow">File</p>
                <h2>No file selected</h2>
                <p>Select a gcode file to view metadata and preview details.</p>
              </div>
            </template>
          </aside>
        </div>
      </section>
    </template>

    <section v-else-if="isOffline" class="offline-state">
      <strong>Printer unavailable</strong>
      <p>Reconnect to browse printable files from the `gcodes` root.</p>
    </section>

    <div v-if="selectedFileDetails" class="mobile-detail-backdrop" @click.self="closeSelection">
      <section class="detail-card mobile-detail" @click="hidePreviewActions()">
        <div class="detail-header">
          <div class="detail-header-copy">
            <p class="eyebrow">File</p>
            <h2>
              <button
                class="detail-title-button"
                :class="{ expanded: isMobileTitleExpanded }"
                type="button"
                @click="toggleMobileTitleExpanded"
              >
                <span>{{ selectedFileDetails.filename || selectedFileDetails.path }}</span>
              </button>
            </h2>
          </div>
          <button class="ghost-button detail-close-button" type="button" @click="closeSelection">
            Close
          </button>
        </div>

        <p v-if="startPrintError" class="error-banner compact">{{ startPrintError }}</p>
        <p v-else-if="startPrintHelper" class="helper-copy">{{ startPrintHelper }}</p>

        <div
          class="detail-preview-shell"
          :class="{
            open: activePreviewActionPath === selectedFileDetails.path,
          }"
          @click.stop
        >
          <button
            class="detail-preview detail-preview-button"
            :class="{
              placeholder: !selectedPreviewUrl,
              open: activePreviewActionPath === selectedFileDetails.path,
            }"
            type="button"
            @click="togglePreviewActions(selectedFileDetails.path)"
          >
            <img
              v-if="selectedPreviewUrl"
              :src="selectedPreviewUrl"
              :alt="`${selectedFileDetails.filename} preview`"
            />
            <div v-else class="detail-preview-fallback">No preview thumbnail</div>
          </button>
          <div
            v-if="activePreviewActionPath === selectedFileDetails.path"
            class="detail-preview-overlay"
            @click="hidePreviewActions(selectedFileDetails.path)"
          >
            <button
              class="primary-button"
              type="button"
              :disabled="!canStartSelectedFile"
              @click.stop="requestStartPrint(selectedFileDetails.path)"
            >
              {{ startPrintLabel }}
            </button>
            <button
              class="danger-button"
              type="button"
              @click.stop="requestDelete(selectedFileDetails.path)"
            >
              Delete File
            </button>
          </div>
        </div>

        <p v-if="metadataError" class="error-banner compact">{{ metadataError }}</p>
        <p v-else-if="isMetadataLoading" class="helper-copy">Refreshing metadata from Moonraker.</p>

        <dl class="detail-metrics">
          <div>
            <dt>Modified</dt>
            <dd>{{ formatDate(selectedFileDetails.modified) }}</dd>
          </div>
          <div>
            <dt>Size</dt>
            <dd>{{ formatBytes(selectedFileDetails.size) }}</dd>
          </div>
          <div>
            <dt>Estimated time</dt>
            <dd>{{ formatDuration(selectedFileDetails.estimated_time) }}</dd>
          </div>
          <div>
            <dt>Slicer</dt>
            <dd>
              {{
                selectedFileDetails.slicer
                  ? `${selectedFileDetails.slicer}${selectedFileDetails.slicer_version ? ` ${selectedFileDetails.slicer_version}` : ''}`
                  : 'Unavailable'
              }}
            </dd>
          </div>
          <div>
            <dt>Object height</dt>
            <dd>{{ formatMillimeters(selectedFileDetails.object_height) }}</dd>
          </div>
          <div>
            <dt>Layer height</dt>
            <dd>{{ formatMillimeters(selectedFileDetails.layer_height) }}</dd>
          </div>
          <div>
            <dt>First layer</dt>
            <dd>{{ formatMillimeters(selectedFileDetails.first_layer_height) }}</dd>
          </div>
          <div>
            <dt>Filament</dt>
            <dd>{{ formatFilamentLength(selectedFileDetails.filament_total) }}</dd>
          </div>
          <div>
            <dt>Weight</dt>
            <dd>{{ formatFilamentWeight(selectedFileDetails.filament_weight_total) }}</dd>
          </div>
        </dl>
      </section>
    </div>

    <div v-if="pendingDeletePath" class="dialog-backdrop" @click.self="cancelDelete">
      <section class="dialog">
        <header class="dialog-header">
          <div>
            <p class="eyebrow danger">Delete file</p>
            <h2>Delete {{ getDeleteLabel(pendingDeletePath) }}</h2>
          </div>
          <button class="ghost-button" type="button" :disabled="isDeleting" @click="cancelDelete">
            Cancel
          </button>
        </header>

        <p class="dialog-copy">
          This permanently removes the selected file from the Moonraker `gcodes` root.
        </p>

        <p v-if="deleteError" class="error-banner compact">{{ deleteError }}</p>

        <div class="dialog-actions">
          <button class="danger-button" type="button" :disabled="isDeleting" @click="confirmDelete">
            {{ isDeleting ? 'Deleting…' : 'Delete' }}
          </button>
        </div>
      </section>
    </div>

    <div v-if="pendingStartPrintPath" class="dialog-backdrop" @click.self="cancelStartPrint">
      <section class="dialog">
        <header class="dialog-header">
          <div>
            <p class="eyebrow">Start Print</p>
            <h2>Start {{ getDeleteLabel(pendingStartPrintPath) }}</h2>
          </div>
          <button
            class="ghost-button"
            type="button"
            :disabled="startPrintBusy"
            @click="cancelStartPrint"
          >
            Cancel
          </button>
        </header>

        <p class="dialog-copy">
          {{
            store.isFullyHomed
              ? "This adds the selected file to Moonraker's queue, jumps it to the front, and starts it as the next job."
              : 'This printer is not fully homed. Skipper will home the machine first, then queue the selected file and start it.'
          }}
        </p>

        <p v-if="startPrintError" class="error-banner compact">{{ startPrintError }}</p>

        <div class="dialog-actions">
          <button
            class="primary-button"
            type="button"
            :disabled="startPrintBusy"
            @click="confirmStartPrint"
          >
            {{ startPrintLabel }}
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.files-view {
  display: grid;
  gap: 1rem;
  align-content: start;
  min-height: 100%;
}

.topbar,
.toolbar,
.detail-header,
.dialog-header,
.dialog-actions {
  display: flex;
  align-items: center;
}

.topbar {
  justify-content: space-between;
  gap: 1rem;
  min-height: 2.8rem;
}

.eyebrow {
  margin: 0 0 0.2rem;
  color: #56f07d;
  font-size: 0.82rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.eyebrow.danger {
  color: #ff7282;
}

h2,
.helper-copy,
.dialog-copy,
.offline-state p,
.empty-state p {
  margin: 0;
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

.browser-shell {
  display: grid;
  gap: 1rem;
}

.browser-main {
  display: grid;
  gap: 1rem;
  min-width: 0;
}

.desktop-rail {
  display: grid;
  gap: 0.8rem;
  align-content: start;
}

.detail-card,
.dialog,
.offline-state {
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(18, 23, 37, 0.96), rgba(10, 13, 22, 0.98));
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.22);
}

.detail-card,
.dialog,
.offline-state {
  padding: 1.1rem;
}

.toolbar {
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.toolbar-spacer {
  min-height: 1px;
  flex: 1;
}

.breadcrumbs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.2rem;
}

.crumb,
.ghost-button,
.primary-button,
.directory-card,
.file-card,
.danger-button,
.detail-preview-button {
  border: 0;
  border-radius: 1rem;
  font: inherit;
}

.crumb,
.ghost-button,
.primary-button {
  padding: 0.6rem 0.85rem;
  color: #eef2ff;
}

.ghost-button {
  background: rgba(255, 255, 255, 0.08);
}

.primary-button {
  background: linear-gradient(135deg, #1fce72, #10975f);
  color: #04150d;
  font-weight: 700;
}

.crumb:disabled {
  opacity: 0.52;
}

.crumb-separator {
  color: #6f7a96;
}

.helper-copy {
  margin-top: 0.8rem;
  color: #a6b0cc;
}

.error-banner {
  margin-top: 0.9rem;
  padding: 0.8rem 0.95rem;
  border-radius: 1rem;
  background: rgba(148, 32, 50, 0.26);
  color: #ff9aa7;
}

.error-banner.compact {
  margin-top: 0.75rem;
}

.directory-section,
.file-section {
  display: grid;
  gap: 0.8rem;
}

.directory-section {
  margin-top: 1rem;
}

.section-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  color: #8f99b6;
  font-size: 0.88rem;
}

.file-count-row {
  justify-content: flex-end;
}

.section-label {
  margin: 0;
  color: #edf2ff;
  font-weight: 700;
  letter-spacing: 0.03em;
}

.directory-grid,
.file-list {
  display: grid;
  gap: 0.8rem;
}

.directory-grid {
  grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
}

.file-list {
  grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
  align-items: start;
}

.directory-card,
.file-card {
  display: grid;
  gap: 0.85rem;
  align-items: center;
  width: 100%;
  padding: 0.9rem;
  background: rgba(255, 255, 255, 0.04);
  color: inherit;
  text-align: left;
  transition:
    transform 160ms ease,
    border-color 160ms ease,
    box-shadow 160ms ease,
    background 160ms ease;
}

.directory-card,
.file-card {
  border: 1px solid rgba(112, 130, 168, 0.16);
}

.directory-card:hover,
.directory-card:focus-visible,
.file-card:hover,
.file-card:focus-visible {
  border-color: rgba(112, 130, 168, 0.28);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.04);
}

.directory-card {
  grid-template-columns: auto minmax(0, 1fr);
}

.directory-icon,
.file-preview {
  display: grid;
  place-items: center;
  border-radius: 1rem;
  background:
    radial-gradient(circle at top, rgba(81, 98, 147, 0.28), transparent 56%),
    linear-gradient(135deg, #1b2337, #0e1320);
}

.directory-icon {
  min-width: 4.2rem;
  min-height: 4.2rem;
  color: #7bd7ff;
}

.directory-icon svg {
  width: 1.65rem;
  height: 1.65rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.directory-card strong,
.file-copy strong {
  display: block;
  margin: 0;
  word-break: break-word;
}

.file-copy strong {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.directory-card p,
.file-copy p {
  margin: 0.3rem 0 0;
  color: #9ca7c7;
  font-size: 0.9rem;
}

.file-card {
  grid-template-columns: minmax(6.5rem, 7.75rem) minmax(0, 1fr);
  align-items: stretch;
}

.file-card.selected {
  box-shadow:
    inset 0 0 0 1px rgba(87, 242, 143, 0.28),
    0 0 0 1px rgba(87, 242, 143, 0.12);
}

.file-preview {
  min-height: 7.2rem;
  overflow: hidden;
}

.file-preview.placeholder {
  background: linear-gradient(135deg, rgba(27, 35, 55, 0.95), rgba(14, 19, 32, 0.95));
}

.file-preview img,
.detail-preview img {
  display: block;
  width: 100%;
  height: 100%;
  max-width: 100%;
}

.file-preview img {
  object-fit: cover;
}

.detail-preview img {
  object-fit: contain;
}

.file-preview-fallback,
.detail-preview-fallback {
  color: #9ca7c7;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.meta-pill {
  display: inline-flex;
  padding: 0.35rem 0.65rem;
  border-radius: 999px;
  background: rgba(87, 242, 143, 0.12);
  color: #74f09a;
  font-size: 0.78rem;
  font-weight: 700;
}

.meta-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.65rem;
}

.meta-pill-secondary {
  background: rgba(70, 167, 255, 0.14);
  color: #82beff;
}

.detail-card {
  display: grid;
  gap: 1rem;
}

.detail-card.empty {
  align-content: start;
}

.detail-header {
  gap: 1rem;
}

.detail-header-copy {
  min-width: 0;
}

.detail-title-button {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
}

.detail-header h2 {
  font-size: 1.3rem;
  line-height: 1.1;
  word-break: break-word;
}

.detail-preview {
  width: 100%;
  min-height: 16rem;
  overflow: hidden;
  border-radius: 1.2rem;
  background:
    radial-gradient(circle at top, rgba(81, 98, 147, 0.28), transparent 56%),
    linear-gradient(135deg, #1b2337, #0e1320);
}

.detail-preview.placeholder {
  display: grid;
  place-items: center;
}

.detail-preview-shell {
  position: relative;
  overflow: hidden;
  border-radius: 1.2rem;
}

.detail-preview-button {
  width: 100%;
  padding: 0;
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition: box-shadow 160ms ease;
}

.detail-preview-button:hover,
.detail-preview-button:focus-visible,
.detail-preview-button.open {
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.08),
    0 0 0 1px rgba(112, 130, 168, 0.18);
}

.detail-preview-button:focus-visible {
  outline: 2px solid rgba(123, 215, 255, 0.8);
  outline-offset: 3px;
}

.detail-preview-overlay {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: end;
  align-content: center;
  gap: 0.85rem;
  padding: 1rem;
  border-radius: inherit;
  background: rgba(3, 6, 14, 0.68);
  backdrop-filter: blur(6px);
}

.detail-preview-overlay .primary-button,
.detail-preview-overlay .danger-button {
  width: 100%;
  min-width: 0;
  min-height: 3rem;
}

.detail-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.9rem;
  margin: 0;
}

.detail-metrics div {
  min-width: 0;
}

.detail-metrics dt {
  color: #8691b1;
  font-size: 0.78rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.detail-metrics dd {
  margin: 0.2rem 0 0;
  color: #f3f6ff;
  word-break: break-word;
}

.detail-empty-state {
  display: grid;
  gap: 0.6rem;
  align-content: start;
  min-height: 16rem;
}

.detail-empty-state p:last-child {
  color: #a6b0cc;
}

.danger-button {
  padding: 0.85rem 1.1rem;
  background: linear-gradient(135deg, #ff7f7f, #f45b5b);
  color: #260708;
  font-weight: 700;
}

.primary-button:disabled,
.ghost-button:disabled,
.danger-button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.empty-state,
.offline-state {
  display: grid;
  gap: 0.5rem;
  place-items: start;
}

.loading-state {
  min-height: 10rem;
  align-content: center;
}

.mobile-detail-backdrop,
.dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: grid;
  padding: 1rem;
  background: rgba(2, 4, 10, 0.72);
}

.mobile-detail-backdrop {
  place-items: end center;
}

.dialog-backdrop {
  place-items: center;
}

.mobile-detail {
  position: relative;
  width: min(100%, 34rem);
  max-height: min(calc(var(--app-height) - 2rem), 50rem);
  overflow-y: auto;
  animation: mobile-detail-enter 220ms ease-out;
  overscroll-behavior: contain;
}

.mobile-detail .detail-header {
  align-items: flex-start;
  justify-content: space-between;
  padding-right: 4.9rem;
}

.mobile-detail .detail-title-button > span {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.mobile-detail .detail-title-button.expanded > span {
  display: block;
  overflow: visible;
  -webkit-line-clamp: unset;
}

.detail-close-button {
  position: absolute;
  top: 1.1rem;
  right: 1.1rem;
  z-index: 1;
}

.desktop-detail {
  display: none;
}

.dialog {
  width: min(100%, 28rem);
  max-height: min(100%, 40rem);
  overflow-y: auto;
}

.dialog-header {
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.85rem;
}

.dialog-header h2 {
  margin: 0;
  line-height: 1.1;
  word-break: break-word;
  overflow-wrap: anywhere;
}

.dialog-copy {
  margin-top: 1rem;
  color: #bac4dd;
  line-height: 1.5;
}

.dialog-actions {
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 1rem;
}

@media (min-width: 760px) {
  .file-list {
    grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr));
  }
}

@media (min-width: 1080px) {
  .file-count-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 24rem;
    align-items: center;
    padding-right: 0;
  }

  .file-count-row span {
    grid-column: 2;
    justify-self: end;
    padding-right: 1.1rem;
  }

  .browser-shell {
    grid-template-columns: minmax(0, 1fr) 24rem;
    align-items: start;
  }

  .desktop-detail {
    display: grid;
    position: sticky;
    top: 0;
    align-self: start;
  }

  .mobile-detail-backdrop {
    display: none;
  }

  .detail-title-button {
    pointer-events: none;
  }

  .file-list {
    grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
  }
}

@media (min-width: 1440px) {
  .file-count-row {
    grid-template-columns: minmax(0, 1fr) 26rem;
  }

  .browser-shell {
    grid-template-columns: minmax(0, 1fr) 26rem;
  }

  .file-list {
    grid-template-columns: repeat(auto-fit, minmax(19rem, 1fr));
  }
}

@keyframes mobile-detail-enter {
  from {
    transform: translateY(2rem);
    opacity: 0;
  }

  to {
    transform: translateY(0);
    opacity: 1;
  }
}
</style>
