import { lengthFromCm, lengthToCm, type DimensionUnit } from '../../domain/geometry'

const numericPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const inputFormatter = new Intl.NumberFormat('en-US', {
  maximumSignificantDigits: 12,
  useGrouping: false,
})

export function displayLength(cm: number | null, unit: DimensionUnit): string {
  if (cm === null) return ''
  return inputFormatter.format(lengthFromCm(Object.is(cm, -0) ? 0 : cm, unit))
}

export function parseLength(text: string, unit: DimensionUnit): number | null {
  const value = text.trim()
  if (!numericPattern.test(value)) return null

  const centimeters = lengthToCm(Number(value), unit)
  return Number.isFinite(centimeters) ? centimeters : null
}
