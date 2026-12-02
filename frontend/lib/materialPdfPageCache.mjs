// A bounded page-image cache, local to one open PDF. Image URLs are retained
// across visits to a page; the native browser controls decoded image memory.
export function createPdfPageCache({ maxBytes = 96 * 1024 * 1024, maxEntries = 48, createUrl, revokeUrl }) {
    const pages = new Map()
    let bytes = 0
    function trim() {
        for (const [key, value] of pages) {
            if (bytes <= maxBytes && pages.size <= maxEntries) break
            if (value.refs) continue
            pages.delete(key)
            bytes -= value.bytes
            revokeUrl(value.url)
        }
    }
    function acquire(key, value) {
        pages.delete(key)
        pages.set(key, value)
        value.refs++
        let released = false
        return { url: value.url, release() {
            if (released) return
            released = true
            value.refs--
            trim()
        } }
    }
    return {
        get(key) {
            const value = pages.get(key)
            return value ? acquire(key, value) : undefined
        },
        put(key, blob) {
            const old = pages.get(key)
            if (old) return acquire(key, old)
            const value = { url: createUrl(blob), bytes: blob.size, refs: 0 }
            bytes += value.bytes
            const lease = acquire(key, value)
            trim()
            return lease
        },
        clear() {
            for (const value of pages.values()) revokeUrl(value.url)
            pages.clear()
            bytes = 0
        },
    }
}

// One render task at a time; a canceled queued job never allocates a canvas.
export function createPdfRenderQueue() {
    let tail = Promise.resolve()
    return function schedule(task, isCanceled = () => false) {
        const next = tail.then(() => isCanceled() ? undefined : task())
        tail = next.catch(() => undefined)
        return next
    }
}
