'use client'

import GestureInfo from '@/components/ui/gesture-info'

import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { LogOut, Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { MaterialFile } from '@/lib/materialManager'
import type { MaterialAudioControls } from './MaterialAudioPlayer'
import { fetchMaterialBlob } from './materialMedia'
import { useMaterialPdfGestures } from './useMaterialPdfGestures'

const imageMime: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', heic: 'image/heic', heif: 'image/heif',
}
export function isImageScore(file: MaterialFile) {
    const extension = file.file_url?.split(/[?#]/)[0].split('.').pop()?.toLowerCase() ?? ''
    return Boolean(file.file_url && imageMime[extension])
}

export function MaterialImageScore({ file, close, audioControls }: {
    file: MaterialFile; close: () => void; audioControls: RefObject<MaterialAudioControls | null>
}) {
    const t = useTranslations('Resources')
    const [url, setUrl] = useState('')
    const [error, setError] = useState(false)
    const [zoom, setZoom] = useState(1)
    const scroll = useRef<HTMLDivElement>(null)
    const changeZoom = (value: number) => setZoom(Math.max(0.5, Math.min(4, value)))
    const gestures = useMaterialPdfGestures(scroll, zoom, changeZoom, audioControls)
    useEffect(() => {
        const abort = new AbortController()
        let objectUrl = ''
        const extension = file.file_url?.split(/[?#]/)[0].split('.').pop()?.toLowerCase() ?? ''
        const type = imageMime[extension]
        if (!type) { setError(true); return }
        void fetchMaterialBlob(file, abort.signal).then(blob => {
            if (abort.signal.aborted) return
            // Only raster image types are accepted, never SVG or HTML.
            objectUrl = URL.createObjectURL(new Blob([blob], { type }))
            setUrl(objectUrl)
        }).catch(() => { if (!abort.signal.aborted) setError(true) })
        return () => { abort.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
    }, [file])
    return <div className="relative h-full w-full overflow-hidden bg-media-stage">
        <div ref={scroll} className="h-full w-full touch-pan-x touch-pan-y overflow-auto overscroll-none"
            onDoubleClick={gestures.doubleClick}>
            {error ? <p role="alert" className="p-5 text-media-stage-text">{t('imageScoreError')}</p>
                : url ? <div className="flex min-h-full min-w-full items-center justify-center" style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}>
                    <img src={url} alt={file.title} draggable={false} onError={() => setError(true)} className="h-full w-full object-contain" />
                </div> : <p role="status" className="p-5 text-media-stage-text">{t('loadingLibrary')}</p>}
        </div>
        <div className="absolute left-2 top-2 flex gap-1 rounded-lg bg-media-panel p-1 text-media-text [&_button]:h-12 [&_button]:w-12 [&_button]:text-media-control-text [&_button]:hover:bg-media-hover">
            <Button type="button" variant="ghost" size="icon" aria-label={t('closeWindow')} onClick={close}><LogOut className="size-5 -scale-x-100" /></Button>
            <Button type="button" variant="ghost" size="icon" aria-label={t('zoomOut')} onClick={() => changeZoom(zoom / 1.25)}><Minus className="size-5" /></Button>
            <Button type="button" variant="ghost" size="icon" aria-label={t('zoomIn')} onClick={() => changeZoom(zoom * 1.25)}><Plus className="size-5" /></Button>
            <GestureInfo gestures={['scoreJump','scoreToggle','zoom']}/>
        </div>
    </div>
}
