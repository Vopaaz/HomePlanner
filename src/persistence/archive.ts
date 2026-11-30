import type { Furniture, Project } from '../domain/model.ts'
import { matchesImageDimensions } from './images.ts'
import { isFurnitureList, isProject, isRecord } from './validation.ts'

const archiveFormat = 'homeplanner'
const archiveVersion = 1

export type ImportedArchive =
  | { kind: 'furniture'; furniture: Furniture[] }
  | { kind: 'project'; project: Project }

export class ImportError extends Error {
  readonly code: 'invalid-file' | 'unsupported-version' | 'invalid-image'

  constructor(code: ImportError['code']) {
    super(code)
    this.name = 'ImportError'
    this.code = code
  }
}

export function encodeFurniture(furniture: Furniture[]): string {
  return encodeArchive({ kind: 'furniture', furniture })
}

export function encodeProject(project: Project): string {
  return encodeArchive({ kind: 'project', project })
}

function encodeArchive(archive: ImportedArchive): string {
  return JSON.stringify({ format: archiveFormat, version: archiveVersion, ...archive })
}

export function decodeImport(text: string): ImportedArchive {
  let archive: unknown
  try {
    archive = JSON.parse(text.replace(/^\uFEFF/, '')) as unknown
  } catch {
    throw new ImportError('invalid-file')
  }

  if (!isRecord(archive) || archive.format !== archiveFormat) throw new ImportError('invalid-file')
  if (archive.version !== archiveVersion) throw new ImportError('unsupported-version')

  if (archive.kind === 'furniture' && isFurnitureList(archive.furniture)) {
    return { kind: 'furniture', furniture: archive.furniture }
  }
  if (archive.kind === 'project' && isProject(archive.project)) {
    return { kind: 'project', project: archive.project }
  }
  throw new ImportError('invalid-file')
}

export async function readImport(file: Blob): Promise<ImportedArchive> {
  const archive = decodeImport(await file.text())
  if (archive.kind === 'project') {
    for (const floorplan of archive.project.floorplans) {
      if (!(await matchesImageDimensions(floorplan.image))) throw new ImportError('invalid-image')
    }
  }
  return archive
}

export function downloadFurniture(furniture: Furniture[]): void {
  downloadArchive(encodeFurniture(furniture), 'homeplanner-furniture.json')
}

export function downloadProject(project: Project): void {
  downloadArchive(encodeProject(project), 'homeplanner-project.json')
}

function downloadArchive(text: string, filename: string): void {
  const file = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)

  try {
    link.click()
  } finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
