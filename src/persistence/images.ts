import type { Floorplan } from '../domain/model.ts'

const imageDataUrlPrefix = /^data:image\/(?:png|jpeg|webp|gif|bmp|avif);base64,/i

export function isImageDataUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false

  const prefix = imageDataUrlPrefix.exec(value)
  if (!prefix) return false

  const contents = value.slice(prefix[0].length)
  if (contents.length === 0 || contents.length % 4 !== 0) return false

  const unpadded = contents.replace(/={1,2}$/, '')
  return !/[^A-Za-z0-9+/]/.test(unpadded)
}

export async function matchesImageDimensions(image: Floorplan['image']): Promise<boolean> {
  const decoded = new Image()
  decoded.src = image.src

  try {
    await decoded.decode()
    return decoded.naturalWidth === image.width && decoded.naturalHeight === image.height
  } catch {
    return false
  }
}
