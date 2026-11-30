import assert from 'node:assert/strict'
import { test } from 'node:test'
import { polygonArea } from '../domain/geometry.ts'
import { detectRasterOutline } from './outline.ts'

function drawing(width: number, height: number) {
  const data = new Uint8ClampedArray(width * height * 4)

  function rectangle(left: number, top: number, right: number, bottom: number, tone: number) {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const pixel = (y * width + x) * 4
        data.set([tone, tone, tone, 255], pixel)
      }
    }
  }

  function room(left: number, top: number, right: number, bottom: number) {
    const wall = 6
    rectangle(left, top, right, bottom, 26)
    rectangle(left + wall, top + wall, right - wall, bottom - wall, 242)
  }

  return { raster: { width, height, data }, rectangle, room }
}

test('keeps an L-shaped outer boundary and ignores interior walls and thin marks', () => {
  const { raster, rectangle } = drawing(360, 265)
  rectangle(30, 24, 330, 130, 18)
  rectangle(30, 130, 200, 235, 18)
  rectangle(36, 30, 324, 124, 244)
  rectangle(36, 124, 194, 229, 244)
  rectangle(120, 30, 126, 229, 18)
  rectangle(230, 12, 231, 24, 18)
  rectangle(12, 245, 30, 247, 18)

  const outline = detectRasterOutline(raster)
  assert.deepEqual(outline, [
    { x: 30, y: 24 },
    { x: 330, y: 24 },
    { x: 330, y: 130 },
    { x: 200, y: 130 },
    { x: 200, y: 235 },
    { x: 30, y: 235 },
  ])
})

test('bridges a narrow exterior doorway', () => {
  const { raster, rectangle, room } = drawing(360, 240)
  room(35, 35, 330, 210)
  rectangle(150, 35, 157, 41, 242)

  const outline = detectRasterOutline(raster)
  assert.ok(outline)
  assert.equal(polygonArea(outline), 295 * 175)
})

test('yields manual drawing for a large opening or competing footprints', () => {
  const open = drawing(360, 240)
  open.room(35, 35, 330, 210)
  open.rectangle(35, 35, 330, 41, 242)
  assert.equal(detectRasterOutline(open.raster), null)

  const repeated = drawing(500, 240)
  repeated.room(25, 25, 235, 210)
  repeated.room(265, 25, 475, 210)
  assert.equal(detectRasterOutline(repeated.raster), null)
})

test('yields manual drawing for an image without plan information', () => {
  const { raster } = drawing(100, 100)
  assert.equal(detectRasterOutline(raster), null)
})
