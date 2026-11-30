import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  areaScaleCmPerPixel,
  areaToCm2,
  distance,
  feetAndInchesToCm,
  fitImage,
  isSimplePolygon,
  lengthFromCm,
  lengthToCm,
  lineScaleCmPerPixel,
  measurementLengthCm,
  polygonArea,
  relativeDeviationPercent,
  type Point,
} from './geometry.ts'
import {
  getCalibrationCandidates,
  getFloorplanScaleCmPerPixel,
  type BasicFurniture,
  type Floorplan,
} from './model.ts'
import { getCompositeBounds, getFurnitureDrawingParts, snapshotGeometry } from './furniture.ts'

const start = { x: 0, y: 0 }
const end = { x: 320, y: 240 }
const rectangle = [start, { x: end.x, y: 0 }, end, { x: 0, y: end.y }]

function assertNear(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) <= Math.max(Math.abs(expected), 1) * 1e-12,
    `Expected ${actual} to be close to ${expected}`)
}

test('converts common length and area units into centimeters without rounding', () => {
  assert.equal(lengthToCm(12, 'in'), 30.48)
  assert.equal(lengthToCm(1.25, 'm'), 125)
  assert.equal(lengthFromCm(50.8, 'in'), 20)
  assert.equal(feetAndInchesToCm(5, 6.5), 168.91)
  assertNear(areaToCm2(144, 'sqft'), 133780.3776)
  assert.equal(areaToCm2(1.75, 'm2'), 17500)
})

test('calibrations from matching physical area and length give the same linear scale', () => {
  const realArea = areaToCm2(1.92, 'm2')
  const realLength = lengthToCm(2, 'm')

  assert.equal(polygonArea(rectangle), 76800)
  assert.equal(distance(start, end), 400)
  assert.equal(areaScaleCmPerPixel(rectangle, realArea), 0.5)
  assert.equal(lineScaleCmPerPixel(start, end, realLength), 0.5)
  const width = measurementLengthCm(start, { x: 123.456, y: 0 }, 0.5)
  assert.equal(width, 61.728)
  assert.equal(lengthFromCm(width, 'in'), 61.728 / 2.54)
})

test('fitting an image to differently sized viewports preserves aspect ratio and centers it', () => {
  const image = { width: 320, height: 240 }
  const smallFit = fitImage(image, { width: 200, height: 220 })
  const wideFit = fitImage(image, { width: 1250, height: 600 })
  assert.deepEqual(smallFit, { origin: { x: 0, y: 35 }, scale: 0.625 })
  assert.deepEqual(wideFit, { origin: { x: 225, y: 0 }, scale: 2.5 })
  assert.equal(fitImage(image, { width: 0, height: 220 }), null)
})

test('concave outlines are supported regardless of winding or coordinate offset', () => {
  const shape = [
    { x: 0, y: 0 },
    { x: 2, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
    { x: 2, y: 2 },
    { x: 0, y: 3 },
  ]
  const shifted = shape.map(({ x, y }) => ({ x: x + 1e12, y: y + 1e12 })).reverse()

  assert.equal(isSimplePolygon(shape), true)
  assert.equal(isSimplePolygon(shifted), true)
  assert.equal(polygonArea(shape), 10)
  assert.equal(polygonArea(shifted), 10)
})

test('crossing, shared, and overlapping edges cannot produce an area scale', () => {
  const invalidOutlines: Point[][] = [
    [start, end, { x: 0, y: end.y }, { x: end.x, y: 0 }],
    [...rectangle, { x: end.x, y: 0 }],
    [start, { x: 10, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 10 }, { x: 0, y: 10 }],
    [start, start, end],
    [start, { x: 3, y: 3 }, end, { x: NaN, y: 4 }],
  ]

  for (const outline of invalidOutlines) {
    assert.equal(isSimplePolygon(outline), false)
    assert.equal(areaScaleCmPerPixel(outline, 10_000), null)
  }

  assert.equal(lineScaleCmPerPixel(start, start, 10_000), null)
  assert.equal(lineScaleCmPerPixel(start, end, 0), null)
  assert.equal(lineScaleCmPerPixel(start, end, Infinity), null)
  assert.equal(areaScaleCmPerPixel(rectangle, NaN), null)
})

test('a floorplan uses only its selected calibration with valid geometry', () => {
  const floorplan: Floorplan = {
    id: 'plan',
    label: 'Plan',
    image: { src: 'plan.png', width: 320, height: 240 },
    outline: rectangle,
    areaCalibration: { areaCm2: 19200 },
    lineCalibrations: [
      { id: 'matching', start, end, lengthCm: 200 },
      { id: 'longer', start, end, lengthCm: 220 },
    ],
    scaleSource: null,
    placements: [],
    measurements: [],
  }

  assert.deepEqual(getCalibrationCandidates(floorplan), [
    { source: { kind: 'area' }, cmPerPixel: 0.5 },
    { source: { kind: 'line', id: 'matching' }, cmPerPixel: 0.5 },
    { source: { kind: 'line', id: 'longer' }, cmPerPixel: 0.55 },
  ])
  assert.equal(getFloorplanScaleCmPerPixel(floorplan), null)
  assert.equal(getFloorplanScaleCmPerPixel({ ...floorplan, scaleSource: { kind: 'area' } }), 0.5)
  assert.equal(getFloorplanScaleCmPerPixel({ ...floorplan, scaleSource: { kind: 'line', id: 'longer' } }), 0.55)
  assert.equal(getFloorplanScaleCmPerPixel({ ...floorplan, scaleSource: { kind: 'line', id: 'missing' } }), null)
  assertNear(relativeDeviationPercent(0.55, 0.5), 10)
})

test('composite dimensions include each fixed shape and centering preserves relative offsets', () => {
  const rectangle: BasicFurniture = { id: 'base', label: 'Desk', shape: 'rectangle', widthCm: 100, depthCm: 60 }
  const parts = [
    { id: 'desk', label: rectangle.label, geometry: snapshotGeometry(rectangle), positionCm: { x: -25, y: 10 } },
    { id: 'chair', label: 'Chair', geometry: { shape: 'circle', diameterCm: 40 } as const, positionCm: { x: 50, y: -15 } },
  ]
  const group = { id: 'group', label: 'Workspace', shape: 'composite', parts } as const
  rectangle.widthCm = 200

  assert.deepEqual(getCompositeBounds(parts), { minX: -75, minY: -35, maxX: 70, maxY: 40 })
  assert.deepEqual(getFurnitureDrawingParts(group).map(({ positionCm }) => positionCm), [
    { x: -22.5, y: 7.5 },
    { x: 52.5, y: -17.5 },
  ])
  assert.deepEqual(getCompositeBounds(getFurnitureDrawingParts(group)), {
    minX: -72.5, minY: -37.5, maxX: 72.5, maxY: 37.5,
  })
})
