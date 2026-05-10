<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

const HERO_COLLAPSED_STORAGE_KEY = 'skipper:print-hero-collapsed'

const props = defineProps<{
  fileName: string
  stateLabel: string
  progress: number
  showProgress: boolean
  showPrintMetrics: boolean
  etaLabel: string
  estimatedCompletionLabel: string
  currentLayer: number | null
  totalLayer: number | null
  statusMessage: string
  thumbnailUrl?: string
  showThumbnail?: boolean
}>()

const isCollapsed = ref(false)

const progressPercent = computed(() => Math.round(props.progress * 100))
const showMetrics = computed(() => props.showPrintMetrics)

onMounted(() => {
  const rawValue = window.localStorage.getItem(HERO_COLLAPSED_STORAGE_KEY)
  isCollapsed.value = rawValue === 'true'
})

function toggleCollapsed() {
  isCollapsed.value = !isCollapsed.value
  window.localStorage.setItem(HERO_COLLAPSED_STORAGE_KEY, String(isCollapsed.value))
}
</script>

<template>
  <section
    class="hero-card"
    :class="{
      'hero-card--collapsed': isCollapsed,
      'hero-card--no-thumbnail': !showThumbnail || isCollapsed,
    }"
    role="button"
    tabindex="0"
    :aria-expanded="(!isCollapsed).toString()"
    :aria-label="
      isCollapsed ? 'Expand current print job details' : 'Collapse current print job details'
    "
    @click="toggleCollapsed"
    @keydown.enter.prevent="toggleCollapsed"
    @keydown.space.prevent="toggleCollapsed"
  >
    <div
      v-if="showThumbnail && !isCollapsed"
      class="thumbnail"
      :class="{ placeholder: !thumbnailUrl }"
    >
      <img v-if="thumbnailUrl" :src="thumbnailUrl" :alt="`${fileName} thumbnail`" />
      <template v-else>
        <div class="boat">SKIPPER</div>
        <span>Print status</span>
      </template>
    </div>

    <div class="hero-content">
      <div class="hero-heading">
        <div class="hero-copy">
          <h2>{{ fileName }}</h2>
          <p class="state">{{ stateLabel }}</p>
        </div>
      </div>
      <p v-if="statusMessage && !isCollapsed" class="message">{{ statusMessage }}</p>

      <div v-if="showProgress" class="progress-row">
        <div class="track">
          <div class="fill" :style="{ width: `${progressPercent}%` }"></div>
        </div>
        <strong>{{ progressPercent }}%</strong>
      </div>

      <div v-if="showMetrics" class="metrics">
        <div>
          <span class="metric-label">ETA</span>
          <strong>{{ etaLabel }}</strong>
          <span
            v-if="!isCollapsed && estimatedCompletionLabel !== 'Estimating'"
            class="metric-subvalue"
          >
            {{ `Done by ${estimatedCompletionLabel}` }}
          </span>
        </div>

        <div v-if="currentLayer !== null">
          <span class="metric-label">Layers</span>
          <strong v-if="currentLayer !== null">
            {{ currentLayer }}<template v-if="totalLayer !== null"> / {{ totalLayer }}</template>
          </strong>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.hero-card {
  display: grid;
  gap: 1rem;
  padding: 1.2rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.7rem;
  background: linear-gradient(180deg, rgba(18, 23, 37, 0.96), rgba(12, 15, 24, 0.96));
  cursor: pointer;
  transition:
    border-color 160ms ease,
    box-shadow 160ms ease,
    transform 160ms ease;
}

.hero-card:hover {
  border-color: rgba(112, 130, 168, 0.28);
}

.hero-card:focus-visible {
  outline: none;
  border-color: rgba(87, 242, 143, 0.55);
  box-shadow: 0 0 0 3px rgba(87, 242, 143, 0.18);
}

.hero-card--collapsed {
  gap: 0.85rem;
  padding: 1rem 1.1rem;
}

.thumbnail {
  display: grid;
  gap: 0.45rem;
  align-content: center;
  place-items: center;
  min-height: 10.5rem;
  padding: 1rem;
  border-radius: 1.3rem;
  background:
    radial-gradient(circle at top, rgba(81, 98, 147, 0.28), transparent 56%),
    linear-gradient(135deg, #1b2337, #0e1320);
  color: #9ca7c7;
  overflow: hidden;
}

.thumbnail img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.thumbnail.placeholder {
  place-items: start;
}

.boat {
  font-size: 2rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #edf2ff;
}

.hero-heading {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: 0.8rem;
}

.hero-copy {
  min-width: 0;
}

.hero-content h2 {
  margin: 0;
  font-size: 1.9rem;
  line-height: 1.05;
  word-break: break-word;
  overflow-wrap: anywhere;
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.state {
  margin: 0.4rem 0 0;
  color: #4df277;
  font-size: 1.35rem;
  font-weight: 700;
  text-transform: capitalize;
}

.message {
  margin: 0.25rem 0 0;
  color: #9ca7c7;
}

.progress-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0.9rem;
  align-items: center;
  margin-top: 1.15rem;
}

.track {
  height: 0.9rem;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.fill {
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #34df67, #57f28f);
}

.progress-row strong {
  color: #57f28f;
  font-size: 1.2rem;
}

.metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
  margin-top: 1.15rem;
}

.metrics div {
  display: grid;
  gap: 0.15rem;
}

.metric-label {
  color: #8993ae;
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.metrics strong {
  font-size: 1.2rem;
}

.metric-subvalue {
  color: #9ca7c7;
  font-size: 0.9rem;
}

.hero-card--collapsed .state {
  margin-top: 0.3rem;
  font-size: 1.1rem;
}

.hero-card--collapsed .progress-row,
.hero-card--collapsed .metrics {
  margin-top: 0;
}

@media (min-width: 720px) {
  .hero-content h2 {
    display: block;
    overflow: visible;
    -webkit-line-clamp: unset;
  }

  .hero-card {
    grid-template-columns: 15rem minmax(0, 1fr);
    align-items: stretch;
  }

  .hero-card--no-thumbnail {
    grid-template-columns: minmax(0, 1fr);
  }

  .hero-card--collapsed {
    align-items: start;
  }

  .thumbnail {
    min-height: 14rem;
  }
}
</style>
