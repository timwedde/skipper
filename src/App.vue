<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { RouterView } from 'vue-router'

function updateViewportHeight() {
  const viewportHeight = window.visualViewport?.height ?? window.innerHeight
  document.documentElement.style.setProperty('--app-height', `${viewportHeight}px`)
}

onMounted(() => {
  updateViewportHeight()

  window.addEventListener('resize', updateViewportHeight)
  window.addEventListener('orientationchange', updateViewportHeight)
  window.visualViewport?.addEventListener('resize', updateViewportHeight)
  window.visualViewport?.addEventListener('scroll', updateViewportHeight)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateViewportHeight)
  window.removeEventListener('orientationchange', updateViewportHeight)
  window.visualViewport?.removeEventListener('resize', updateViewportHeight)
  window.visualViewport?.removeEventListener('scroll', updateViewportHeight)
})
</script>

<template>
  <RouterView />
</template>

<style>
:root {
  --app-height: 100dvh;
  --bottom-nav-height: calc(4.5rem + env(safe-area-inset-bottom, 0px));
  color-scheme: dark;
  font-family:
    Inter,
    ui-sans-serif,
    system-ui,
    -apple-system,
    BlinkMacSystemFont,
    'Segoe UI',
    sans-serif;
  background: radial-gradient(circle at top, #172033 0%, #090d18 42%, #05070d 100%);
  color: #f5f7ff;
}

* {
  box-sizing: border-box;
  -webkit-tap-highlight-color: transparent;
}

html,
body,
#app {
  min-height: 100%;
}

body {
  margin: 0;
  min-width: 320px;
  min-height: var(--app-height);
  background: #05070d;
}

a {
  color: inherit;
  text-decoration: none;
}

button,
input,
select {
  font: inherit;
}

button {
  transition:
    transform 140ms ease,
    background-color 140ms ease,
    color 140ms ease,
    border-color 140ms ease,
    box-shadow 140ms ease,
    opacity 140ms ease,
    filter 140ms ease;
}

button:not(:disabled) {
  cursor: pointer;
}

button:hover:not(:disabled),
button:focus-visible:not(:disabled) {
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08);
}

button:focus-visible:not(:disabled) {
  outline: none;
  box-shadow:
    0 0 0 2px rgba(9, 13, 24, 0.92),
    0 0 0 4px rgba(70, 167, 255, 0.5);
}

button:active:not(:disabled) {
  transform: scale(0.97);
}

button:disabled {
  cursor: not-allowed;
}
</style>
