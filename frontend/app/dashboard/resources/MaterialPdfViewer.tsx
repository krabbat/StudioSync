'use client'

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

type Dimensions = { width: number; height: number }
type Anchor = { page: number; fraction: number }

function PdfSheet({ pdf, page, size, scroll, overlay }: {
    pdf: PDFDocumentProxy; page: number; size: Dimensions
    scroll: RefObject<HTMLDivElement | null>; overlay: ReactNode
}) {
    const t = useTranslations('Resources')
    const host = useRef<HTMLDivElement>(null)
    const canvas = useRef<HTMLCanvasElement>(null)
    const [near, setNear] = useState(page === 1)
    const [error, setError] = useState(false)
    useEffect(() => {
        const element = host.current
        if (!element || !scroll.current) return
        const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
            root: scroll.current, rootMargin: '600px 0px', threshold: 0,
        })
        observer.observe(element)
        return () => observer.disconnect()
    }, [scroll])
    useEffect(() => {
        if (!near || !size.width || !size.height) return
        let active = true
        let task: RenderTask | undefined
        void (async () => {
            const sheet = await pdf.getPage(page)
            if (!active || !canvas.current) return
            const element = canvas.current
            const viewport = sheet.getViewport({ scale: size.width / sheet.getViewport({ scale: 1 }).width })
            const ratio = Math.min(window.devicePixelRatio || 1, 4096 / Math.max(viewport.width, viewport.height))
            element.width = Math.max(1, Math.floor(viewport.width * ratio))
            element.height = Math.max(1, Math.floor(viewport.height * ratio))
            task = sheet.render({ canvas: element, viewport, transform: [ratio, 0, 0, ratio, 0, 0] })
            await task.promise
            if (active) setError(false)
        })().catch(() => { if (active) setError(true) })
        return () => { active = false; task?.cancel() }
    }, [pdf, page, near, size.width, size.height])

    return <div ref={host} data-pdf-page={page} className="relative mx-auto shrink-0 bg-white" style={size}>
        {near && <canvas ref={canvas} className="block h-full w-full max-w-none bg-white" aria-label={t('pdfPage', { page })} />}
        {error && <p role="alert" className="absolute left-2 top-2 bg-white p-2 text-red-700">{t('pdfOpenError')}</p>}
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
    const scrollFrame = useRef(0)
    const scrollBusy = () => fingerCount.current > 0 || performance.now() - lastScroll.current < 180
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
            cancelAnimationFrame(scrollFrame.current)
            scrollFrame.current = 0
        }
    }, [])

    useEffect(() => {
        const abort = new AbortController()
        let dimensionTimer: ReturnType<typeof setTimeout> | undefined
        let pendingDimensions: Dimensions[] | undefined
        const publishDimensions = () => {
            if (abort.signal.aborted || !pendingDimensions) return
            if (scrollBusy()) {
                dimensionTimer = setTimeout(publishDimensions, 180)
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
                    if (dimensionTimer === undefined) publishDimensions()
                }
            }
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
        if (scrollFrame.current) return
        scrollFrame.current = requestAnimationFrame(() => {
            scrollFrame.current = 0
            updatePage()
        })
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
    const changePage = (delta: number) => goToPage(page + delta)
    const changeZoom = (value: number) => setZoom(Math.max(0.5, Math.min(4, value)))
    const gestures = useMaterialPdfGestures(scroll, zoom, changeZoom, audioControls, marks.drawingActive)
    const content = <div ref={fullscreen} className="relative h-full w-full overflow-hidden overscroll-none bg-neutral-900">
        <div ref={scroll} tabIndex={0}
            onScroll={onScroll}
            onKeyDown={event => {
                if (event.target !== event.currentTarget) return
                if (event.key === 'ArrowLeft' || event.key === 'PageUp') { event.preventDefault(); changePage(-1) }
                if (event.key === 'ArrowRight' || event.key === 'PageDown') { event.preventDefault(); changePage(1) }
            }}
            className="relative h-full w-full touch-pan-x touch-pan-y overflow-auto overscroll-none outline-none [overflow-anchor:none]"
            onDoubleClick={gestures.doubleClick}
            onClick={event => {
                if (tools && !marks.drawingActive && !(event.target instanceof Element && event.target.closest('form,input,button,select'))) setTools(false)
            }}>
            {error ? <p role="alert" className="p-5 text-white">{t('pdfOpenError')}</p>
                : pdf && bounds.width > 0 && bounds.height > 0
                    ? <div className="flex w-max min-w-full flex-col gap-2">
                        {dimensions.map((base, index) => {
                            const scale = zoom * (fit === 'width' ? bounds.width / base.width
                                : Math.min(bounds.height / base.height, bounds.width / base.width))
                            return <PdfSheet key={index + 1} pdf={pdf} page={index + 1} scroll={scroll}
                                size={{ width: base.width * scale, height: base.height * scale }}
                                overlay={marks.overlay(index + 1)} />
                        })}
                    </div>
                    : <span role="status" className="absolute left-4 top-4 text-white">{t('loadingLibrary')}</span>}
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
            <select aria-label={t('pdfPage', { page })} className="rounded border border-slate-500 bg-slate-700 p-2 text-white" value={page} onChange={event => goToPage(Number(event.target.value))}>
                {Array.from({ length: pdf?.numPages ?? 1 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1} / {pdf?.numPages ?? 1}</option>)}
            </select>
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
