// Keep reusable object URLs alive across tile and route mounts. All callers
// must first have an authorized library entry with the matching file version.
export function createPreviewSession({ maxBytes = 128 * 1024 * 1024, maxEntries = 600, createUrl, revokeUrl }) {
    const entries = new Map()
    let bytes = 0

    function remove(key, entry) {
        entries.delete(key)
        bytes -= entry.bytes
        revokeUrl(entry.url)
    }

    function trim() {
        for (const [key, entry] of entries) {
            if (bytes <= maxBytes && entries.size <= maxEntries) break
            if (entry.refs === 0) remove(key, entry)
        }
    }

    function retain(key, entry) {
        entries.delete(key)
        entries.set(key, entry)
        entry.refs++
        let released = false
        return {
            url: entry.url,
            release() {
                if (released) return
                released = true
                entry.refs--
                trim()
            },
        }
    }

    return {
        acquire(key) {
            const entry = entries.get(key)
            return entry ? retain(key, entry) : undefined
        },
        store(key, blob) {
            const previous = entries.get(key)
            if (previous) return retain(key, previous)
            const entry = { url: createUrl(blob), bytes: blob.size, refs: 0 }
            entries.set(key, entry)
            bytes += entry.bytes
            const lease = retain(key, entry)
            trim()
            return lease
        },
        clear() {
            for (const entry of entries.values()) revokeUrl(entry.url)
            entries.clear()
            bytes = 0
        },
    }
}

// ETag issued by the protected thumbnail endpoint. A freshly authorized
// resource list is sufficient to verify both access and this file version.
export function authorizedThumbnailEtag(file) {
    return file.thumbnail_version ? '"' + file.id + '-' + file.thumbnail_version + '"' : null
}
