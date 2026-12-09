'use client'

import GestureInfo from '@/components/ui/gesture-info'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { ChevronLeft, ChevronRight, Minus, Plus, LogOut, Maximize, Minimize, SlidersHorizontal, X } from 'lucide-react'
import type { MaterialFile } from '@/lib/materialManager'
import { fetchMaterialBlob, loadMaterialPdf } from './materialMedia'
import { useMaterialPdfMarks } from './MaterialPdfMarks'
import { Button } from '@/components/ui/button'
import { useMaterialSurface } from './useMaterialSurface'
import { useMaterialPdfGestures } from './useMaterialPdfGestures'
import type { MaterialAudioControls } from './MaterialAudioPlayer'
import { createPdfPageCache, createPdfRenderQueue } from '@/lib/materialPdfPageCache.mjs'

type Dimensions = { width: number; height: number }
type Anchor = { page: number; fraction: number }

type PageCache = ReturnType<typeof createPdfPageCache>
type RenderQueue = ReturnType<typeof createPdfRenderQueue>

function PdfSheet({ pdf, page, size, scroll, overlay, cache, schedule }: {
    pdf: PDFDocumentProxy; page: number; size: Dimensions
    scroll: RefObject<HTMLDivElement | null>; overlay: ReactNode
    cache: PageCache; schedule: RenderQueue
}) {
    const t = useTranslations('Resources')
    const host = useRef<HTMLDivElement>(null)
    const [near, setNear] = useState(page === 1)
    const [preview, setPreview] = useState<{ key: string; url: string } | null>(null)
    const [error, setError] = useState(false)
    // Keep an expanded window around the reader. Off-screen pages release
    // leases, but their rendered images remain in the document cache.
    useEffect(() => {
        const element = host.current
        if (!element || !scroll.current) return
        const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
            root: scroll.current, rootMargin: '2200px 0px', threshold: 0,
        })
        observer.observe(element)
        return () => observer.disconnect()
    }, [scroll])
    const ratio = Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1,
        4096 / Math.max(1, size.width, size.height))
    const width = Math.max(1, Math.floor(size.width * ratio))
    const height = Math.max(1, Math.floor(size.height * ratio))
    const key = page + ':' + width + ':' + height
    useLayoutEffect(() => {
        if (!near || !size.width || !size.height) return
        let active = true
        let task: RenderTask | undefined
        let lease = cache.get(key)
        if (lease) {
            setPreview({ key, url: lease.url })
            setError(false)
        } else {
            setPreview(null)
            setError(false)
            void schedule(async () => {
                if (!active) return
                const sheet = await pdf.getPage(page)
                if (!active) return
                // The canvas is temporary and never part of the scroll tree.
                // WebKit can scroll the completed page as a normal image.
                const canvas = document.createElement('canvas')
                try {
                    const viewport = sheet.getViewport({ scale: size.width / sheet.getViewport({ scale: 1 }).width })
                    canvas.width = width
                    canvas.height = height
                    task = sheet.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] })
                    await task.promise
                    if (!active) return
                    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
                    if (!active) return
                    if (!blob) throw Error('PDF image')
                    lease = cache.put(key, blob)
                    setPreview({ key, url: lease.url })
                    setError(false)
                } finally {
                    canvas.width = canvas.height = 0
                }
            }, () => !active).catch(() => { if (active) setError(true) })
        }
        return () => {
            active = false
            task?.cancel()
            lease?.release()
        }
    }, [pdf, page, near, key, size.width, size.height, width, height, ratio, cache, schedule])

    return <div ref={host} data-pdf-page={page} className="relative mx-auto shrink-0 bg-white" style={size}>
        {near && preview?.key === key && <img src={preview.url} alt={t('pdfPage', { page })} draggable={false}
            className="pointer-events-none block h-full w-full max-w-none select-none bg-white" />}
        {error && <p role="alert" className="absolute left-2 top-2 bg-media-panel p-2 text-media-error">{t('pdfOpenError')}</p>}
        {overlay}
    </div>
}

