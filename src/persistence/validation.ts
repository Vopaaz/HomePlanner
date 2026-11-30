import { isPositiveFinite, lineScaleCmPerPixel, type Point } from '../domain/geometry.ts'
import {
  getFloorplanScaleCmPerPixel,
  type BasicFurnitureGeometry,
  type CompositePart,
  type Floorplan,
  type FloorplanImage,
  type Furniture,
  type FurniturePlacement,
  type LineCalibration,
  type Measurement,
  type Project,
  type ScaleSource,
} from '../domain/model.ts'
import { isImageDataUrl } from './images.ts'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonemptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isPoint(value: unknown): value is Point {
  return isRecord(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y)
}

function isPointInImage(value: unknown, image: FloorplanImage): value is Point {
  return isPoint(value) && value.x >= 0 && value.x <= image.width &&
    value.y >= 0 && value.y <= image.height
}

function isUniqueList<T extends { id: string }>(
  value: unknown,
  isItem: (item: unknown) => item is T,
): value is T[] {
  if (!Array.isArray(value)) return false

  const ids = new Set<string>()
  for (const item of value) {
    if (!isItem(item) || ids.has(item.id)) return false
    ids.add(item.id)
  }
  return true
}

function isCompositePart(value: unknown): value is CompositePart {
  return isRecord(value) && isNonemptyString(value.id) && isNonemptyString(value.label) &&
    isBasicFurnitureGeometry(value.geometry) && isPoint(value.positionCm)
}

function isBasicFurnitureGeometry(value: unknown): value is BasicFurnitureGeometry {
  if (!isRecord(value)) return false

  switch (value.shape) {
    case 'rectangle':
      return isPositiveFinite(value.widthCm) && isPositiveFinite(value.depthCm)
    case 'circle':
      return isPositiveFinite(value.diameterCm)
    default:
      return false
  }
}

function isFurniture(value: unknown): value is Furniture {
  if (!isRecord(value) || !isNonemptyString(value.id) || !isNonemptyString(value.label)) return false

  if (value.shape === 'composite') {
    return isUniqueList(value.parts, isCompositePart) && value.parts.length >= 2
  }
  return isBasicFurnitureGeometry(value)
}

export function isFurnitureList(value: unknown): value is Furniture[] {
  return isUniqueList(value, isFurniture)
}

function isImage(value: unknown): value is FloorplanImage {
  return isRecord(value) && isImageDataUrl(value.src) &&
    isPositiveFinite(value.width) && Number.isSafeInteger(value.width) &&
    isPositiveFinite(value.height) && Number.isSafeInteger(value.height)
}

function isLineCalibration(value: unknown, image: FloorplanImage): value is LineCalibration {
  return isRecord(value) && isNonemptyString(value.id) &&
    isPointInImage(value.start, image) && isPointInImage(value.end, image) &&
    isPositiveFinite(value.lengthCm) && lineScaleCmPerPixel(value.start, value.end, value.lengthCm) !== null
}

function isMeasurement(value: unknown, image: FloorplanImage): value is Measurement {
  return isRecord(value) && isNonemptyString(value.id) &&
    isPointInImage(value.start, image) && isPointInImage(value.end, image)
}

function isScaleSource(value: unknown): value is ScaleSource {
  return isRecord(value) && (value.kind === 'area' || (value.kind === 'line' && isNonemptyString(value.id)))
}

function isPlacement(value: unknown): value is FurniturePlacement {
  return isRecord(value) && isNonemptyString(value.id) && isNonemptyString(value.furnitureId) &&
    isPoint(value.position) && isFiniteNumber(value.rotationDeg)
}

function isFloorplan(value: unknown): value is Floorplan {
  if (!isRecord(value) || !isNonemptyString(value.id) || !isNonemptyString(value.label)) return false

  const { image, outline, areaCalibration, scaleSource, lineCalibrations, placements, measurements } = value
  return isImage(image) && Array.isArray(outline) &&
    Array.from(outline).every((point) => isPointInImage(point, image)) &&
    (areaCalibration === null || (isRecord(areaCalibration) && isPositiveFinite(areaCalibration.areaCm2))) &&
    (scaleSource === null || isScaleSource(scaleSource)) &&
    isUniqueList(lineCalibrations, (line): line is LineCalibration => isLineCalibration(line, image)) &&
    isUniqueList(placements, isPlacement) &&
    isUniqueList(measurements, (measurement): measurement is Measurement => isMeasurement(measurement, image))
}

export function isProject(value: unknown): value is Project {
  if (!isRecord(value) || !isFurnitureList(value.furniture) ||
    !isUniqueList(value.floorplans, isFloorplan)) return false

  const { furniture, floorplans, activeFloorplanId } = value
  if (activeFloorplanId !== null && !floorplans.some(({ id }) => id === activeFloorplanId)) return false

  const furnitureIds = new Set(furniture.map(({ id }) => id))
  return floorplans.every((floorplan) => {
    const placementFurnitureIds = new Set(floorplan.placements.map(({ furnitureId }) => furnitureId))
    return placementFurnitureIds.size === floorplan.placements.length &&
      (floorplan.scaleSource === null || getFloorplanScaleCmPerPixel(floorplan) !== null) &&
      [...placementFurnitureIds].every((id) => furnitureIds.has(id))
  })
}
