'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { ChevronLeft, ChevronRight, Minus, Plus, LogOut, Maximize, Minimize, SlidersHorizontal, X } from 'lucide-react'
import type { MaterialFile } from '@/lib/materialManager'
import { fetchMaterialBlob, loadMaterialPdf } from './materialMedia'
import { useMaterialPdfMarks } from './MaterialPdfMarks'
import { Button } from '@/components/ui/button'
import { useMaterialSurface } from './useMaterialSurface'

export function MaterialPdfViewer({ file, close, embedded = false, beforeCloseRef }: {
    file: MaterialFile; close: () => void; embedded?: boolean
    beforeCloseRef?: React.RefObject<(() => Promise<boolean>) | null>
}) {
    const t = useTranslations('Resources')
    const dialog = useRef<HTMLDialogElement>(null)
    const fullscreen = useRef<HTMLDivElement>(null)
    const immersive = useMaterialSurface(dialog, fullscreen, !embedded)
    const scroll = useRef<HTMLDivElement>(null)
    const canvas = useRef<HTMLCanvasElement>(null)
    const render = useRef<RenderTask | null>(null)
    const touch = useRef<{ x: number; y: number; distance: number; zoom: number } | null>(null)
    const [pdf, setPdf] = useState<PDFDocumentProxy>()
    const [error, setError] = useState(false)
    const [rendering, setRendering] = useState(true)
    const [page, setPage] = useState(1)
    const [fit, setFit] = useState<'width' | 'height'>('width')
    const [zoom, setZoom] = useState(1)
    const [tools, setTools] = useState(false)
    const [pageSize, setPageSize] = useState({ width: 0, height: 0 })
    const marks = useMaterialPdfMarks(file, page)
    const { save } = marks
    const closeViewer = async () => {
        if (await save() || window.confirm(t('pdfCloseUnsaved'))) close()
        else setTools(true)
    }
    useEffect(() => {
        if (!beforeCloseRef) return
        beforeCloseRef.current = async () => {
            if (await save() || window.confirm(t('pdfCloseUnsaved'))) return true
            setTools(true)
            return false
        }
        return () => { beforeCloseRef.current = null }
    }, [beforeCloseRef, save, t])
    const [bounds, setBounds] = useState({ width: 0, height: 0 })

    useEffect(() => {
         const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect
            setBounds({ width, height })
        })
        observer.observe(scroll.current!)
        return () => {
            observer.disconnect()
        }
    }, [embedded])

    useEffect(() => {
        const abort = new AbortController()
        void fetchMaterialBlob(file, abort.signal)
            .then(blob => loadMaterialPdf(blob, abort.signal))
            .then(document => { if (!abort.signal.aborted) setPdf(document) })
            .catch(() => { if (!abort.signal.aborted) setError(true) })
        return () => abort.abort()
    }, [file])

    useEffect(() => {
        if (!pdf || !bounds.width || !bounds.height) return
        let active = true
        void (async () => {
            const sheet = await pdf.getPage(page)
            if (!active || !canvas.current) return
            const element = canvas.current
            const base = sheet.getViewport({ scale: 1 })
            const viewport = sheet.getViewport({
                scale: zoom * (fit === 'width' ? bounds.width / base.width
                    : Math.min(bounds.height / base.height, bounds.width / base.width)),
            })
            const ratio = Math.min(window.devicePixelRatio || 1, 4096 / Math.max(viewport.width, viewport.height))
            setPageSize({ width: viewport.width, height: viewport.height })
            element.width = Math.max(1, Math.floor(viewport.width * ratio))
            element.height = Math.max(1, Math.floor(viewport.height * ratio))
            const task = sheet.render({ canvas: element, viewport, transform: [ratio, 0, 0, ratio, 0, 0] })
            render.current = task
            await task.promise
            if (active) setRendering(false)
        })().catch(() => { if (active) setError(true) })
        return () => { active = false; render.current?.cancel(); render.current = null }
    }, [bounds, fit, page, pdf, zoom])

    const changePage = (delta: number) => {
        const next = Math.min(pdf?.numPages ?? 1, Math.max(1, page + delta))
        if (next === page) return
        scroll.current?.scrollTo(0, 0)
        setPage(next)
    }
    const changeZoom = (value: number) => setZoom(Math.max(0.5, Math.min(4, value)))
    const content = <div ref={fullscreen} className="relative h-full w-full overflow-hidden overscroll-none bg-neutral-900">
        <div ref={scroll} tabIndex={0}
            onKeyDown={event => {
                if (event.key === 'ArrowLeft' || event.key === 'PageUp') { event.preventDefault(); changePage(-1) }
                if (event.key === 'ArrowRight' || event.key === 'PageDown') { event.preventDefault(); changePage(1) }
            }}
            className="h-full w-full touch-pan-x touch-pan-y overflow-auto overscroll-contain outline-none"
            onClick={() => { if (tools && !marks.drawingActive) setTools(false) }}
            onTouchStart={event => {
                const [first, second] = Array.from(event.touches)
                touch.current = {
                    x: first.clientX, y: first.clientY, zoom,
                    distance: second ? Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY) : 0,
                }
            }}
            onTouchMove={event => {
                const start = touch.current
                const [first, second] = Array.from(event.touches)
                if (start?.distance && second) {
                    changeZoom(start.zoom * Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY) / start.distance)
                }
            }}
            onTouchCancel={() => { touch.current = null }}
            onTouchEnd={event => {
                const start = touch.current
                touch.current = null
                if (!start || start.distance || zoom > 1 || event.touches.length) return
                const end = event.changedTouches[0]
                const dx = end.clientX - start.x
                if (Math.abs(dx) > 65 && Math.abs(dx) > 2 * Math.abs(end.clientY - start.y)) changePage(dx > 0 ? -1 : 1)
            }}>
            {error ? <p role="alert" className="p-5">{t('pdfOpenError')}</p>
                : <div className="relative mx-auto" style={pageSize}>
                    <canvas ref={canvas} className="block h-full w-full max-w-none bg-white" aria-label={t('pdfPage', { page })} />
                    {marks.overlay}
                </div>}
            {rendering && !error && <span role="status" className="absolute left-4 top-4">{t('loadingLibrary')}</span>}
        </div>
        <div className="absolute right-2 top-2 flex items-center gap-1 rounded-lg bg-slate-800 p-1 text-white [&_button]:h-12 [&_button]:w-12 [&_button]:text-white [&_button]:hover:bg-slate-600 [&_button]:hover:text-white">
            <Button variant="ghost" size="icon" aria-label={t('pdfTools')} aria-expanded={tools} onClick={() => { if (tools) marks.hideTools(); setTools(!tools) }}>
                {tools ? <X className="size-5" /> : <SlidersHorizontal className="size-5" />}
            </Button>
            {!embedded && immersive.available && <Button variant="ghost" size="icon"
                aria-label={t(immersive.fullscreen ? 'exitFullscreen' : 'enterFullscreen')}
                title={t(immersive.fullscreen ? 'exitFullscreen' : 'enterFullscreen')} onClick={immersive.toggleFullscreen}>
                {immersive.fullscreen ? <Minimize className="size-6" /> : <Maximize className="size-6" />}
            </Button>}
            <Button variant="ghost" size="icon" aria-label={t('closeWindow')} onClick={() => void closeViewer()}><LogOut className="size-5" /></Button>
        </div>
        {tools && <div className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 flex w-max max-w-[98%] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-500 bg-slate-800 p-2 text-white shadow-xl [&_button]:min-h-12 [&_button]:text-base [&_button]:text-white [&_button]:hover:bg-slate-600 [&_button]:hover:text-white [&_button]:bg-slate-700 [&_select]:min-h-10">
            <Button variant="ghost" size="icon" aria-label={t('previousPage')} disabled={page === 1} onClick={() => changePage(-1)}><ChevronLeft className="size-5" /></Button>
            <span className="px-2 text-base tabular-nums">{page} / {pdf?.numPages ?? '–'}</span>
            <Button variant="ghost" size="icon" aria-label={t('nextPage')} disabled={page >= (pdf?.numPages ?? 1)} onClick={() => changePage(1)}><ChevronRight className="size-5" /></Button>
            <Button variant="ghost" onClick={() => { setFit('width'); setZoom(1) }}>{t('fitWidth')}</Button>
            <Button variant="ghost" onClick={() => { setFit('height'); setZoom(1) }}>{t('fitPage')}</Button>
            <Button variant="ghost" size="icon" aria-label={t('zoomOut')} onClick={() => changeZoom(zoom / 1.25)}><Minus className="size-5" /></Button>
            <Button variant="ghost" size="icon" aria-label={t('zoomIn')} onClick={() => changeZoom(zoom * 1.25)}><Plus className="size-5" /></Button>
            {marks.controls}
        </div>}
        </div>
    if (embedded) return content
    return <dialog ref={dialog} aria-label={file.title}
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden overscroll-none border-0 bg-neutral-900 p-0 text-white backdrop:bg-neutral-900"
        onCancel={event => { event.preventDefault(); void closeViewer() }}
        onKeyDown={event => {
            if (event.key === 'Escape') { event.preventDefault(); void closeViewer() }
        }}>
        {content}
    </dialog>
}