export function MaterialPdfViewer({ file, close, embedded = false, beforeCloseRef, audioControls }: {
    file: MaterialFile; close: () => void; embedded?: boolean
    beforeCloseRef?: RefObject<(() => Promise<boolean>) | null>
    audioControls?: RefObject<MaterialAudioControls | null>
}) {
    const t = useTranslations('Resources')
    const dialog = useRef<HTMLDialogElement>(null)
    const fullscreen = useRef<HTMLDivElement>(null)
    const immersive = useMaterialSurface(dialog, fullscreen, !embedded)
    const scroll = useRef<HTMLDivElement>(null)
    const anchor = useRef<Anchor>({ page: 1, fraction: 0 })
    const fingerCount = useRef(0)
    const lastScroll = useRef(-Infinity)
    const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const [pageCache] = useState(() => createPdfPageCache({
        createUrl: (blob: Blob) => URL.createObjectURL(blob),
        revokeUrl: (url: string) => URL.revokeObjectURL(url),
    }))
    const [renderQueue] = useState(() => createPdfRenderQueue())
    useEffect(() => () => pageCache.clear(), [pageCache])
    const scrollBusy = () => fingerCount.current > 0 || performance.now() - lastScroll.current < 250
    const [pdf, setPdf] = useState<PDFDocumentProxy>()
    const [dimensions, setDimensions] = useState<Dimensions[]>([])
    const [error, setError] = useState(false)
    const [page, setPage] = useState(1)
    const [fit, setFit] = useState<'width' | 'height'>('width')
    const [zoom, setZoom] = useState(1)
    const [tools, setTools] = useState(false)
    const [bounds, setBounds] = useState<Dimensions>({ width: 0, height: 0 })
    const marks = useMaterialPdfMarks(file)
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

    useEffect(() => {
        const element = scroll.current
        if (!element) return
        const trackTouch = (event: TouchEvent) => {
            fingerCount.current = event.touches.length
            // Include the start of inertial scrolling after releasing the finger.
            lastScroll.current = performance.now()
        }
        const cancelTouch = () => {
            fingerCount.current = 0
            lastScroll.current = performance.now()
        }
        element.addEventListener('touchstart', trackTouch, { passive: true })
        element.addEventListener('touchend', trackTouch, { passive: true })
        element.addEventListener('touchcancel', cancelTouch, { passive: true })
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect
            if (width > 0 && height > 0) setBounds(previous =>
                previous.width === width && previous.height === height ? previous : { width, height })
        })
        observer.observe(element)
        return () => {
            observer.disconnect()
            element.removeEventListener('touchstart', trackTouch)
            element.removeEventListener('touchend', trackTouch)
            element.removeEventListener('touchcancel', cancelTouch)
            if (scrollTimer.current !== null) clearTimeout(scrollTimer.current)
            scrollTimer.current = null
        }
    }, [])

    useEffect(() => {
        const abort = new AbortController()
        let dimensionTimer: ReturnType<typeof setTimeout> | undefined
        let pendingDimensions: Dimensions[] | undefined
        const publishDimensions = () => {
            if (abort.signal.aborted || !pendingDimensions) return
            if (scrollBusy()) {
                dimensionTimer = setTimeout(publishDimensions, 250)
                return
            }
            setDimensions(pendingDimensions)
            pendingDimensions = undefined
            dimensionTimer = undefined
        }
        void (async () => {
            const blob = await fetchMaterialBlob(file, abort.signal)
            const document = await loadMaterialPdf(blob, abort.signal)
            const first = (await document.getPage(1)).getViewport({ scale: 1 })
            if (abort.signal.aborted) return
            const sizes = Array.from({ length: document.numPages }, () => ({ width: first.width, height: first.height }))
            setDimensions(sizes.slice())
            setPdf(document)
            // Measure actual sizes in bounded batches; every page has a stable placeholder from the start.
            for (let offset = 1; offset < sizes.length; offset += 12) {
                const batch = await Promise.all(sizes.slice(offset, offset + 12).map(async (fallback, index) => {
                    try {
                        const viewport = (await document.getPage(offset + index + 1)).getViewport({ scale: 1 })
                        return { width: viewport.width, height: viewport.height }
                    } catch { return fallback }
                }))
                if (abort.signal.aborted) return
                let changed = false
                batch.forEach((size, index) => {
                    const old = sizes[offset + index]
                    if (old.width !== size.width || old.height !== size.height) changed = true
                    sizes[offset + index] = size
                })
                if (changed) {
                    pendingDimensions = sizes.slice()
                }
            }
            // Publish the measured sizes once, rather than repeatedly changing
            // scroll geometry while reading a multi-page score.
            if (pendingDimensions) publishDimensions()
        })().catch(() => { if (!abort.signal.aborted) setError(true) })
        return () => {
            abort.abort()
            if (dimensionTimer !== undefined) clearTimeout(dimensionTimer)
        }
    }, [file])

    const pageElement = (number: number) =>
        scroll.current?.querySelector<HTMLDivElement>(`[data-pdf-page="${number}"]`)
    const updatePage = () => {
        const root = scroll.current
        if (!root || !root.clientHeight || !dimensions.length) return
        let low = 1, high = dimensions.length
        const top = root.scrollTop
        if (top > 0 && top + root.clientHeight >= root.scrollHeight - 2) low = high
        while (low < high) {
            const mid = Math.floor((low + high) / 2)
            const element = pageElement(mid)
            if (element && element.offsetTop + element.offsetHeight <= top + 2) low = mid + 1
            else high = mid
        }
        const element = pageElement(low)
        if (!element) return
        anchor.current = { page: low, fraction: Math.max(0, Math.min(1, (top - element.offsetTop) / Math.max(1, element.offsetHeight))) }
        setPage(low)
    }
    const onScroll = () => {
        lastScroll.current = performance.now()
        // No layout reads, React state updates or scrollTop writes per frame.
        // The native scroller owns the entire swipe and its momentum.
        if (scrollTimer.current !== null) clearTimeout(scrollTimer.current)
        scrollTimer.current = setTimeout(() => {
            scrollTimer.current = null
            updatePage()
        }, 200)
    }
    const previousLayout = useRef({ bounds, fit, zoom })
    // Background page measurements must never interrupt native scrolling.
    // Explicit zoom/fit changes still preserve the reading anchor; a viewport
    // resize may restore it only when no finger or momentum scroll is active.
    useLayoutEffect(() => {
        const previous = previousLayout.current
        previousLayout.current = { bounds, fit, zoom }
        const explicitChange = previous.fit !== fit || previous.zoom !== zoom
        if (!explicitChange && scrollBusy()) return
        const root = scroll.current
        const saved = anchor.current
        const element = root?.querySelector<HTMLDivElement>(`[data-pdf-page="${saved.page}"]`)
        if (root && root.clientHeight && element) {
            const next = element.offsetTop + saved.fraction * element.offsetHeight
            // Even writing the existing scrollTop can stop WebKit momentum.
            if (Math.abs(root.scrollTop - next) > 1) root.scrollTop = next
        }
    }, [dimensions, bounds, fit, zoom])

    const goToPage = (number: number) => {
        const next = Math.min(pdf?.numPages ?? 1, Math.max(1, number))
        const element = pageElement(next)
        if (!scroll.current || !element) return
        anchor.current = { page: next, fraction: 0 }
        scroll.current.scrollTo({ top: element.offsetTop, behavior: 'instant' })
        setPage(next)
    }
    const changePage = (delta: number) => {
        updatePage()
        goToPage(anchor.current.page + delta)
    }
    const changeZoom = (value: number) => {
        updatePage()
        setZoom(Math.max(0.5, Math.min(4, value)))
    }
    const changeFit = (value: 'width' | 'height') => {
        updatePage()
        setFit(value)
        setZoom(1)
    }
    const gestures = useMaterialPdfGestures(scroll, zoom, changeZoom, audioControls, marks.drawingActive)
    const content = <div ref={fullscreen} className="relative h-full w-full overflow-hidden overscroll-none bg-media-stage">
        <div ref={scroll} tabIndex={0}
            onScroll={onScroll}
            onKeyDown={event => {
                if (event.target !== event.currentTarget) return
                if (event.key === 'ArrowLeft' || event.key === 'PageUp') { event.preventDefault(); changePage(-1) }
                if (event.key === 'ArrowRight' || event.key === 'PageDown') { event.preventDefault(); changePage(1) }
            }}
            className="relative h-full min-h-0 w-full overflow-auto overscroll-contain outline-none [overflow-anchor:none]"
            style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch' }}
            onDoubleClick={gestures.doubleClick}
            onClick={event => {
                if (tools && !marks.drawingActive && !(event.target instanceof Element && event.target.closest('form,input,button,select'))) setTools(false)
            }}>
            {error ? <p role="alert" className="p-5 text-media-stage-text">{t('pdfOpenError')}</p>
                : pdf && bounds.width > 0 && bounds.height > 0
                    ? <div className="flex w-max min-w-full flex-col gap-2">
                        {dimensions.map((base, index) => {
                            const scale = zoom * (fit === 'width' ? bounds.width / base.width
                                : Math.min(bounds.height / base.height, bounds.width / base.width))
                            return <PdfSheet key={index + 1} pdf={pdf} page={index + 1} scroll={scroll}
                                size={{ width: base.width * scale, height: base.height * scale }}
                                cache={pageCache} schedule={renderQueue} overlay={marks.overlay(index + 1)} />
                        })}
                    </div>
                    : <span role="status" className="absolute left-4 top-4 text-media-stage-text">{t('loadingLibrary')}</span>}
        </div>
        <div className="absolute left-2 top-2 flex items-center gap-1 rounded-lg bg-media-panel p-1 text-media-text [&_button]:h-12 [&_button]:w-12 [&_button]:text-media-control-text [&_button]:hover:bg-media-hover [&_button]:hover:text-media-control-text">
            <Button variant="ghost" size="icon" aria-label={t('closeWindow')} onClick={() => void closeViewer()}><LogOut className="size-5 -scale-x-100" /></Button>
            <Button variant="ghost" size="icon" aria-label={t('pdfTools')} aria-expanded={tools} onClick={() => { if (tools) marks.hideTools(); setTools(!tools) }}>
                {tools ? <X className="size-5" /> : <SlidersHorizontal className="size-5" />}
            </Button>
            <GestureInfo gestures={audioControls?['scoreJump','scoreToggle','zoom']:['zoom']}/>
            {!embedded && immersive.available && <Button variant="ghost" size="icon"
                aria-label={t(immersive.fullscreen ? 'exitFullscreen' : 'enterFullscreen')}
                title={t(immersive.fullscreen ? 'exitFullscreen' : 'enterFullscreen')} onClick={immersive.toggleFullscreen}>
                {immersive.fullscreen ? <Minimize className="size-6" /> : <Maximize className="size-6" />}
            </Button>}
        </div>
        {tools && <div className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 flex w-max max-w-[98%] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-design-control border border-media-border bg-media-panel p-2 text-media-text shadow-design-raised [&_button]:min-h-12 [&_button]:text-base [&_button]:text-media-control-text [&_button]:hover:bg-media-hover [&_button]:hover:text-media-control-text [&_button]:bg-media-control [&_select]:min-h-10">
            <Button variant="ghost" size="icon" aria-label={t('previousPage')} disabled={page === 1} onClick={() => changePage(-1)}><ChevronLeft className="size-5" /></Button>
            <select aria-label={t('pdfPage', { page })} className="rounded border border-media-border bg-media-control p-2 text-media-text" value={page} onChange={event => goToPage(Number(event.target.value))}>
                {Array.from({ length: pdf?.numPages ?? 1 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1} / {pdf?.numPages ?? 1}</option>)}
            </select>
            <Button variant="ghost" size="icon" aria-label={t('nextPage')} disabled={page >= (pdf?.numPages ?? 1)} onClick={() => changePage(1)}><ChevronRight className="size-5" /></Button>
            <Button variant="ghost" onClick={() => changeFit('width')}>{t('fitWidth')}</Button>
            <Button variant="ghost" onClick={() => changeFit('height')}>{t('fitPage')}</Button>
            <Button variant="ghost" size="icon" aria-label={t('zoomOut')} onClick={() => changeZoom(zoom / 1.25)}><Minus className="size-5" /></Button>
            <Button variant="ghost" size="icon" aria-label={t('zoomIn')} onClick={() => changeZoom(zoom * 1.25)}><Plus className="size-5" /></Button>
            {marks.controls}
        </div>}
    </div>
    if (embedded) return content
    return <dialog ref={dialog} aria-label={file.title}
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden overscroll-none border-0 bg-media-stage p-0 text-media-stage-text backdrop:bg-media-stage"
        onCancel={event => { event.preventDefault(); void closeViewer() }}
        onKeyDown={event => {
            if (event.key === 'Escape') { event.preventDefault(); void closeViewer() }
        }}>
        {content}
    </dialog>
}
