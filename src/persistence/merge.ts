import type { Floorplan, Project } from '../domain/model.ts'
import type { ImportedArchive } from './archive.ts'

export type ImportMode = 'append' | 'replace'

function remapCollidingIds<T extends { id: string }>(
  existing: T[],
  incoming: T[],
  createId: () => string,
): { items: T[]; remappedIds: Map<string, string> } {
  const existingIds = new Set(existing.map(({ id }) => id))
  const reservedIds = new Set([...existingIds, ...incoming.map(({ id }) => id)])
  const remappedIds = new Map<string, string>()

  const items = incoming.map((item) => {
    if (!existingIds.has(item.id)) return item

    let id = createId()
    while (reservedIds.has(id)) id = createId()
    reservedIds.add(id)
    remappedIds.set(item.id, id)
    return { ...item, id }
  })

  return { items, remappedIds }
}

function remapFloorplanPlacements(floorplan: Floorplan, furnitureIds: Map<string, string>): Floorplan {
  if (furnitureIds.size === 0) return floorplan

  return {
    ...floorplan,
    placements: floorplan.placements.map((placement) => {
      const furnitureId = furnitureIds.get(placement.furnitureId)
      return furnitureId === undefined ? placement : { ...placement, furnitureId }
    }),
  }
}

export function mergeImport(
  project: Project,
  imported: ImportedArchive,
  mode: ImportMode,
  createId: () => string = () => crypto.randomUUID(),
): Project {
  if (mode === 'replace') {
    if (imported.kind === 'project') return imported.project

    const furnitureIds = new Set(imported.furniture.map(({ id }) => id))
    return {
      ...project,
      furniture: imported.furniture,
      floorplans: project.floorplans.map((floorplan) => ({
        ...floorplan,
        placements: floorplan.placements.filter(({ furnitureId }) => furnitureIds.has(furnitureId)),
      })),
    }
  }

  const incomingFurniture = imported.kind === 'project' ? imported.project.furniture : imported.furniture
  const furniture = remapCollidingIds(project.furniture, incomingFurniture, createId)
  const mergedFurniture = [...project.furniture, ...furniture.items]
  if (imported.kind === 'furniture') return { ...project, furniture: mergedFurniture }

  const floorplans = remapCollidingIds(project.floorplans, imported.project.floorplans, createId)
  const importedActiveId = imported.project.activeFloorplanId
  const importedActive = importedActiveId === null
    ? null
    : floorplans.remappedIds.get(importedActiveId) ?? importedActiveId

  return {
    furniture: mergedFurniture,
    floorplans: [
      ...project.floorplans,
      ...floorplans.items.map((floorplan) => remapFloorplanPlacements(floorplan, furniture.remappedIds)),
    ],
    activeFloorplanId: project.activeFloorplanId ?? importedActive,
  }
}
