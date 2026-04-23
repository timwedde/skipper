import { onBeforeUnmount, onMounted, ref } from "vue";

export function useFullscreen() {
  const isFullscreen = ref(false);

  function syncState() {
    isFullscreen.value = document.fullscreenElement !== null;
  }

  async function toggle() {
    if (!document.fullscreenEnabled) {
      return;
    }

    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen();
    }
  }

  onMounted(() => {
    syncState();
    document.addEventListener("fullscreenchange", syncState);
  });

  onBeforeUnmount(() => {
    document.removeEventListener("fullscreenchange", syncState);
  });

  return { isFullscreen, toggle };
}
