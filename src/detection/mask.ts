export type Raster = Pick<ImageData, 'width' | 'height' | 'data'>

export interface BinaryMask {
  width: number
  height: number
  cells: Uint8Array
}

export function emptyMask(width: number, height: number): BinaryMask {
  return { width, height, cells: new Uint8Array(width * height) }
}

export function wallMask(raster: Raster, padding: number): BinaryMask | null {
  const { width, height, data } = raster
  const brightness = new Uint8Array(width * height)
  const histogram = new Uint32Array(256)
  let sum = 0

  for (let cell = 0; cell < brightness.length; cell++) {
    const pixel = cell * 4
    const alpha = data[pixel + 3] / 255
    const luma = data[pixel] * 0.2126 + data[pixel + 1] * 0.7152 + data[pixel + 2] * 0.0722
    const value = Math.round(255 + alpha * (luma - 255))
    brightness[cell] = value
    histogram[value]++
    sum += value
  }

  // Otsu's partition separates the two dominant brightness groups without
  // hard-coding a wall color. Threshold toward the smaller group to keep ink.
  let lowCount = 0
  let lowSum = 0
  let highestVariance = 0
  let darkInk = true
  let threshold = 0
  for (let value = 0; value < 255; value++) {
    lowCount += histogram[value]
    lowSum += histogram[value] * value
    const highCount = brightness.length - lowCount
    if (!lowCount || !highCount) continue

    const lowMean = lowSum / lowCount
    const highMean = (sum - lowSum) / highCount
    const contrast = highMean - lowMean
    const variance = lowCount * highCount * contrast ** 2
    if (variance <= highestVariance || contrast < 28) continue

    highestVariance = variance
    darkInk = lowCount < highCount
    threshold = darkInk ? lowMean + contrast * 0.4 : highMean - contrast * 0.4
  }

  if (!highestVariance) return null

  const mask = emptyMask(width + 2 * padding, height + 2 * padding)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = brightness[y * width + x]
      const wall = darkInk ? value <= threshold : value >= threshold
      mask.cells[(y + padding) * mask.width + x + padding] = Number(wall)
    }
  }
  return mask
}

function spreadLine(
  input: Uint8Array,
  output: Uint8Array,
  start: number,
  step: number,
  length: number,
  radius: number,
  expanding: boolean,
): void {
  let occupied = 0
  for (let i = 0; i < radius; i++) occupied += input[start + i * step]

  for (let i = 0; i < length; i++) {
    const leading = i + radius
    const trailing = i - radius - 1
    if (leading < length) occupied += input[start + leading * step]
    if (trailing >= 0) occupied -= input[start + trailing * step]
    output[start + i * step] = Number(expanding ? occupied > 0 : occupied === 2 * radius + 1)
  }
}

function spread(mask: BinaryMask, radius: number, expanding: boolean): BinaryMask {
  const { width, height, cells } = mask
  const intermediate = new Uint8Array(cells.length)
  const result = emptyMask(width, height)
  for (let y = 0; y < height; y++) {
    spreadLine(cells, intermediate, y * width, 1, width, radius, expanding)
  }
  for (let x = 0; x < width; x++) {
    spreadLine(intermediate, result.cells, x, width, height, radius, expanding)
  }
  return result
}

export function closeGaps(mask: BinaryMask, radius: number): BinaryMask {
  return radius ? spread(spread(mask, radius, true), radius, false) : mask
}

export function removeThinProtrusions(mask: BinaryMask, radius: number): BinaryMask {
  return spread(spread(mask, radius, false), radius, true)
}
