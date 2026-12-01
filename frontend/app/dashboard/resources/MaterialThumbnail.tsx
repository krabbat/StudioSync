'use client'

import { useEffect, useRef, useState } from 'react'
import api from '@/services/api'
import type { MaterialFile } from '@/lib/materialManager'
import { fetchMaterialBlob, loadMaterialPdf } from './materialMedia'

const pdfThumbnails = new Map<string, Blob>()
const previewSlots = Array.from({ length: 4 }, () => Promise.resolve())
let nextSlot = 0

function schedulePreview(render: () => Promise<void>) {
    const slot = nextSlot
    nextSlot = (nextSlot + 1) % previewSlots.length
    previewSlots[slot] = previewSlots[slot].then(render).catch(() => undefined)
}

async function makePdfThumbnail(blob: Blob, signal: AbortSignal) {
    const renderLifetime = new AbortController()
    const abort = () => renderLifetime.abort()
    signal.addEventListener('abort', abort, { once: true })
    try {
        signal.throwIfAborted()
        const pdf = await loadMaterialPdf(blob, renderLifetime.signal)
        const page = await pdf.getPage(1)
        const size = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: 420 / Math.max(size.width, size.height) })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        await page.render({ canvas, viewport }).promise
        return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.85))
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
    const [url, setUrl] = useState('')
    useEffect(() => {
        if (!element.current) return
        const abort = new AbortController()
        let objectUrl = ''
        const key = JSON.stringify([userId, file.id, file.updated_at, file.file_url])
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
                    thumbnail = kind === 'pdf' ? await makePdfThumbnail(blob, abort.signal) ?? undefined : blob
                    if (kind === 'image' && thumbnail && !/^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(thumbnail.type)) return
                    if (kind === 'pdf' && thumbnail && !abort.signal.aborted) {
                        if (pdfThumbnails.size >= 100) pdfThumbnails.delete(pdfThumbnails.keys().next().value!)
                        pdfThumbnails.set(key, thumbnail)
                    }
                }
                if (!thumbnail || abort.signal.aborted) return
                objectUrl = URL.createObjectURL(thumbnail)
                setUrl(objectUrl)
            })
        })
        observer.observe(element.current)
        return () => {
            observer.disconnect()
            abort.abort()
            if (objectUrl) URL.revokeObjectURL(objectUrl)
        }
    }, [file, kind, userId])
    return <span ref={element} className="flex aspect-[4/3] w-full items-center justify-center bg-gray-50">
        {url ? <img src={url} alt="" draggable={false} onError={() => setUrl('')} className="h-full w-full object-contain" /> : fallback}
    </span>
}
