import type { PrintMetadata, PrinterObjectMap } from '@/types/moonraker'

type LayerDerivationMetadata = {
  objectHeight: number
  firstLayerHeight: number
  layerHeight: number
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function getLayerDerivationMetadata(
  metadata: PrintMetadata | null | undefined,
): LayerDerivationMetadata | null {
  if (
    !isFiniteNumber(metadata?.object_height) ||
    !isFiniteNumber(metadata.first_layer_height) ||
    !isFiniteNumber(metadata.layer_height) ||
    metadata.layer_height <= 0
  ) {
    return null
  }

  return {
    objectHeight: metadata.object_height,
    firstLayerHeight: metadata.first_layer_height,
    layerHeight: metadata.layer_height,
  }
}

function shouldTreatCurrentLayerAsStartupValue(
  currentLayer: number,
  status: PrinterObjectMap | null | undefined,
) {
  if (currentLayer <= 1) {
    return false
  }

  const printState = status?.print_stats?.state
  const isPaused = printState === 'paused'
  if (isPaused) {
    return false
  }

  const isActive = status?.virtual_sdcard?.is_active === true
  if (!isActive) {
    return false
  }

  const filePosition = status?.virtual_sdcard?.file_position
  const progress = status?.virtual_sdcard?.progress ?? status?.display_status?.progress

  return (
    (isFiniteNumber(filePosition) && filePosition <= 0) ||
    (isFiniteNumber(progress) && progress <= 0.01)
  )
}

function hasActiveLayerState(status: PrinterObjectMap | null | undefined) {
  const printState = status?.print_stats?.state
  return status?.virtual_sdcard?.is_active === true || printState === 'paused'
}

function deriveTotalLayer(metadata: PrintMetadata | null | undefined) {
  const layerMetadata = getLayerDerivationMetadata(metadata)
  if (!layerMetadata) {
    return null
  }

  const totalLayer = Math.ceil(
    (layerMetadata.objectHeight - layerMetadata.firstLayerHeight) / layerMetadata.layerHeight + 1,
  )

  return totalLayer > 0 ? totalLayer : null
}

export function resolveTotalLayer(
  status: PrinterObjectMap | null | undefined,
  metadata: PrintMetadata | null | undefined,
) {
  const macroTotalLayer = status?.print_stats?.info?.total_layer
  if (hasActiveLayerState(status) && isFiniteNumber(macroTotalLayer) && macroTotalLayer > 0) {
    return macroTotalLayer
  }

  if (isFiniteNumber(metadata?.layer_count) && metadata.layer_count > 0) {
    return metadata.layer_count
  }

  return deriveTotalLayer(metadata)
}

export function resolveCurrentLayer(
  status: PrinterObjectMap | null | undefined,
  metadata: PrintMetadata | null | undefined,
) {
  const macroCurrentLayer = status?.print_stats?.info?.current_layer
  if (hasActiveLayerState(status) && isFiniteNumber(macroCurrentLayer) && macroCurrentLayer > 0) {
    if (shouldTreatCurrentLayerAsStartupValue(macroCurrentLayer, status)) {
      return 1
    }

    return macroCurrentLayer
  }

  const printState = status?.print_stats?.state
  const isPaused = printState === 'paused'
  const isActivePrint = status?.virtual_sdcard?.is_active === true || isPaused
  const layerMetadata = getLayerDerivationMetadata(metadata)
  if (!isActivePrint || !layerMetadata) {
    return null
  }

  const z = status?.gcode_move?.gcode_position?.[2]
  if (!isFiniteNumber(z)) {
    return null
  }

  const currentLayer = Math.ceil(
    (z - layerMetadata.firstLayerHeight) / layerMetadata.layerHeight + 1,
  )
  const minimumLayer = Math.max(currentLayer, 1)
  if (shouldTreatCurrentLayerAsStartupValue(minimumLayer, status)) {
    return 1
  }

  const totalLayer = resolveTotalLayer(status, metadata)

  if (isFiniteNumber(totalLayer) && totalLayer > 0) {
    return Math.min(minimumLayer, totalLayer)
  }

  return minimumLayer
}
