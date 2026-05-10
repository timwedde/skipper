import type { TemperatureSample } from '../types/moonraker'

import { getTemperatureChartBounds } from './temperature-chart'

const WINDOW_SECONDS = 300
const SMOOTHING_RADIUS = 5
const AREA_BASELINE_Y = 96
const LINE_TOP_PADDING = 12
const LINE_HEIGHT = 72

const smoothingCache = new WeakMap<TemperatureSample[], TemperatureSample[]>()

export function buildTemperatureGraph(
  series: TemperatureSample[] | undefined,
  currentRenderTime: number | null,
  fallbackValue: number,
) {
  const smoothedSeries = smoothTemperatureSeries(series ?? [])
  const visibleSeries = buildVisibleTemperatureSeries(smoothedSeries, currentRenderTime)
  const values = visibleSeries.map((sample) => sample.value)
  const bounds = getTemperatureChartBounds(values, fallbackValue)
  const points = buildTemperatureGraphPoints(visibleSeries, currentRenderTime, bounds)

  return {
    min: bounds.min,
    max: bounds.max,
    pathData: buildLinePath(points),
    areaPathData: buildAreaPath(points),
  }
}

export function smoothTemperatureSeries(series: TemperatureSample[]) {
  if (series.length < 3) {
    return series
  }

  const cachedSeries = smoothingCache.get(series)
  if (cachedSeries) {
    return cachedSeries
  }

  const smoothed = series.map((sample, index) => {
    let total = 0
    let count = 0

    for (let offset = -SMOOTHING_RADIUS; offset <= SMOOTHING_RADIUS; offset += 1) {
      const neighbor = series[index + offset]

      if (!neighbor) {
        continue
      }

      total += neighbor.value
      count += 1
    }

    return {
      ...sample,
      value: total / count,
    }
  })

  smoothingCache.set(series, smoothed)
  return smoothed
}

function buildVisibleTemperatureSeries(
  series: TemperatureSample[],
  currentRenderTime: number | null,
) {
  if (series.length === 0) {
    return [] as TemperatureSample[]
  }

  if (currentRenderTime === null) {
    return series
  }

  const cutoff = currentRenderTime - WINDOW_SECONDS
  const visibleSeries = series.filter((sample) => sample.time >= cutoff)
  const lastSample = visibleSeries.at(-1) ?? series.at(-1)

  if (!lastSample) {
    return visibleSeries
  }

  if (lastSample.time < currentRenderTime) {
    return [...visibleSeries, { time: currentRenderTime, value: lastSample.value }]
  }

  return visibleSeries
}

function buildTemperatureGraphPoints(
  series: TemperatureSample[],
  currentRenderTime: number | null,
  bounds: { min: number; max: number },
) {
  if (series.length < 2 || currentRenderTime === null) {
    return [] as Array<{ x: number; y: number }>
  }

  const range = bounds.max - bounds.min
  const windowStart = currentRenderTime - WINDOW_SECONDS

  return series.map((sample) => ({
    x: ((sample.time - windowStart) / WINDOW_SECONDS) * 100,
    y: 100 - ((sample.value - bounds.min) / range) * LINE_HEIGHT - LINE_TOP_PADDING,
  }))
}

function buildLinePath(points: Array<{ x: number; y: number }>) {
  if (points.length === 0) {
    return ''
  }

  const [firstPoint, ...rest] = points
  if (!firstPoint) {
    return ''
  }

  return `M ${firstPoint.x},${firstPoint.y} ${rest.map((point) => `L ${point.x},${point.y}`).join(' ')}`
}

function buildAreaPath(points: Array<{ x: number; y: number }>) {
  if (points.length === 0) {
    return ''
  }

  const [firstPoint, ...rest] = points
  const lastPoint = points.at(-1)

  if (!firstPoint || !lastPoint) {
    return ''
  }

  return [
    `M ${firstPoint.x},${AREA_BASELINE_Y}`,
    `L ${firstPoint.x},${firstPoint.y}`,
    ...rest.map((point) => `L ${point.x},${point.y}`),
    `L ${lastPoint.x},${AREA_BASELINE_Y}`,
    'Z',
  ].join(' ')
}
