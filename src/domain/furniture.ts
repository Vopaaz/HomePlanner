import type { Bounds, Size } from './geometry.ts'
import type {
  BasicFurnitureGeometry,
  CompositePart,
  Furniture,
  Project,
} from './model.ts'

export function removeFurniture(project: Project, id: string): Project {
  const furniture = project.furniture.filter((item) => item.id !== id)
  if (furniture.length === project.furniture.length) return project

  const floorplans = project.floorplans.map((plan) => {
    const placements = plan.placements.filter(({ furnitureId }) => furnitureId !== id)
    return placements.length === plan.placements.length ? plan : { ...plan, placements }
  })

  return { ...project, furniture, floorplans }
}

export function snapshotGeometry(item: BasicFurnitureGeometry): BasicFurnitureGeometry {
  if (item.shape === 'circle') return { shape: item.shape, diameterCm: item.diameterCm }
  return { shape: item.shape, widthCm: item.widthCm, depthCm: item.depthCm }
}

export function getBasicFurnitureSize(geometry: BasicFurnitureGeometry): Size {
  if (geometry.shape === 'circle') return { width: geometry.diameterCm, height: geometry.diameterCm }
  return { width: geometry.widthCm, height: geometry.depthCm }
}

export function getCompositeBounds(parts: readonly CompositePart[]): Bounds | null {
  if (parts.length === 0) return null

  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const { geometry, positionCm } of parts) {
    const { width, height } = getBasicFurnitureSize(geometry)
    bounds.minX = Math.min(bounds.minX, positionCm.x - width / 2)
    bounds.minY = Math.min(bounds.minY, positionCm.y - height / 2)
    bounds.maxX = Math.max(bounds.maxX, positionCm.x + width / 2)
    bounds.maxY = Math.max(bounds.maxY, positionCm.y + height / 2)
  }
  return bounds
}

export function getFurnitureDrawingParts(item: Furniture): CompositePart[] {
  if (item.shape !== 'composite') {
    return [{
      id: item.id,
      label: item.label,
      geometry: snapshotGeometry(item),
      positionCm: { x: 0, y: 0 },
    }]
  }

  const bounds = getCompositeBounds(item.parts)
  if (!bounds) return []

  const center = { x: bounds.minX / 2 + bounds.maxX / 2, y: bounds.minY / 2 + bounds.maxY / 2 }

  return item.parts.map((part) => ({
    ...part,
    positionCm: { x: part.positionCm.x - center.x, y: part.positionCm.y - center.y },
  }))
}
