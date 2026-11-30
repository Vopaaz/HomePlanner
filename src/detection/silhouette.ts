import { emptyMask, type BinaryMask } from './mask.ts'

export interface Silhouette {
  mask: BinaryMask
  enclosedCells: number
}

function flood(
  width: number,
  seed: number,
  queue: Int32Array,
  enter: (cell: number) => boolean,
): number {
  enter(seed)
  queue[0] = seed
  let size = 1

  for (let next = 0; next < size; next++) {
    const cell = queue[next]
    const x = cell % width
    if (x > 0 && enter(cell - 1)) queue[size++] = cell - 1
    if (x < width - 1 && enter(cell + 1)) queue[size++] = cell + 1
    if (cell >= width && enter(cell - width)) queue[size++] = cell - width
    if (cell < queue.length - width && enter(cell + width)) queue[size++] = cell + width
  }

  return size
}

export function findSilhouette(walls: BinaryMask, padding: number): Silhouette | null {
  const { width, height, cells } = walls
  const sourceWidth = width - 2 * padding
  const sourceHeight = height - 2 * padding
  const sourceArea = sourceWidth * sourceHeight
  const queue = new Int32Array(cells.length)
  const state = new Uint8Array(cells.length)

  // Flood the page from its padded border. Each remaining island combines
  // wall ink and any rooms closed off by that ink.
  flood(width, 0, queue, (cell) => {
    if (cells[cell] || state[cell]) return false
    state[cell] = 1
    return true
  })

  let largest: Silhouette | null = null
  let runnerUp = 0

  for (let seed = 0; seed < cells.length; seed++) {
    if (state[seed]) continue

    const size = flood(width, seed, queue, (cell) => {
      if (state[cell]) return false
      state[cell] = 2
      return true
    })

    if (size < sourceArea * 0.055) continue

    let enclosed = 0
    let minX = width
    let maxX = 0
    let minY = height
    let maxY = 0
    for (let i = 0; i < size; i++) {
      const cell = queue[i]
      if (cells[cell]) continue

      enclosed++
      const x = cell % width
      const y = Math.floor(cell / width)
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
    }

    if (
      enclosed < size * 0.24 ||
      enclosed < sourceArea * 0.035 ||
      maxX - minX < sourceWidth * 0.2 ||
      maxY - minY < sourceHeight * 0.2
    ) continue

    if (enclosed <= (largest?.enclosedCells ?? 0)) {
      runnerUp = Math.max(runnerUp, enclosed)
      continue
    }

    runnerUp = largest?.enclosedCells ?? 0
    const mask = emptyMask(width, height)
    for (let i = 0; i < size; i++) mask.cells[queue[i]] = 1
    largest = { mask, enclosedCells: enclosed }
  }

  return largest && runnerUp < largest.enclosedCells * 0.65 ? largest : null
}

export function largestIsland(mask: BinaryMask): number | null {
  const { width, cells } = mask
  const queue = new Int32Array(cells.length)
  const visited = new Uint8Array(cells.length)
  let largestSize = 0
  let largestSeed = null
  for (let seed = 0; seed < cells.length; seed++) {
    if (!cells[seed] || visited[seed]) continue

    const size = flood(width, seed, queue, (cell) => {
      if (!cells[cell] || visited[cell]) return false
      visited[cell] = 1
      return true
    })
    if (size > largestSize) {
      largestSize = size
      largestSeed = seed
    }
  }

  return largestSeed
}
