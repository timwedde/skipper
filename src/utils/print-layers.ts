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
  if (isFiniteNumber(macroTotalLayer) && macroTotalLayer > 0) {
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
  if (isFiniteNumber(macroCurrentLayer) && macroCurrentLayer > 0) {
    return macroCurrentLayer
  }

  const printState = status?.print_stats?.state
  const printDuration = status?.print_stats?.print_duration ?? 0
  const isPrintingOrPaused = printState === 'printing' || printState === 'paused'
  const isActivePrint = isPrintingOrPaused || printDuration > 0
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
  const filePosition = status?.virtual_sdcard?.file_position
  const progress = status?.virtual_sdcard?.progress ?? status?.display_status?.progress

  // A new print can briefly report the previous job's Z height before the file starts moving.
  // In that startup window, prefer layer 1 over a stale carried-over estimate.
  if (
    minimumLayer > 1 &&
    isPrintingOrPaused &&
    ((isFiniteNumber(filePosition) && filePosition <= 0) ||
      (isFiniteNumber(progress) && progress <= 0.01))
  ) {
    return 1
  }

  const totalLayer = resolveTotalLayer(status, metadata)

  if (isFiniteNumber(totalLayer) && totalLayer > 0) {
    return Math.min(minimumLayer, totalLayer)
  }

  return minimumLayer
}
