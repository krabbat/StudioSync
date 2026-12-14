'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { loadMaterialPdf } from '@/app/dashboard/resources/materialMedia'
import type { RenderTask } from 'pdfjs-dist'
import { useTranslations } from 'next-intl'
import { Trash2, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

export type SignatureRole = 'customer' | 'teacher'
export type SignatureBox = { left: number; top: number; width: number; height: number }
export type SignatureBoxes = Record<SignatureRole, SignatureBox>
export type Signatures = Record<SignatureRole, string>
export type DocumentFiles = Record<'contract' | 'withdrawal' | 'terms', File>

export function pdfFile(base64: string, name: string) {
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new File([bytes], name, { type: 'application/pdf' })
}

export function downloadContractFile(file: File) {
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = file.name
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

async function renderPages(file: File, signal: AbortSignal, scale = 1.65) {
    const pdf = await loadMaterialPdf(file, signal)
    const result: {url: string; ratio: number}[] = []
    let task: RenderTask | undefined
    const cancel = () => task?.cancel()
    signal.addEventListener('abort', cancel, {once: true})
    try {
        if (pdf.numPages > 60) throw new Error('Too many pages')
        for (let i = 1; i <= pdf.numPages; i++) {
            signal.throwIfAborted()
            const page = await pdf.getPage(i)
            signal.throwIfAborted()
            const viewport = page.getViewport({scale})
            const canvas = document.createElement('canvas')
            canvas.width = Math.ceil(viewport.width)
            canvas.height = Math.ceil(viewport.height)
            try {
                task = page.render({canvas, viewport})
                await task.promise
                signal.throwIfAborted()
                const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
                signal.throwIfAborted()
                if (!blob) throw new Error('PDF image')
                result.push({url: URL.createObjectURL(blob), ratio: viewport.width / viewport.height})
            } finally {
                task = undefined
                canvas.width = canvas.height = 0
                page.cleanup()
            }
        }
        return result
    } catch (error) {
        result.forEach(page => URL.revokeObjectURL(page.url))
        throw error
    } finally {
        signal.removeEventListener('abort', cancel)
        await pdf.destroy().catch(() => undefined)
    }
}

type StrokeSnapshot = {pixels: ImageData; value: string}

function SignaturePad({box, value, onChange, label, disabled}: {
    box: SignatureBox
    value: string
    onChange: (value: string) => void
    label: string
    disabled: boolean
}) {
    const canvas = useRef<HTMLCanvasElement>(null)
    const active = useRef<number | null>(null)
    const activeType = useRef('')
    const penUsed = useRef(false)
    const pending = useRef<StrokeSnapshot | null>(null)
    const history = useRef<StrokeSnapshot[]>([])
    const [undoCount, setUndoCount] = useState(0)
    const lastEmitted = useRef<string | null>(null)
    const ready = useRef(!value)
    const t = useTranslations('ContractDocuments')
    const width = 1000, height = Math.round(width * box.height / box.width * (841.89 / 595.28))

    useEffect(() => {
        const c = canvas.current
        const context = c?.getContext('2d')
        if (!c || !context || active.current !== null || lastEmitted.current === value) return
        ready.current = !value
        context.clearRect(0, 0, c.width, c.height)
        let current = true
        if (value) {
            const image = new Image()
            image.onload = () => {
                if (current && active.current === null) {
                    context.drawImage(image, 0, 0, c.width, c.height)
                    ready.current = true
                }
            }
            image.onerror = () => { if (current) ready.current = true }
            image.src = value
        }
        return () => { current = false }
    }, [value])

    useEffect(() => {
        const c = canvas.current
        if (!c) return
        // Safari's native touch/selection gestures must never compete with ink.
        // The rest of the PDF remains scrollable.
        const prevent = (event: TouchEvent) => { if (event.cancelable) event.preventDefault() }
        c.addEventListener('touchstart', prevent, {passive: false})
        c.addEventListener('touchmove', prevent, {passive: false})
        return () => {
            c.removeEventListener('touchstart', prevent)
            c.removeEventListener('touchmove', prevent)
        }
    }, [])

    function emit(data: string) {
        lastEmitted.current = data
        onChange(data)
    }

    function point(c: HTMLCanvasElement, event: {clientX: number; clientY: number}) {
        const rect = c.getBoundingClientRect()
        return {x: (event.clientX - rect.left) / rect.width * width, y: (event.clientY - rect.top) / rect.height * height}
    }

    function down(event: PointerEvent<HTMLCanvasElement>) {
        event.preventDefault()
        event.stopPropagation()
        if (disabled || !ready.current || (event.pointerType === 'mouse' && event.button !== 0)) return
        if (event.pointerType === 'touch' && penUsed.current) return
        const c = event.currentTarget, ctx = c.getContext('2d')
        if (!ctx) return
        // A Pencil can start while a palm/finger pointer is already down.
        // Give the pen precedence, without committing accidental palm ink.
        if (active.current !== null) {
            if (event.pointerType !== 'pen' || activeType.current !== 'touch') return
            const previous = active.current
            active.current = null
            if (pending.current) ctx.putImageData(pending.current.pixels, 0, 0)
            pending.current = null
            if (c.hasPointerCapture(previous)) c.releasePointerCapture(previous)
        }
        if (event.pointerType === 'pen') penUsed.current = true
        pending.current = {pixels: ctx.getImageData(0, 0, width, height), value: lastEmitted.current ?? value}
        active.current = event.pointerId
        activeType.current = event.pointerType
        try { c.setPointerCapture(event.pointerId) } catch { /* pointer may already have ended */ }
        const p = point(c, event)
        ctx.strokeStyle = '#172332'
        ctx.lineWidth = 4
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(p.x + .01, p.y + .01)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
    }

    function draw(c: HTMLCanvasElement, event: {clientX: number; clientY: number}) {
        const ctx = c.getContext('2d')
        if (!ctx) return
        const p = point(c, event)
        ctx.lineTo(p.x, p.y)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
    }

    function move(event: PointerEvent<HTMLCanvasElement>) {
        event.preventDefault()
        event.stopPropagation()
        if (active.current !== event.pointerId) return
        const samples = event.nativeEvent.getCoalescedEvents?.()
        for (const sample of samples?.length ? samples : [event]) draw(event.currentTarget, sample)
    }

    function finish(event: PointerEvent<HTMLCanvasElement>, finalPoint = false) {
        if (active.current !== event.pointerId) return
        event.preventDefault()
        event.stopPropagation()
        const c = event.currentTarget
        if (finalPoint) draw(c, event)
        active.current = null
        if (pending.current) {
            history.current.push(pending.current)
            if (history.current.length > 32) history.current.shift()
            pending.current = null
            setUndoCount(history.current.length)
        }
        emit(c.toDataURL('image/png'))
        if (c.hasPointerCapture(event.pointerId)) c.releasePointerCapture(event.pointerId)
    }

    function undo() {
        if (disabled || active.current !== null) return
        const previous = history.current.pop()
        const ctx = canvas.current?.getContext('2d')
        if (!previous || !ctx) return
        ctx.putImageData(previous.pixels, 0, 0)
        setUndoCount(history.current.length)
        emit(previous.value)
    }

    function clear() {
        if (disabled || active.current !== null) return
        canvas.current?.getContext('2d')?.clearRect(0, 0, width, height)
        history.current = []
        penUsed.current = false
        setUndoCount(0)
        emit('')
    }

    return <div className="absolute select-none" style={{left: box.left + '%', top: box.top + '%', width: box.width + '%', height: box.height + '%', WebkitUserSelect: 'none', WebkitTouchCallout: 'none'}}>
        {!value && <span className="pointer-events-none absolute inset-x-1 top-1/2 -translate-y-1/2 text-center text-xs text-[#77818c]">{t('signHere')}</span>}
        <canvas ref={canvas} aria-label={label} width={width} height={height}
            className="absolute inset-0 w-full h-full select-none touch-none cursor-crosshair"
            style={{touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none'}}
            onContextMenu={event => event.preventDefault()} onDragStart={event => event.preventDefault()}
            onPointerDown={down} onPointerMove={move} onPointerUp={event => finish(event, true)}
            onPointerCancel={event => finish(event)} onLostPointerCapture={event => finish(event)}
            onPointerLeave={event => {if (!event.currentTarget.hasPointerCapture(event.pointerId)) finish(event)}} />
        {!disabled && <div className="absolute bottom-full right-0 mb-1 flex gap-1" role="group" aria-label={label}>
            <Button type="button" variant="secondary" size="icon"
                className="h-8 w-8 shrink-0 gap-1 border border-border bg-secondary text-secondary-foreground shadow-none min-[1000px]:w-auto min-[1000px]:px-2"
                disabled={!undoCount} aria-label={t('undoSignature', {role: label})} title={t('undoSignature', {role: label})}
                onClick={undo}>
                <Undo2 size={17} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                <span className="hidden text-xs min-[1000px]:inline">{t('undoSignatureShort')}</span>
            </Button>
            <Button type="button" variant="secondary" size="icon"
                className="h-8 w-8 shrink-0 gap-1 border border-border bg-secondary text-secondary-foreground shadow-none min-[1000px]:w-auto min-[1000px]:px-2"
                disabled={!value} aria-label={t('clearSignature', {role: label})} title={t('clearSignature', {role: label})}
                onClick={clear}>
                <Trash2 size={17} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                <span className="hidden text-xs min-[1000px]:inline">{t('clearSignatureShort')}</span>
            </Button>
        </div>}
    </div>
}

export default function ContractDocumentPreview({file, boxes, signatures, onSignature, disabled, onReady}: {
    file: File
    boxes?: SignatureBoxes
    signatures?: Signatures
    onSignature?: (role: SignatureRole, value: string) => void
    disabled?: boolean
    onReady?: (ready: boolean) => void
}) {
    const t = useTranslations('ContractDocuments')
    const [pages, setPages] = useState<{url: string; ratio: number}[]>([])
    const [failed, setFailed] = useState(false)
    // Callback may be inline; file identity is the only reload trigger.
    const readyRef = useRef(onReady)
    readyRef.current = onReady
    useEffect(() => {
        const controller = new AbortController()
        let rendered: {url: string; ratio: number}[] = []
        setPages([])
        setFailed(false)
        readyRef.current?.(false)
        void renderPages(file, controller.signal).then(result => {
            if (controller.signal.aborted) {
                result.forEach(p => URL.revokeObjectURL(p.url))
                return
            }
            rendered = result
            setPages(result)
            readyRef.current?.(true)
        }).catch(() => {
            if (!controller.signal.aborted) setFailed(true)
        })
        return () => {
            controller.abort()
            rendered.forEach(p => URL.revokeObjectURL(p.url))
        }
    }, [file])

    if (failed) return <p role="alert" className="text-sm text-error">{t('previewFailed')}</p>
    if (!pages.length) return <p className="text-sm text-muted-foreground">{t('loading')}</p>
    return <div className="space-y-3">
        {pages.map((page, index) => <div key={page.url} className="relative mx-auto w-full max-w-[1100px] bg-white shadow-design" style={{aspectRatio: page.ratio}}>
            <img src={page.url} alt={t('pdfPage', {page: index + 1})} draggable={false} className="block h-full w-full select-none pointer-events-none" />
            {boxes && signatures && onSignature && index === pages.length - 1 &&
                (['customer', 'teacher'] as const).map(role => <SignaturePad key={role} box={boxes[role]} label={t(role)} value={signatures[role]}
                    onChange={value => onSignature(role, value)} disabled={!!disabled} />)}
        </div>)}
    </div>
}

// Print a separate, A4-sized view rather than the dashboard or a browser PDF
// iframe (which can display only the first page on iPad). A visible button
// remains if the browser blocks programmatic print.
export async function printContractFiles(files: File[], printLabel: string, loadingLabel: string) {
    const popup = window.open('', '_blank')
    if (!popup) throw new Error('Popup blocked')
    const d = popup.document
    d.title = printLabel
    const style = d.createElement('style')
    style.textContent = '@page { size: A4; margin: 0; } body { margin: 0; background: #e5e7eb; text-align:center; font-family: sans-serif; } .controls { padding: 12px; } .sheet { display:block; width:210mm; max-width:100%; height:297mm; object-fit:contain; margin:0 auto 8px; background:white; } @media print { body {background:white;} .controls {display:none;} .sheet {width:210mm; max-width:none; height:297mm; margin:0; break-after:page; page-break-after:always;} .sheet:last-child {break-after:auto;page-break-after:auto;} }'
    d.head.appendChild(style)
    const controls = d.createElement('div')
    controls.className = 'controls'
    controls.textContent = loadingLabel
    d.body.appendChild(controls)
    const controller = new AbortController()
    const urls: string[] = []
    popup.addEventListener('pagehide', () => {
        controller.abort()
        urls.forEach(url => URL.revokeObjectURL(url))
    }, {once: true})
    try {
        for (const file of files) {
            const pages = await renderPages(file, controller.signal, 2.3)
            for (const page of pages) {
                urls.push(page.url)
                const image = d.createElement('img')
                image.className = 'sheet'
                image.src = page.url
                d.body.appendChild(image)
                await image.decode()
            }
        }
        controls.textContent = ''
        const button = d.createElement('button')
        button.textContent = printLabel
        button.onclick = () => popup.print()
        controls.appendChild(button)
        popup.focus()
        popup.print()
    } catch (error) {
        popup.close()
        urls.forEach(url => URL.revokeObjectURL(url))
        throw error
    }
}
