<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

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

const currentRelativePath = ref('')
const directories = ref<DirectoryEntry[]>([])
const files = ref<PrintableFileEntry[]>([])
const isLoading = ref(false)
const loadError = ref('')
const selectedFilePath = ref('')
const selectedFileMetadata = ref<PrintMetadata | null>(null)
const isMetadataLoading = ref(false)
const metadataError = ref('')
const pendingDeletePath = ref('')
const isDeleting = ref(false)
const deleteError = ref('')

const thumbnailUrls = ref<Record<string, string>>({})
const thumbnailLoadFailures = ref<Record<string, boolean>>({})

let fileClient: MoonrakerClient | null = null
let fileClientKey = ''
let directoryRequestId = 0
let metadataRequestId = 0
let thumbnailGeneration = 0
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
    ...selectedFileMetadata.value,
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
  metadataError.value = ''
  selectedFileMetadata.value = null

  if (!path || !store.isConnected) {
    isMetadataLoading.value = false
    return
  }

  void loadSelectedFileMetadata(path)
})

onBeforeUnmount(() => {
  resetThumbnailState()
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
  clearSelection()
}

function requestDelete(path: string) {
  pendingDeletePath.value = path
  deleteError.value = ''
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
  await Promise.allSettled(visibleFiles.map((file) => ensureThumbnailUrlForFile(file, 'small')))
}

async function ensureThumbnailUrlForFile(file: PrintableFileEntry, variant: 'small' | 'large') {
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
  selectedFilePath.value = ''
  selectedFileMetadata.value = null
  isMetadataLoading.value = false
  metadataError.value = ''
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

function getThumbnailPath(file: PrintableFileEntry, variant: 'small' | 'large') {
  const thumbnails = file.thumbnails
  if (!thumbnails?.length) {
    return ''
  }

  const selectedThumbnail = [...thumbnails].sort((left, right) => {
    const areaDelta = left.width * left.height - right.width * right.height
    return variant === 'small' ? areaDelta : -areaDelta
  })[0]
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
  return Boolean(getThumbnailPath(file, 'small'))
}

function getThumbnailUrl(file: PrintableFileEntry, variant: 'small' | 'large') {
  const thumbnailPath = getThumbnailPath(file, variant)
  if (!thumbnailPath) {
    return ''
  }

  return thumbnailUrls.value[thumbnailPath] ?? ''
}

function getDeleteLabel(path: string) {
  return path.split('/').at(-1) ?? path
}
</script>

<template>
  <div class="files-view">
    <template v-if="store.isConnected || store.isConnecting">
      <header class="page-header">
        <div>
          <p class="eyebrow">Files</p>
          <h1>Printable files</h1>
        </div>
        <div class="printer-chip">
          <strong>{{ store.printerName }}</strong>
          <span :class="['status-pill', store.connectionBadge.tone]">
            {{ store.connectionBadge.label }}
          </span>
        </div>
      </header>

      <section class="browser-shell">
        <div class="browser-panel">
          <div class="toolbar">
            <div class="breadcrumbs" aria-label="Current folder">
              <button
                class="crumb root-crumb"
                type="button"
                :disabled="!currentRelativePath"
                @click="navigateToDirectory('')"
              >
                gcodes
              </button>
              <template v-for="segment in pathSegments" :key="segment.path">
                <span class="crumb-separator">/</span>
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

            <button
              class="ghost-button"
              type="button"
              :disabled="!currentRelativePath"
              @click="navigateUp"
            >
              Up
            </button>
          </div>

          <p class="printer-caption">
            Connected to {{ store.profile.host || 'no configured printer host' }}
          </p>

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
                <div class="directory-icon">DIR</div>
                <div>
                  <strong>{{ directory.dirname }}</strong>
                  <p>{{ formatDate(directory.modified) }}</p>
                </div>
              </button>
            </div>
          </section>

          <section class="file-section">
            <div class="section-heading">
              <p class="section-label">GCode</p>
              <span>{{ files.length }} file{{ files.length === 1 ? '' : 's' }}</span>
            </div>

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
                <div class="file-preview" :class="{ placeholder: !getThumbnailUrl(file, 'small') }">
                  <img
                    v-if="getThumbnailUrl(file, 'small')"
                    :src="getThumbnailUrl(file, 'small')"
                    :alt="`${file.filename} thumbnail`"
                  />
                  <div v-else class="file-preview-fallback">
                    <span>{{ hasThumbnail(file) ? 'LOAD' : 'GCODE' }}</span>
                  </div>
                </div>

                <div class="file-copy">
                  <strong>{{ file.filename }}</strong>
                  <p>{{ formatBytes(file.size) }} · {{ formatDate(file.modified) }}</p>
                  <span class="meta-pill">{{ getPrimaryMetadataHint(file) }}</span>
                </div>
              </button>
            </div>
          </section>
        </div>

        <aside v-if="selectedFileDetails" class="detail-card desktop-detail">
          <div class="detail-header">
            <div>
              <p class="eyebrow">File</p>
              <h2>{{ selectedFileDetails.filename || selectedFileDetails.path }}</h2>
            </div>
            <button class="ghost-button" type="button" @click="closeSelection">Close</button>
          </div>

          <div class="detail-preview" :class="{ placeholder: !selectedPreviewUrl }">
            <img
              v-if="selectedPreviewUrl"
              :src="selectedPreviewUrl"
              :alt="`${selectedFileDetails.filename} preview`"
            />
            <div v-else class="detail-preview-fallback">No preview thumbnail</div>
          </div>

          <p v-if="metadataError" class="error-banner compact">{{ metadataError }}</p>
          <p v-else-if="isMetadataLoading" class="helper-copy">
            Refreshing metadata from Moonraker.
          </p>

          <dl class="detail-metrics">
            <div>
              <dt>Path</dt>
              <dd>{{ selectedFileDetails.path }}</dd>
            </div>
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

          <div class="detail-actions">
            <button
              class="danger-button"
              type="button"
              @click="requestDelete(selectedFileDetails.path)"
            >
              Delete File
            </button>
          </div>
        </aside>
      </section>
    </template>

    <section v-else-if="isOffline" class="offline-state">
      <strong>Printer unavailable</strong>
      <p>Reconnect to browse printable files from the `gcodes` root.</p>
    </section>

    <div v-if="selectedFileDetails" class="mobile-detail-backdrop" @click.self="closeSelection">
      <section class="detail-card mobile-detail">
        <div class="detail-header">
          <div>
            <p class="eyebrow">File</p>
            <h2>{{ selectedFileDetails.filename || selectedFileDetails.path }}</h2>
          </div>
          <button class="ghost-button" type="button" @click="closeSelection">Close</button>
        </div>

        <div class="detail-preview" :class="{ placeholder: !selectedPreviewUrl }">
          <img
            v-if="selectedPreviewUrl"
            :src="selectedPreviewUrl"
            :alt="`${selectedFileDetails.filename} preview`"
          />
          <div v-else class="detail-preview-fallback">No preview thumbnail</div>
        </div>

        <p v-if="metadataError" class="error-banner compact">{{ metadataError }}</p>
        <p v-else-if="isMetadataLoading" class="helper-copy">Refreshing metadata from Moonraker.</p>

        <dl class="detail-metrics">
          <div>
            <dt>Path</dt>
            <dd>{{ selectedFileDetails.path }}</dd>
          </div>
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

        <div class="detail-actions">
          <button
            class="danger-button"
            type="button"
            @click="requestDelete(selectedFileDetails.path)"
          >
            Delete File
          </button>
        </div>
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
          <button class="ghost-button" type="button" :disabled="isDeleting" @click="cancelDelete">
            Keep File
          </button>
          <button class="danger-button" type="button" :disabled="isDeleting" @click="confirmDelete">
            {{ isDeleting ? 'Deleting…' : 'Delete' }}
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
  min-height: calc(100vh - 8rem);
}

.page-header,
.toolbar,
.detail-header,
.dialog-header,
.dialog-actions {
  display: flex;
  align-items: center;
}

.page-header {
  justify-content: space-between;
  gap: 1rem;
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

h1,
h2,
.printer-caption,
.helper-copy,
.dialog-copy,
.offline-state p,
.empty-state p {
  margin: 0;
}

h1 {
  font-size: clamp(1.45rem, 5vw, 2.3rem);
  line-height: 1.05;
}

.printer-chip {
  display: grid;
  justify-items: end;
  gap: 0.45rem;
  min-width: 0;
}

.printer-chip strong {
  max-width: 18rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-pill {
  padding: 0.35rem 0.7rem;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.status-pill.success {
  background: rgba(60, 227, 104, 0.14);
  color: #5ef082;
}

.status-pill.warning {
  background: rgba(255, 185, 70, 0.14);
  color: #ffca72;
}

.status-pill.danger {
  background: rgba(255, 93, 104, 0.14);
  color: #ff8894;
}

.browser-shell {
  display: grid;
  gap: 1rem;
}

.browser-panel,
.detail-card,
.dialog,
.offline-state {
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(18, 23, 37, 0.96), rgba(10, 13, 22, 0.98));
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.22);
}

.browser-panel,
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

.breadcrumbs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.2rem;
}

.crumb,
.ghost-button,
.directory-card,
.file-card,
.danger-button {
  border: 0;
  border-radius: 1rem;
  font: inherit;
}

.crumb,
.ghost-button {
  padding: 0.6rem 0.85rem;
  background: rgba(255, 255, 255, 0.08);
  color: #eef2ff;
}

.crumb:disabled {
  opacity: 0.52;
}

.root-crumb {
  font-weight: 700;
}

.crumb-separator {
  color: #6f7a96;
}

.printer-caption,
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
  font-weight: 800;
  letter-spacing: 0.08em;
}

