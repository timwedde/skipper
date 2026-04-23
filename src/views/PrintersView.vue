<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";

import ConnectionPanel from "../components/ConnectionPanel.vue";
import { MoonrakerClient } from "../services/moonraker";
import { usePrinterStore } from "../stores/printer";
import type { ConnectionProfile, PrinterObjectMap } from "../types/moonraker";

const router = useRouter();
const store = usePrinterStore();
const isConnectionPanelOpen = ref(false);
const isFullscreen = ref(false);
const overviewState = ref<Record<string, PrinterOverviewState>>({});
let refreshTimer: number | null = null;

const printerCards = computed(() =>
  store.printers.map((printer) => {
    const isActive = store.activePrinterId === printer.id;
    const liveState =
      isActive && store.isConnected
        ? buildActivePrinterState()
        : (overviewState.value[printer.id] ?? null);
    const status = getPrinterStatus(liveState);

    return {
      id: printer.id,
      name: printer.profile.name || printer.profile.host || "Unnamed printer",
      endpoint: printer.profile.host
        ? `${printer.profile.useTls ? "https" : "http"}://${printer.profile.host}:${printer.profile.port}`
        : "No endpoint configured",
      statusLabel: status.label,
      statusTone: status.tone,
      progress:
        typeof liveState?.progress === "number" ? Math.round(liveState.progress * 100) : null,
      eta:
        typeof liveState?.etaSeconds === "number" && liveState.etaSeconds > 0
          ? formatDuration(liveState.etaSeconds)
          : null,
      layers:
        liveState?.currentLayer !== null &&
        liveState?.currentLayer !== undefined &&
        liveState.totalLayer !== null &&
        liveState.totalLayer !== undefined
          ? `${liveState.currentLayer} / ${liveState.totalLayer}`
          : null,
      nozzleTemp:
        typeof liveState?.nozzleTemp === "number" ? formatTemperature(liveState.nozzleTemp) : null,
      bedTemp: typeof liveState?.bedTemp === "number" ? formatTemperature(liveState.bedTemp) : null,
      active: isActive,
    };
  }),
);

watch(
  () => store.printers.map((printer) => printer.id).join("|"),
  () => {
    void refreshOverviewStates();
  },
);

onMounted(() => {
  void refreshOverviewStates();
  refreshTimer = window.setInterval(() => {
    void refreshOverviewStates();
  }, 15000);
  document.addEventListener("fullscreenchange", syncFullscreenState);
});

onBeforeUnmount(() => {
  if (refreshTimer !== null) {
    window.clearInterval(refreshTimer);
    refreshTimer = null;
  }
  document.removeEventListener("fullscreenchange", syncFullscreenState);
});

async function toggleFullscreen() {
  if (!document.fullscreenEnabled) {
    return;
  }

  if (document.fullscreenElement) {
    await document.exitFullscreen();
    return;
  }

  await document.documentElement.requestFullscreen();
}

function syncFullscreenState() {
  isFullscreen.value = document.fullscreenElement !== null;
}

function openPrinter(printerId: string) {
  void router.push(`/printer/${printerId}/print`);
}

function handleSaved(printerId: string) {
  void router.push(`/printer/${printerId}/print`);
}

function getPrinterStatus(state: PrinterOverviewState | null) {
  if (!state?.reachable) {
    return { label: "Offline", tone: "offline" };
  }

  const printState = state.printState.toLowerCase();

  if (printState.includes("print")) {
    return { label: "Printing", tone: "printing" };
  }

  if (printState.includes("pause")) {
    return { label: "Paused", tone: "paused" };
  }

  if (printState.includes("error") || printState.includes("shutdown")) {
    return { label: "Attention", tone: "warning" };
  }

  return { label: "Idle", tone: "idle" };
}

async function refreshOverviewStates() {
  const entries = await Promise.all(
    store.printers.map(async (printer) => {
      const state = await probePrinter(printer.profile);
      return [printer.id, state] as const;
    }),
  );

  overviewState.value = Object.fromEntries(entries);
}

async function probePrinter(profile: ConnectionProfile): Promise<PrinterOverviewState> {
  if (!profile.host) {
    return buildOfflineState();
  }

  const client = new MoonrakerClient(profile);

  try {
    await client.getAccessInfo();

    if (profile.authMode === "password") {
      if (!profile.password) {
        return buildOfflineState();
      }

      await client.login();
    }

    const result = await client.queryObjects({
      webhooks: null,
      print_stats: null,
      virtual_sdcard: ["progress"],
      display_status: ["progress"],
      extruder: ["temperature"],
      heater_bed: ["temperature"],
    });

    return buildOverviewState(result.status);
  } catch {
    return buildOfflineState();
  }
}

