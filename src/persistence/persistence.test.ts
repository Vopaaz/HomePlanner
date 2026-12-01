import assert from 'node:assert/strict'
import test from 'node:test'
import { removeFurniture } from '../domain/furniture.ts'
import type { Project } from '../domain/model.ts'
import {
  decodeImport,
  encodeFurniture,
  encodeProject,
  type ImportedArchive,
  isImageDataUrl,
  mergeImport,
  readImport,
} from './index.ts'

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg=='

function sampleProject(): Project {
  return {
    furniture: [
      { id: 'desk', label: '书桌', shape: 'rectangle', widthCm: 121.920000000001, depthCm: 60 },
      {
        id: 'arrangement',
        label: '一套组合',
        shape: 'composite',
        parts: [
          {
            id: 'part1',
            label: '茶几',
            geometry: { shape: 'circle', diameterCm: 50.8 },
            positionCm: { x: -35.56, y: 0 },
          },
          {
            id: 'part2',
            label: '沙发',
            geometry: { shape: 'rectangle', widthCm: 220, depthCm: 90 },
            positionCm: { x: 80, y: 20.5 },
          },
        ],
      },
    ],
    floorplans: [{
      id: 'plan',
      label: '平面图',
      image: { src: png, width: 1, height: 1 },
      outline: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0.96, y: 0.99 }, { x: 0, y: 1 }],
      areaCalibration: { areaCm2: 8.2e5 },
      lineCalibrations: [
        { id: 'hall', start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, lengthCm: 190.5 },
        { id: 'wall', start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, lengthCm: 170.18 },
      ],
      scaleSource: { kind: 'line', id: 'wall' },
      placements: [
        { id: 'placement1', furnitureId: 'desk', position: { x: 0.23, y: 0.42 }, rotationDeg: 45.023456 },
        { id: 'placement2', furnitureId: 'arrangement', position: { x: 0.8, y: 0.8 }, rotationDeg: -6 },
      ],
      measurements: [{ id: 'gap', start: { x: 0.21, y: 0.37 }, end: { x: 0.88, y: 0.5 } }],
    }],
    activeFloorplanId: 'plan',
  }
}

test('full and furniture archives round-trip exact geometry and names', async () => {
  const project = sampleProject()
  assert.deepEqual(decodeImport(encodeProject(project)), { kind: 'project', project })
  const file = new Blob([encodeFurniture(project.furniture)])
  assert.deepEqual(await readImport(file), { kind: 'furniture', furniture: project.furniture })
})

test('invalid file structure, version, image and scale references are rejected', () => {
  assert.throws(() => decodeImport('this is not JSON'), { code: 'invalid-file' })
  const project = sampleProject()
  const valid = encodeProject(project)
  assert.throws(() => decodeImport(valid.replace('"version":1', '"version":2')), {
    code: 'unsupported-version',
  })
  assert.equal(isImageDataUrl(png), true)
  assert.equal(isImageDataUrl('data:image/svg+xml;base64,PHN2Zy8+'), false)
  assert.equal(isImageDataUrl('data:image/png;base64,A'), false)
  assert.equal(isImageDataUrl('data:image/png;base64,AAA\n'), false)

  project.floorplans[0].scaleSource = { kind: 'line', id: 'missing' }
  assert.throws(() => decodeImport(encodeProject(project)), { code: 'invalid-file' })
  project.floorplans[0].scaleSource = { kind: 'area' }
  project.floorplans[0].outline = [{ x: 0, y: 0 }, { x: 1, y: 1 }]
  assert.throws(() => decodeImport(encodeProject(project)), { code: 'invalid-file' })
  project.floorplans[0].scaleSource = null
  assert.deepEqual(decodeImport(encodeProject(project)), { kind: 'project', project })
})

test('import rejects duplicate or dangling placements on the same plan', () => {
  const project = sampleProject()
  project.floorplans[0].placements[1].furnitureId = 'desk'
  assert.throws(() => decodeImport(encodeProject(project)), { code: 'invalid-file' })
  project.floorplans[0].placements[1].furnitureId = 'missing'
  assert.throws(() => decodeImport(encodeProject(project)), { code: 'invalid-file' })
})

test('deleting furniture clears its placements from every plan and leaves a valid project', () => {
  const project = sampleProject()
  const [first] = project.floorplans
  const [desk, arrangement] = first.placements
  const second = { ...first, id: 'second-plan', placements: [desk] }
  project.floorplans.push(second)

  const updated = removeFurniture(project, desk.furnitureId)

  assert.deepEqual(updated.furniture, [project.furniture[1]])
  assert.deepEqual(updated.floorplans, [
    { ...first, placements: [arrangement] },
    { ...second, placements: [] },
  ])
  assert.equal(updated.activeFloorplanId, project.activeFloorplanId)
  assert.deepEqual(first.placements, [desk, arrangement])
  assert.deepEqual(second.placements, [desk])
  assert.deepEqual(decodeImport(encodeProject(updated)), { kind: 'project', project: updated })
})

test('full append remaps incoming IDs and all their references', () => {
  const project = sampleProject()
  const incoming = sampleProject()
  let next = 0
  const merged = mergeImport(project, { kind: 'project', project: incoming }, 'append', () => `new-${++next}`)

  assert.equal(merged.activeFloorplanId, 'plan')
  assert.deepEqual(merged.furniture.map(({ id }) => id), ['desk', 'arrangement', 'new-1', 'new-2'])
  assert.deepEqual(merged.floorplans.map(({ id }) => id), ['plan', 'new-3'])
  assert.deepEqual(merged.floorplans[0], project.floorplans[0])
  assert.deepEqual(merged.floorplans[1].placements.map(({ furnitureId }) => furnitureId), ['new-1', 'new-2'])
  assert.deepEqual(incoming, sampleProject())
  assert.deepEqual(decodeImport(encodeProject(merged)), { kind: 'project', project: merged })

  project.activeFloorplanId = null
  const fallback = mergeImport(project, { kind: 'project', project: incoming }, 'append', () => `new-${++next}`)
  assert.equal(fallback.activeFloorplanId, fallback.floorplans[1].id)
})

test('furniture replacement keeps matching placements and removes those without a match', () => {
  const project = sampleProject()
  const replacement = { kind: 'furniture', furniture: [project.furniture[0]] } satisfies ImportedArchive
  const merged = mergeImport(project, replacement, 'replace')

  assert.equal(merged.activeFloorplanId, project.activeFloorplanId)
  assert.deepEqual(merged.furniture, replacement.furniture)
  assert.deepEqual(merged.floorplans, [{
    ...project.floorplans[0],
    placements: [project.floorplans[0].placements[0]],
  }])
  assert.equal(project.floorplans[0].placements.length, 2)
})
