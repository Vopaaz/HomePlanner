export interface Point {
  x: number
  y: number
}

export interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export interface Size {
  width: number
  height: number
}

export interface ImageFit {
  origin: Point
  scale: number
}

export type DimensionUnit = 'cm' | 'in'
export type LengthUnit = DimensionUnit | 'ft' | 'm'
export type AreaUnit = 'sqft' | 'm2'

const centimetersPerLengthUnit: Record<LengthUnit, number> = {
  cm: 1,
  in: 2.54,
  ft: 30.48,
  m: 100,
}

const squareCentimetersPerAreaUnit: Record<AreaUnit, number> = {
  sqft: centimetersPerLengthUnit.ft ** 2,
  m2: 10_000,
}

export function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

export function lengthToCm(value: number, unit: LengthUnit): number {
  return value * centimetersPerLengthUnit[unit]
}

export function lengthFromCm(valueCm: number, unit: LengthUnit): number {
  return valueCm / centimetersPerLengthUnit[unit]
}

export function areaToCm2(value: number, unit: AreaUnit): number {
  return value * squareCentimetersPerAreaUnit[unit]
}

export function areaFromCm2(valueCm2: number, unit: AreaUnit): number {
  return valueCm2 / squareCentimetersPerAreaUnit[unit]
}

export function feetAndInchesToCm(feet: number, inches: number): number {
  return lengthToCm(feet * 12 + inches, 'in')
}

export function distance(start: Point, end: Point): number {
  return Math.hypot(end.x - start.x, end.y - start.y)
}

function cross(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}

export function polygonArea(points: readonly Point[]): number {
  if (points.length < 3) return 0

  const origin = points[0]
  let sum = 0
  let roundingError = 0

  // A local origin keeps the cross products small. Compensated summation
  // preserves small contributions next to much larger ones.
  for (let index = 1; index < points.length - 1; index += 1) {
    const term = cross(origin, points[index], points[index + 1]) - roundingError
    const nextSum = sum + term
    roundingError = (nextSum - sum) - term
    sum = nextSum
  }

  return Math.abs(sum) / 2
}

function onSegment(start: Point, end: Point, point: Point): boolean {
  return (
    point.x >= Math.min(start.x, end.x) &&
    point.x <= Math.max(start.x, end.x) &&
    point.y >= Math.min(start.y, end.y) &&
    point.y <= Math.max(start.y, end.y)
  )
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const abc = cross(a, b, c)
  const abd = cross(a, b, d)
  const cda = cross(c, d, a)
  const cdb = cross(c, d, b)

  if (abc === 0 && onSegment(a, b, c)) return true
  if (abd === 0 && onSegment(a, b, d)) return true
  if (cda === 0 && onSegment(c, d, a)) return true
  if (cdb === 0 && onSegment(c, d, b)) return true

  return abc !== 0 && abd !== 0 && cda !== 0 && cdb !== 0 &&
    (abc > 0) !== (abd > 0) && (cda > 0) !== (cdb > 0)
}

export function isSimplePolygon(points: readonly Point[]): boolean {
  if (points.length < 3 || points.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) {
    return false
  }

  for (let index = 0; index < points.length; index += 1) {
    const start = points[index]
    const nextIndex = (index + 1) % points.length
    const end = points[nextIndex]

    if (start.x === end.x && start.y === end.y) return false

    const following = points[(index + 2) % points.length]
    if (cross(start, end, following) === 0 &&
      (onSegment(start, end, following) || onSegment(end, following, start))) {
      return false
    }

    for (let other = index + 2; other < points.length; other += 1) {
      const otherNext = (other + 1) % points.length
      if (otherNext === index) continue
      if (segmentsIntersect(start, end, points[other], points[otherNext])) return false
    }
  }

  return isPositiveFinite(polygonArea(points))
}

export function areaScaleCmPerPixel(points: readonly Point[], areaCm2: number): number | null {
  if (!isPositiveFinite(areaCm2) || !isSimplePolygon(points)) return null

  const areaPixels = polygonArea(points)
  const ratio = areaCm2 / areaPixels
  const scale = isPositiveFinite(ratio) ? Math.sqrt(ratio) : Math.sqrt(areaCm2) / Math.sqrt(areaPixels)
  return isPositiveFinite(scale) ? scale : null
}

export function lineScaleCmPerPixel(start: Point, end: Point, lengthCm: number): number | null {
  if (!isPositiveFinite(lengthCm)) return null

  const scale = lengthCm / distance(start, end)
  return isPositiveFinite(scale) ? scale : null
}

export function measurementLengthCm(start: Point, end: Point, cmPerPixel: number): number {
  return distance(start, end) * cmPerPixel
}

export function relativeDeviationPercent(scale: number, baselineScale: number): number {
  return (scale - baselineScale) / baselineScale * 100
}

export function fitImage(image: Size, viewport: Size): ImageFit | null {
  if (![image.width, image.height, viewport.width, viewport.height].every(isPositiveFinite)) {
    return null
  }

  const scale = Math.min(viewport.width / image.width, viewport.height / image.height)
  if (!isPositiveFinite(scale)) return null

  return {
    origin: {
      x: (viewport.width - image.width * scale) / 2,
      y: (viewport.height - image.height * scale) / 2,
    },
    scale,
  }
}
