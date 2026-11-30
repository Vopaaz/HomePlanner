import type { Project } from '../domain/model.ts'
import { isProject } from './validation.ts'

const databaseName = 'HomePlanner'
const storeName = 'progress'
const projectKey = 'current'

let databasePromise: Promise<IDBDatabase> | undefined

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise

  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    let blocked = false

    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName)
    }
    request.onsuccess = () => {
      const database = request.result
      if (blocked) {
        database.close()
        return
      }

      database.onversionchange = () => {
        database.close()
        databasePromise = undefined
      }
      database.onclose = () => {
        databasePromise = undefined
      }
      resolve(database)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => {
      blocked = true
      reject(new Error('Browser storage is busy.'))
    }
  }).catch((error: unknown) => {
    databasePromise = undefined
    throw error
  })

  return databasePromise
}

export async function loadProject(): Promise<Project | null> {
  const database = await openDatabase()

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readonly')
    const request = transaction.objectStore(storeName).get(projectKey)
    transaction.oncomplete = () => {
      const saved: unknown = request.result
      if (saved === undefined) {
        resolve(null)
      } else if (isProject(saved)) {
        resolve(saved)
      } else {
        reject(new Error('Saved progress is invalid.'))
      }
    }
    transaction.onabort = () => reject(transaction.error)
  })
}

export async function saveProject(project: Project): Promise<void> {
  const database = await openDatabase()

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite')
    transaction.objectStore(storeName).put(project, projectKey)
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
  })
}
