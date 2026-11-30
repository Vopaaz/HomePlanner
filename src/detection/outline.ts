import { isSimplePolygon, polygonArea, type Point } from '../domain/geometry.ts'
import { simplifyContour, traceContour } from './contour.ts'
import { closeGaps, removeThinProtrusions, wallMask, type Raster } from './mask.ts'
import { findSilhouette, largestIsland } from './silhouette.ts'

const MAX_RASTER_EDGE = 800

/** Returns editable vertices in the supplied raster's coordinate space. */
export function detectRasterOutline(raster: Raster): Point[] | null {
  const shortEdge = Math.min(raster.width, raster.height)
  if (shortEdge < 24 || raster.data.length !== raster.width * raster.height * 4) return null

  const maxGap = Math.max(1, Math.min(12, Math.round(shortEdge * 0.018)))
  const padding = maxGap + 3
  const walls = wallMask(raster, padding)
  if (!walls) return null

  const radii = new Set([0, 1, Math.ceil(maxGap / 2), maxGap])
  const cleanRadius = Math.max(1, Math.min(3, Math.round(shortEdge * 0.004)))
  const tolerance = Math.max(1.25, shortEdge * 0.003)
  let best: { outline: Point[]; enclosedCells: number } | null = null

  for (const radius of radii) {
    const silhouette = findSilhouette(closeGaps(walls, radius), padding)
    // Prefer the smallest gap closure that exposes the whole footprint.
    if (!silhouette || (best && silhouette.enclosedCells < best.enclosedCells * 1.12)) continue

    const cleaned = removeThinProtrusions(silhouette.mask, cleanRadius)
    const seed = largestIsland(cleaned)
    if (seed === null) continue

    const contour = traceContour(cleaned, seed).map(({ x, y }) => ({ x: x - padding, y: y - padding }))
    if (contour.length < 3) continue

    const area = polygonArea(contour)
    for (const simplification of [tolerance, 0.75, 0]) {
      const outline = simplifyContour(contour, simplification)
      if (outline.length > 96 || !isSimplePolygon(outline)) continue
      if (Math.abs(polygonArea(outline) - area) > area * 0.025) continue

      best = { outline, enclosedCells: silhouette.enclosedCells }
      break
    }
  }

  return best?.outline ?? null
}

/** Samples an uploaded image and returns vertices in its original pixel space. */
export function detectFloorplanOutline(source: HTMLImageElement): Point[] | null {
  const width = source.naturalWidth
  const height = source.naturalHeight
  if (!width || !height) return null

  const downsample = Math.min(1, MAX_RASTER_EDGE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * downsample))
  canvas.height = Math.max(1, Math.round(height * downsample))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null

  let raster: ImageData
  try {
    context.drawImage(source, 0, 0, canvas.width, canvas.height)
    raster = context.getImageData(0, 0, canvas.width, canvas.height)
  } catch {
    return null
  }

  const outline = detectRasterOutline(raster)
  return outline?.map(({ x, y }) => ({ x: x * width / canvas.width, y: y * height / canvas.height })) ?? null
}
