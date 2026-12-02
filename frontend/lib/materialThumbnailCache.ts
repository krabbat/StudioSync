// Use the latest authorized resource list and exact file version to validate
// cached previews. IndexedDB stores raster previews, never originals or tokens.
import { createPreviewSession } from './materialPreviewSession.mjs'

export const materialPreviewSession = createPreviewSession({
    createUrl: (blob: Blob) => URL.createObjectURL(blob),
    revokeUrl: (url: string) => URL.revokeObjectURL(url),
})
type Thumbnail = { etag: string; blob: Blob }
type CacheEntry = Thumbnail & { key: string }
type CacheMeta = { key: string; bytes: number; used: number }

const DB_NAME = 'studiosync-material-thumbnails-v1'
const MAX_DISK_BYTES = 256 * 1024 * 1024
const MAX_DISK_ENTRIES = 1500
const MAX_MEMORY_BYTES = 64 * 1024 * 1024
const MAX_ENTRY_BYTES = 24 * 1024 * 1024
const memory = new Map<string, Thumbnail>()
let memoryBytes = 0
let database: Promise<IDBDatabase | null> | null = null
let cacheEpoch = 0
export const thumbnailCacheEpoch = () => cacheEpoch

function openDatabase(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null)
    if (!database) {
        database = new Promise(resolve => {
            try {
                const request = indexedDB.open(DB_NAME, 1)
                let finished = false
                const complete = (db: IDBDatabase | null) => {
                    if (finished) { db?.close(); return }
                    finished = true
                    window.clearTimeout(timeout)
                    resolve(db)
                }
                const timeout = window.setTimeout(() => complete(null), 2000)
                request.onupgradeneeded = () => {
                    request.result.createObjectStore('previews', { keyPath: 'key' })
                    request.result.createObjectStore('metadata', { keyPath: 'key' })
                }
                request.onsuccess = () => {
                    const db = request.result
                    db.onversionchange = () => { db.close(); database = null }
                    complete(db)
                }
                request.onerror = request.onblocked = () => complete(null)
            } catch { resolve(null) }
        })
    }
    return database
}

function remember(key: string, value: Thumbnail) {
    const old = memory.get(key)
    if (old) { memoryBytes -= old.blob.size; memory.delete(key) }
    if (value.blob.size > MAX_MEMORY_BYTES) return
    while (memory.size && (memoryBytes + value.blob.size > MAX_MEMORY_BYTES || memory.size >= 300)) {
        const first = memory.keys().next().value!
        memoryBytes -= memory.get(first)!.blob.size
        memory.delete(first)
    }
    memory.set(key, value)
    memoryBytes += value.blob.size
}

function valid(entry: Thumbnail | undefined): entry is Thumbnail {
    return Boolean(entry?.etag && entry.blob instanceof Blob && entry.blob.type === 'image/png' &&
        entry.blob.size > 0 && entry.blob.size <= MAX_ENTRY_BYTES)
}

export async function readCachedThumbnail(key: string, epoch: number): Promise<Thumbnail | undefined> {
    if (epoch !== cacheEpoch) return undefined
    const resident = memory.get(key)
    if (valid(resident)) { remember(key, resident); return resident }
    const db = await openDatabase()
    if (!db || epoch !== cacheEpoch) return undefined
    try {
        return await new Promise(resolve => {
            const tx = db.transaction(['previews', 'metadata'], 'readwrite')
            const request = tx.objectStore('previews').get(key)
            let value: Thumbnail | undefined
            request.onsuccess = () => {
                if (epoch !== cacheEpoch || !valid(request.result)) return
                const entry: CacheEntry = request.result
                value = { etag: entry.etag, blob: entry.blob }
                tx.objectStore('metadata').put({ key, bytes: entry.blob.size, used: Date.now() })
            }
            tx.oncomplete = () => {
                if (epoch !== cacheEpoch) { resolve(undefined); return }
                if (value) remember(key, value)
                resolve(value)
            }
            tx.onabort = tx.onerror = () => resolve(undefined)
        })
    } catch { return undefined }
}

export async function writeCachedThumbnail(key: string, value: Thumbnail, epoch: number) {
    if (!valid(value) || epoch !== cacheEpoch) return
    remember(key, value)
    const db = await openDatabase()
    if (!db || epoch !== cacheEpoch) return
    try {
        await new Promise<void>(resolve => {
            const tx = db.transaction(['previews', 'metadata'], 'readwrite')
            const previews = tx.objectStore('previews')
            const metadata = tx.objectStore('metadata')
            const request = metadata.getAll()
            request.onsuccess = () => {
                if (epoch !== cacheEpoch) { tx.abort(); return }
                const entries: CacheMeta[] = request.result.filter((entry: CacheMeta) => entry.key !== key)
                let bytes = value.blob.size + entries.reduce((sum, entry) => sum + entry.bytes, 0)
                let count = entries.length + 1
                for (const entry of entries.sort((a, b) => a.used - b.used)) {
                    if (bytes <= MAX_DISK_BYTES && count <= MAX_DISK_ENTRIES) break
                    previews.delete(entry.key)
                    metadata.delete(entry.key)
                    bytes -= entry.bytes
                    count--
                }
                previews.put({ key, ...value })
                metadata.put({ key, bytes: value.blob.size, used: Date.now() })
            }
            tx.oncomplete = tx.onabort = tx.onerror = () => resolve()
        })
    } catch { /* Safari may deny/evict storage; RAM and server cache still work. */ }
}

export async function forgetCachedThumbnail(key: string, epoch: number) {
    if (epoch !== cacheEpoch) return
    const old = memory.get(key)
    if (old) { memoryBytes -= old.blob.size; memory.delete(key) }
    const db = await openDatabase()
    if (!db || epoch !== cacheEpoch) return
    try {
        const tx = db.transaction(['previews', 'metadata'], 'readwrite')
        tx.objectStore('previews').delete(key)
        tx.objectStore('metadata').delete(key)
    } catch { /* best effort */ }
}

export function clearMaterialThumbnailCache() {
    // Invalidate in-flight reads/writes before clearing; prevent repopulation
    // by requests started in the previous signed-in session.
    cacheEpoch++
    materialPreviewSession.clear()
    memory.clear()
    memoryBytes = 0
    if (typeof indexedDB === 'undefined') return
    void openDatabase().then(db => {
        if (!db) return
        try {
            const tx = db.transaction(['previews', 'metadata'], 'readwrite')
            tx.objectStore('previews').clear()
            tx.objectStore('metadata').clear()
        } catch { /* best effort; server authorization remains mandatory */ }
    })
}
