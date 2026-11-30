import type { Point } from '../domain/geometry.ts'
import type { BinaryMask } from './mask.ts'

const directions: readonly Point[] = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
]

function isBoundaryEdge(mask: BinaryMask, point: Point, direction: number): boolean {
  const { cells, width } = mask
  const cell = point.y * width + point.x
  switch (direction) {
    case 0: return cells[cell] === 1 && !cells[cell - width]
    case 1: return cells[cell - 1] === 1 && !cells[cell]
    case 2: return cells[cell - width - 1] === 1 && !cells[cell - 1]
    default: return cells[cell - width] === 1 && !cells[cell - width - 1]
  }
}

export function traceContour(mask: BinaryMask, seed: number): Point[] {
  const start = { x: seed % mask.width, y: Math.floor(seed / mask.width) }
  const contour: Point[] = [start]
  let point = start
  let direction = 0

  // Follow grid edges with filled pixels on the right. The first pixel was
  // discovered by scanning from top left, so its top edge borders the page.
  for (let step = 0; step < mask.cells.length * 4; step++) {
    const delta = directions[direction]
    point = { x: point.x + delta.x, y: point.y + delta.y }
    const right = (direction + 1) % 4
    const left = (direction + 3) % 4
    let nextDirection = direction
    if (isBoundaryEdge(mask, point, right)) nextDirection = right
    else if (!isBoundaryEdge(mask, point, direction)) {
      if (!isBoundaryEdge(mask, point, left)) return []
      nextDirection = left
    }

    if (point.x === start.x && point.y === start.y && nextDirection === 0) return contour
    if (nextDirection !== direction) contour.push(point)
    direction = nextDirection
  }

  return []
}

function distanceSquared(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const lengthSquared = dx * dx + dy * dy
  const fraction = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1,
    ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared,
  ))
  return (point.x - (start.x + fraction * dx)) ** 2 + (point.y - (start.y + fraction * dy)) ** 2
}

export function simplifyContour(contour: Point[], tolerance: number): Point[] {
  if (contour.length <= 3) return contour

  // Split the ring into two open chains before applying Ramer–Douglas–Peucker
  // so the shared start and end vertex does not define a zero-length segment.
  let opposite = 1
  for (let i = 2; i < contour.length; i++) {
    if (distanceSquared(contour[i], contour[0], contour[0]) >
        distanceSquared(contour[opposite], contour[0], contour[0])) opposite = i
  }

  const closed = [...contour, contour[0]]
  const retained = new Uint8Array(contour.length)
  retained[0] = 1
  retained[opposite] = 1
  const remaining = [[0, opposite], [opposite, contour.length]]
  const threshold = tolerance ** 2

  while (remaining.length > 0) {
    const [start, end] = remaining.pop()!
    let furthest = start
    let largestDistance = threshold
    for (let i = start + 1; i < end; i++) {
      const distance = distanceSquared(closed[i], closed[start], closed[end])
      if (distance > largestDistance) {
        furthest = i
        largestDistance = distance
      }
    }

    if (furthest !== start) {
      retained[furthest] = 1
      remaining.push([start, furthest], [furthest, end])
    }
  }

  return contour.filter((_, index) => retained[index])
}
