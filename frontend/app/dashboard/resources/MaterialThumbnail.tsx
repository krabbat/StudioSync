'use client'

import { useEffect, useRef, useState } from 'react'
import api from '@/services/api'
import type { MaterialFile } from '@/lib/materialManager'
import { fetchMaterialBlob, loadMaterialPdf } from './materialMedia'
import { readCachedThumbnail, writeCachedThumbnail, forgetCachedThumbnail, thumbnailCacheEpoch } from '@/lib/materialThumbnailCache'

const previewSlots = Array.from({ length: 4 }, () => Promise.resolve())
let nextSlot = 0

function schedulePreview(render: () => Promise<void>) {
    const slot = nextSlot
    nextSlot = (nextSlot + 1) % previewSlots.length
    previewSlots[slot] = previewSlots[slot].then(render).catch(() => undefined)
}

async function makePdfThumbnail(blob: Blob, signal: AbortSignal, pixelWidth: number) {
    const renderLifetime = new AbortController()
    const abort = () => renderLifetime.abort()
    signal.addEventListener('abort', abort, { once: true })
    try {
        signal.throwIfAborted()
        const pdf = await loadMaterialPdf(blob, renderLifetime.signal)
        const page = await pdf.getPage(1)
        const size = page.getViewport({ scale: 1 })
        // Match the displayed width and pixel density, while bounding canvas memory.
        const viewport = page.getViewport({ scale: Math.min(pixelWidth / size.width, 2048 / Math.max(size.width, size.height)) })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        const task = page.render({ canvas, viewport })
        const cancel = () => task.cancel()
        signal.addEventListener('abort', cancel, { once: true })
        try {
            signal.throwIfAborted()
            await task.promise
            signal.throwIfAborted()
            return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
        } finally {
            signal.removeEventListener('abort', cancel)
            canvas.width = canvas.height = 0
        }
    } finally {
        renderLifetime.abort()
        signal.removeEventListener('abort', abort)
    }
}

function waitForRetry(signal: AbortSignal, delay: number) {
    return new Promise<void>((resolve, reject) => {
        if (signal.aborted) { reject(signal.reason); return }
        const onAbort = () => { window.clearTimeout(timer); reject(signal.reason) }
        const timer = window.setTimeout(() => {
            signal.removeEventListener('abort', onAbort)
            resolve()
        }, delay)
        signal.addEventListener('abort', onAbort, { once: true })
    })
}

async function retrieveThumbnail(file: MaterialFile, kind: 'pdf' | 'image', userId: string, signal: AbortSignal) {
    const epoch = thumbnailCacheEpoch()
    const cacheKey = JSON.stringify([userId, file.id])
    let timeout: ReturnType<typeof setTimeout> | undefined
    let cached = await Promise.race([
        readCachedThumbnail(cacheKey, epoch),
        new Promise<undefined>(resolve => { timeout = setTimeout(() => resolve(undefined), 1800) }),
    ]).finally(() => { if (timeout !== undefined) clearTimeout(timeout) })
    const current = () => !signal.aborted && epoch === thumbnailCacheEpoch()
    for (let attempt = 0; attempt < 12 && current(); attempt++) {
        const response = await api.get<Blob>(`/resources/library/${file.id}/thumbnail/`, {
            responseType: 'blob', signal, timeout: 30000,
            headers: cached ? { 'If-None-Match': cached.etag } : {},
            validateStatus: status => [200, 202, 304, 415].includes(status),
        })
        if (!current()) return
        if (response.status === 304 && cached) return cached.blob
        if (response.status === 304) { cached = undefined; continue }
        if (response.status === 202) {
            await waitForRetry(signal, Math.min(3500, 1000 + attempt * 400) + Math.random() * 350)
            continue
        }
        if (response.status === 200) {
            const blob = response.data
            if (blob?.type !== 'image/png' || !blob.size) return
            const etag = response.headers.etag
            if (etag && current()) void writeCachedThumbnail(cacheKey, { etag, blob }, epoch)
            return blob
        }
        // Unusual/encrypted PDFs or image formats the server cannot decode
        // retain the previous protected local-render fallback. Never fall
        // back on 401/403/404 or on temporary capacity errors.
        await forgetCachedThumbnail(cacheKey, epoch)
        if (!current()) return
        const original = await fetchMaterialBlob(file, signal)
        if (!current()) return
        if (kind === 'pdf') {
            const thumbnail = await makePdfThumbnail(original, signal, 1536)
            return current() ? thumbnail ?? undefined : undefined
        }
        if (/^image\\/(png|jpeg|gif|webp|avif|bmp)$/i.test(original.type)) return original
        return
    }
}

export function MaterialThumbnail({ file, kind, userId, fallback }: {
    file: MaterialFile
    kind: 'pdf' | 'image'
    userId: string
    fallback: React.ReactNode
}) {
    const element = useRef<HTMLSpanElement>(null)
    const latestFile = useRef(file)
    latestFile.current = file
    const [preview, setPreview] = useState<{ key: string; url: string } | null>(null)
    const key = JSON.stringify([userId, file.id, file.thumbnail_version ?? file.file_version ?? file.file_url, kind])
    useEffect(() => {
        if (!element.current) return
        const abort = new AbortController()
        let objectUrl = ''
        const target = element.current
        const snapshot = latestFile.current
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) return
            observer.disconnect()
            schedulePreview(async () => {
                if (abort.signal.aborted) return
                try {
                    const thumbnail = await retrieveThumbnail(snapshot, kind, userId, abort.signal)
                    if (!thumbnail || abort.signal.aborted) return
                    objectUrl = URL.createObjectURL(thumbnail)
                    setPreview({ key, url: objectUrl })
                } catch (error) {
                    const status = (error as { response?: { status?: number } })?.response?.status
                    if ([401, 403, 404].includes(status ?? 0)) {
                        void forgetCachedThumbnail(JSON.stringify([userId, snapshot.id]), thumbnailCacheEpoch())
                    }
                }
            })
        }, { rootMargin: '320px 0px' })
        observer.observe(target)
        return () => {
            observer.disconnect()
            abort.abort()
            if (objectUrl) URL.revokeObjectURL(objectUrl)
        }
    }, [key, kind, userId])
    const ready = preview?.key === key
    return <span ref={element} className="flex h-full min-w-0 w-full items-center justify-center overflow-hidden bg-white">
        {preview && ready ? <img src={preview.url} alt="" draggable={false} decoding="async" onError={() => setPreview(null)}
            className="block h-full w-full object-contain" /> : fallback}
    </span>
}
