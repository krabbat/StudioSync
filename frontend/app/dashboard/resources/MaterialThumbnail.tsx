'use client'

import { useEffect, useRef, useState } from 'react'
import api from '@/services/api'
import type { MaterialFile } from '@/lib/materialManager'
import { fetchMaterialBlob, loadMaterialPdf } from './materialMedia'

const pdfThumbnails = new Map<string, Blob>()
const MAX_THUMBNAIL_CACHE_BYTES = 32 * 1024 * 1024
let thumbnailCacheBytes = 0

function cacheThumbnail(key: string, thumbnail: Blob) {
    if (thumbnail.size > MAX_THUMBNAIL_CACHE_BYTES) return
    const previous = pdfThumbnails.get(key)
    if (previous) { thumbnailCacheBytes -= previous.size; pdfThumbnails.delete(key) }
    while (pdfThumbnails.size && (pdfThumbnails.size >= 100 || thumbnailCacheBytes + thumbnail.size > MAX_THUMBNAIL_CACHE_BYTES)) {
        const oldest = pdfThumbnails.keys().next().value!
        thumbnailCacheBytes -= pdfThumbnails.get(oldest)!.size
        pdfThumbnails.delete(oldest)
    }
    pdfThumbnails.set(key, thumbnail)
    thumbnailCacheBytes += thumbnail.size
}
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

export function MaterialThumbnail({ file, kind, userId, fallback }: {
    file: MaterialFile
    kind: 'pdf' | 'image'
    userId: string
    fallback: React.ReactNode
}) {
    const element = useRef<HTMLSpanElement>(null)
    const [pixelWidth, setPixelWidth] = useState(0)
    const [preview, setPreview] = useState<{ key: string; url: string } | null>(null)
    const key = JSON.stringify([userId, file.id, file.updated_at, file.file_url, kind, kind === 'pdf' ? pixelWidth : 0])
    useEffect(() => {
        const target = element.current
        if (!target || kind !== 'pdf') return
        const measure = () => {
            const width = target.getBoundingClientRect().width
            if (width <= 0) return
            // Use at least 2x supersampling for thin staff lines, with bucketed sizes.
            setPixelWidth(Math.min(1536, Math.max(512, Math.ceil(width * Math.max(2, window.devicePixelRatio || 1) / 128) * 128)))
        }
        const resize = new ResizeObserver(measure)
        resize.observe(target)
        window.addEventListener('resize', measure)
        measure()
        return () => { resize.disconnect(); window.removeEventListener('resize', measure) }
    }, [kind])
    useEffect(() => {
        if (!element.current || (kind === 'pdf' && !pixelWidth)) return
        const abort = new AbortController()
        let objectUrl = ''
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) return
            observer.disconnect()
            schedulePreview(async () => {
                abort.signal.throwIfAborted()
                let thumbnail = kind === 'pdf' ? pdfThumbnails.get(key) : undefined
                if (thumbnail) {
                    const { data } = await api.get<MaterialFile>(`/resources/library/${file.id}/`, { signal: abort.signal })
                    if (data.updated_at !== file.updated_at || data.file_url !== file.file_url) return
                } else {
                    const blob = await fetchMaterialBlob(file, abort.signal)
                    thumbnail = kind === 'pdf' ? await makePdfThumbnail(blob, abort.signal, pixelWidth) ?? undefined : blob
                    if (kind === 'image' && thumbnail && !/^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(thumbnail.type)) return
                    if (kind === 'pdf' && thumbnail && !abort.signal.aborted) {
                        cacheThumbnail(key, thumbnail)
                    }
                }
                if (!thumbnail || abort.signal.aborted) return
                objectUrl = URL.createObjectURL(thumbnail)
                setPreview({ key, url: objectUrl })
            })
        })
        observer.observe(element.current)
        return () => {
            observer.disconnect()
            abort.abort()
            if (objectUrl) URL.revokeObjectURL(objectUrl)
        }
    }, [file, kind, key, pixelWidth])
    const ready = preview?.key === key
    return <span ref={element} className={`flex min-w-0 w-full items-center justify-center bg-gray-50 ${kind === 'pdf' ? (ready ? '' : 'aspect-[210/297]') : 'aspect-[4/3]'}`}>
        {preview && ready ? <img src={preview.url} alt="" draggable={false} decoding="async" onError={() => setPreview(null)}
            className={kind === 'pdf' ? 'block h-auto w-full max-w-full object-contain' : 'h-full w-full object-contain'} /> : fallback}
    </span>
}