function buildActivePrinterState(): PrinterOverviewState {
  return {
    reachable: true,
    printState: store.printState,
    progress: store.progress,
    etaSeconds: store.etaSeconds,
    currentLayer: store.currentLayer,
    totalLayer: store.totalLayer,
    nozzleTemp: store.status.extruder?.temperature,
    bedTemp: store.hasBed ? store.status.heater_bed?.temperature : null,
  };
}

function buildOverviewState(status: PrinterObjectMap): PrinterOverviewState {
  const progress = status.display_status?.progress ?? status.virtual_sdcard?.progress ?? null;
  const printState = status.print_stats?.state ?? status.webhooks?.state ?? "idle";
  const printDuration = status.print_stats?.print_duration ?? 0;
  const etaSeconds =
    typeof progress === "number" && progress > 0
      ? Math.max(printDuration / progress - printDuration, 0)
      : null;

  return {
    reachable: true,
    printState,
    progress,
    etaSeconds,
    currentLayer: status.print_stats?.info?.current_layer ?? null,
    totalLayer: status.print_stats?.info?.total_layer ?? null,
    nozzleTemp: status.extruder?.temperature,
    bedTemp: status.heater_bed?.temperature ?? null,
  };
}

function buildOfflineState(): PrinterOverviewState {
  return {
    reachable: false,
    printState: "offline",
    progress: null,
    etaSeconds: null,
    currentLayer: null,
    totalLayer: null,
    nozzleTemp: null,
    bedTemp: null,
  };
}

function formatDuration(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }

  return `${minutes}m`;
}

function formatTemperature(value: number | undefined) {
  return typeof value === "number" ? `${value.toFixed(1)}°C` : "—";
}

type PrinterOverviewState = {
  reachable: boolean;
  printState: string;
  progress: number | null;
  etaSeconds: number | null;
  currentLayer: number | null;
  totalLayer: number | null;
  nozzleTemp: number | null | undefined;
  bedTemp: number | null | undefined;
};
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

      <button
        class="topbar-button mobile-only"
        type="button"
        @click="toggleFullscreen"
      >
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

      <button
        class="topbar-button"
        type="button"
        @click="isConnectionPanelOpen = true"
        aria-label="Add printer"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 5v14" />
          <path d="M5 12h14" />
        </svg>
      </button>
    </header>

    <section v-if="printerCards.length > 0" class="printer-list">
      <button
        v-for="printer in printerCards"
        :key="printer.id"
        class="printer-card"
        :class="[`tone-${printer.statusTone}`, { active: printer.active }]"
        type="button"
        @click="openPrinter(printer.id)"
      >
        <div class="media-shell" aria-hidden="true">
          <div class="media-badge">{{ printer.name.slice(0, 1).toUpperCase() }}</div>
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
                <span class="metric-icon">◫</span>
                <div>
                  <strong>{{ printer.nozzleTemp }}</strong>
                  <small>Nozzle</small>
                </div>
              </div>

              <div v-if="printer.bedTemp" class="metric-pill">
                <span class="metric-icon">▱</span>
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

        <div class="card-rail" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </div>
      </button>
    </section>

    <section v-else class="empty-state">
      <strong>No printers registered yet</strong>
      <p>Add your first Moonraker printer to start using the control pages on this device.</p>
    </section>

    <ConnectionPanel
      :open="isConnectionPanelOpen"
      :dismissible="true"
      @close="isConnectionPanelOpen = false"
      @saved="handleSaved"
    />
  </div>
</template>

<style scoped>
.printers-view {
  display: grid;
  gap: 1rem;
  align-content: start;
}

.topbar,
.topbar-left {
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
  padding: 0.85rem;
  border: 1px solid rgba(112, 130, 168, 0.14);
  border-radius: 1.5rem;
  background: linear-gradient(180deg, rgba(18, 23, 37, 0.98), rgba(12, 16, 27, 0.98));
  color: inherit;
  text-align: left;
}

.printer-card.active {
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.03);
}

.media-shell {
  display: grid;
  place-items: center;
  min-height: 7.2rem;
  border-radius: 1.15rem;
  background: linear-gradient(180deg, rgba(44, 51, 68, 0.92), rgba(31, 37, 50, 0.98));
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.04);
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
.tone-printing .progress-fill,
.tone-printing .card-rail {
  color: #47d35e;
}

.tone-paused .status-row,
.tone-paused .progress-value,
.tone-paused .progress-fill,
.tone-paused .card-rail {
  color: #f7a132;
}

.tone-idle .status-row,
.tone-idle .card-rail {
  color: #39a0ff;
}

.tone-offline .status-row,
.tone-offline .card-rail,
.tone-saved .status-row,
.tone-saved .card-rail,
.tone-warning .status-row,
.tone-warning .card-rail {
  color: #9aa3bc;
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
  background: color-mix(in srgb, currentColor 88%, rgba(255, 255, 255, 0.06));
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
