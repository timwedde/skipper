const MIN_CHART_RANGE = 5

export function getTemperatureChartBounds(values: number[], fallback: number) {
  const rawMin = values.length > 0 ? Math.min(...values) : fallback
  const rawMax = values.length > 0 ? Math.max(...values) : fallback
  const rawRange = rawMax - rawMin

  if (rawRange >= MIN_CHART_RANGE) {
    return {
      min: rawMin,
      max: rawMax,
    }
  }

  const padding = (MIN_CHART_RANGE - rawRange) / 2

  return {
    min: rawMin - padding,
    max: rawMax + padding,
  }
}