.directory-card strong,
.file-copy strong {
  display: block;
  margin: 0;
  word-break: break-word;
}

.directory-card p,
.file-copy p {
  margin: 0.3rem 0 0;
  color: #9ca7c7;
  font-size: 0.9rem;
}

.file-card {
  grid-template-columns: minmax(5.4rem, 6rem) minmax(0, 1fr);
}

.file-card.selected {
  box-shadow:
    inset 0 0 0 1px rgba(87, 242, 143, 0.28),
    0 0 0 1px rgba(87, 242, 143, 0.12);
}

.file-preview {
  min-height: 5.8rem;
  overflow: hidden;
}

.file-preview.placeholder {
  background: linear-gradient(135deg, rgba(27, 35, 55, 0.95), rgba(14, 19, 32, 0.95));
}

.file-preview img,
.detail-preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.file-preview-fallback,
.detail-preview-fallback {
  color: #9ca7c7;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.meta-pill {
  display: inline-flex;
  margin-top: 0.65rem;
  padding: 0.35rem 0.65rem;
  border-radius: 999px;
  background: rgba(87, 242, 143, 0.12);
  color: #74f09a;
  font-size: 0.78rem;
  font-weight: 700;
}

.detail-card {
  display: grid;
  gap: 1rem;
}

.detail-header {
  justify-content: space-between;
  gap: 1rem;
}

.detail-header h2 {
  font-size: 1.3rem;
  line-height: 1.1;
}

.detail-preview {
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

.detail-actions {
  display: flex;
  justify-content: flex-end;
}

.danger-button {
  padding: 0.85rem 1.1rem;
  background: linear-gradient(135deg, #ff7f7f, #f45b5b);
  color: #260708;
  font-weight: 700;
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
  place-items: end center;
  padding: 1rem;
  background: rgba(2, 4, 10, 0.72);
}

.mobile-detail {
  width: min(100%, 34rem);
  max-height: min(88vh, 50rem);
  overflow-y: auto;
}

.desktop-detail {
  display: none;
}

.dialog {
  width: min(100%, 28rem);
}

.dialog-header {
  justify-content: space-between;
  gap: 0.85rem;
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
  .directory-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .file-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (min-width: 1080px) {
  .browser-shell {
    grid-template-columns: minmax(0, 1.35fr) minmax(20rem, 0.85fr);
    align-items: start;
  }

  .desktop-detail {
    display: grid;
    position: sticky;
    top: 1rem;
  }

  .mobile-detail-backdrop {
    display: none;
  }

  .file-list {
    grid-template-columns: 1fr;
  }
}
</style>
