import {
  areaScaleCmPerPixel,
  lineScaleCmPerPixel,
  type Point,
  type Size,
} from './geometry.ts'

interface FurnitureIdentity {
  id: string
  label: string
}

export interface RectangleGeometry {
  shape: 'rectangle'
  widthCm: number
  depthCm: number
}

export interface CircleGeometry {
  shape: 'circle'
  diameterCm: number
}

export type BasicFurnitureGeometry = RectangleGeometry | CircleGeometry
export type RectangleFurniture = FurnitureIdentity & RectangleGeometry
export type CircleFurniture = FurnitureIdentity & CircleGeometry
export type BasicFurniture = RectangleFurniture | CircleFurniture

export interface CompositePart {
  id: string
  label: string
  geometry: BasicFurnitureGeometry
  positionCm: Point
}

export interface CompositeFurniture extends FurnitureIdentity {
  shape: 'composite'
  parts: CompositePart[]
}

export type Furniture = BasicFurniture | CompositeFurniture

export interface FloorplanImage extends Size {
  src: string
}

export interface AreaCalibration {
  areaCm2: number
}

export interface Measurement {
  id: string
  start: Point
  end: Point
}

export interface LineCalibration extends Measurement {
  lengthCm: number
}

export type ScaleSource = { kind: 'area' } | { kind: 'line'; id: string }

export interface FurniturePlacement {
  id: string
  furnitureId: string
  // Positions and line endpoints on a plan are stored in original image pixels.
  position: Point
  rotationDeg: number
}

export interface Floorplan {
  id: string
  label: string
  image: FloorplanImage
  outline: Point[]
  areaCalibration: AreaCalibration | null
  lineCalibrations: LineCalibration[]
  scaleSource: ScaleSource | null
  placements: FurniturePlacement[]
  measurements: Measurement[]
}

export interface Project {
  furniture: Furniture[]
  floorplans: Floorplan[]
  activeFloorplanId: string | null
}

export interface CalibrationCandidate {
  source: ScaleSource
  cmPerPixel: number
}

export function isSameScaleSource(first: ScaleSource, second: ScaleSource): boolean {
  if (first.kind === 'area') return second.kind === 'area'
  return second.kind === 'line' && first.id === second.id
}

export function getCalibrationCandidates(floorplan: Floorplan): CalibrationCandidate[] {
  const candidates: CalibrationCandidate[] = []

  if (floorplan.areaCalibration) {
    const cmPerPixel = areaScaleCmPerPixel(floorplan.outline, floorplan.areaCalibration.areaCm2)
    if (cmPerPixel !== null) candidates.push({ source: { kind: 'area' }, cmPerPixel })
  }

  for (const line of floorplan.lineCalibrations) {
    const cmPerPixel = lineScaleCmPerPixel(line.start, line.end, line.lengthCm)
    if (cmPerPixel !== null) candidates.push({ source: { kind: 'line', id: line.id }, cmPerPixel })
  }

  return candidates
}

export function getFloorplanScaleCmPerPixel(floorplan: Floorplan): number | null {
  const source = floorplan.scaleSource
  if (!source) return null

  if (source.kind === 'area') {
    if (!floorplan.areaCalibration) return null
    return areaScaleCmPerPixel(floorplan.outline, floorplan.areaCalibration.areaCm2)
  }

  const line = floorplan.lineCalibrations.find(({ id }) => id === source.id)
  return line ? lineScaleCmPerPixel(line.start, line.end, line.lengthCm) : null
}
