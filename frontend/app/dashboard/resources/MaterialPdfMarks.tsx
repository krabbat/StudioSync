'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useTranslations } from 'next-intl'
import api from '@/services/api'
import { Button } from '@/components/ui/button'
import type { MaterialFile } from '@/lib/materialManager'

type Point = [number, number]
type Kind = 'pen' | 'marker' | 'text'
type Tool = Kind | 'eraser' | 'none'
type Mark = { id: string; page: number; kind: Kind; width: number; color: string; points: Point[]; text?: string; can_edit: boolean }
type Edit = { previous: Mark | null; next: Mark | null }
const COLORS = ['#1d4ed8', '#be123c', '#047857', '#18181b', '#eab308']

export function useMaterialPdfMarks(file: MaterialFile) {
    const t = useTranslations('Resources')
    const [marks, setMarks] = useState<Mark[]>([])
    const [version, setVersion] = useState('')
    const [tool, setTool] = useState<Tool>('none')
    const [color, setColor] = useState(COLORS[0])
    const [width, setWidth] = useState(3)
    const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
    const [draft, setDraft] = useState<Mark | null>(null)
    const [textPoint, setTextPoint] = useState<{ page: number; point: Point } | null>(null)
    const [text, setText] = useState('')
    const [editingText, setEditingText] = useState<Mark | null>(null)
    const [historyCount, setHistoryCount] = useState(0)
    const history = useRef<Edit[]>([])
    const draftRef = useRef<Mark | null>(null)
    const pointer = useRef<number | null>(null)
    const pending = useRef(new Map<string, Mark | null>())
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const inFlight = useRef<Promise<boolean> | null>(null)
    const path = `/resources/library/${file.id}/pdf-marks/`

    useEffect(() => {
        if (!file.file_version) return
        const abort = new AbortController()
        void api.get<{ version: string; marks: Mark[] }>(path, { signal: abort.signal }).then(({ data }) => {
            if (abort.signal.aborted || data.version !== file.file_version) return
            setVersion(data.version)
            setMarks(data.marks)
        }).catch(() => undefined)
        return () => { abort.abort(); if (timer.current) clearTimeout(timer.current) }
    }, [file.file_version, path])

    const save = async (): Promise<boolean> => {
        if (!version) return true
        if (timer.current) { clearTimeout(timer.current); timer.current = null }
        if (inFlight.current) {
            if (!await inFlight.current) return false
            return save()
        }
        if (!pending.current.size) return true
        const batch = new Map<string, Mark | null>()
        let points = 0
        for (const [id, mark] of pending.current) {
            points += mark?.points.length ?? 0
            if (batch.size >= 128 || points > 16000) break
            batch.set(id, mark)
            pending.current.delete(id)
        }
        const upsert = []
        const remove = []
        for (const [id, mark] of batch) {
            if (!mark) { remove.push(id); continue }
            const { can_edit: _canEdit, ...drawing } = mark
            upsert.push(drawing)
        }
        setStatus('saving')
        const request = api.patch(path, { version, upsert, remove }).then(() => true, () => {
            for (const [id, mark] of batch) if (!pending.current.has(id)) pending.current.set(id, mark)
            setStatus('failed')
            return false
        })
        inFlight.current = request
        const saved = await request
        inFlight.current = null
        if (!saved) return false
        if (pending.current.size) return save()
        setStatus('saved')
        return true
    }

    const record = (edit: Edit) => {
        const id = (edit.next ?? edit.previous)!.id
        const updated = edit.next
        setMarks(current => {
            if (!updated) return current.filter(mark => mark.id !== id)
            return current.some(mark => mark.id === id)
                ? current.map(mark => mark.id === id ? updated : mark)
                : [...current, updated]
        })
        pending.current.set(id, updated)
        setStatus('idle')
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => { void save() }, 800)
    }
    const change = (edit: Edit) => {
        history.current.push(edit)
        setHistoryCount(history.current.length)
        record(edit)
    }
    const undo = () => {
        const last = history.current.pop()
        if (!last) return
        setHistoryCount(history.current.length)
        record({ previous: last.next, next: last.previous })
    }
    const point = (event: PointerEvent<SVGSVGElement>): Point => {
        const bounds = event.currentTarget.getBoundingClientRect()
        const normalized = (value: number, length: number) => Math.round(Math.max(0, Math.min(1, value / length)) * 1000)
        return [normalized(event.clientX - bounds.left, bounds.width), normalized(event.clientY - bounds.top, bounds.height)]
    }
    const start = (event: PointerEvent<SVGSVGElement>, page: number) => {
        if (event.pointerType === 'touch' || event.button !== 0 || !event.isPrimary || pointer.current !== null || tool === 'none') return
        if (tool === 'eraser' || tool === 'text') {
            const id = (event.target as Element).closest('[data-mark]')?.getAttribute('data-mark')
            const mark = marks.find(item => item.id === id && item.can_edit)
            if (tool === 'eraser') {
                if (mark) change({ previous: mark, next: null })
                return
            }
            const existing = mark?.kind === 'text' ? mark : null
            setEditingText(existing)
            setTextPoint({ page, point: existing?.points[0] ?? point(event) })
            setText(existing?.text ?? '')
            return
        }
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        pointer.current = event.pointerId
        const line: Mark = {
            id: crypto.randomUUID(), page, kind: tool, color, width: tool === 'marker' ? Math.min(30, width * 3) : width,
            points: [point(event)], can_edit: true,
        }
        draftRef.current = line
        setDraft(line)
    }
    const move = (event: PointerEvent<SVGSVGElement>) => {
        const current = draftRef.current
        if (!current || pointer.current !== event.pointerId || current.points.length >= 2500) return
        const next = point(event)
        const last = current.points.at(-1)!
        if (last[0] === next[0] && last[1] === next[1]) return
        draftRef.current = { ...current, points: [...current.points, next] }
        setDraft(draftRef.current)
    }
    const stop = (event: PointerEvent<SVGSVGElement>) => {
        if (pointer.current !== event.pointerId) return
        const line = draftRef.current
        pointer.current = null
        draftRef.current = null
        setDraft(null)
        if (line) change({ previous: null, next: line })
    }
    const insertText = () => {
        if (text.trim() && textPoint) change({ previous: editingText, next: {
            id: editingText?.id ?? crypto.randomUUID(), page: textPoint.page, kind: 'text', width, color, points: [textPoint.point], text: text.trim(), can_edit: true,
        } })
        setTextPoint(null)
    }
    const active = version && tool !== 'none'
    const draw = (mark: Mark) => {
        const [[x, y]] = mark.points
        return <g key={mark.id} data-mark={mark.id}>
            {tool === 'eraser' && mark.kind !== 'text' && mark.can_edit &&
                <polyline points={[...mark.points, mark.points.at(-1)!].map(pair => pair.join(',')).join(' ')}
                    fill="none" stroke="transparent" strokeWidth={Math.max(14, mark.width)}
                    strokeLinecap="round" pointerEvents="stroke" />}
            {mark.kind === 'text'
                ? <text x={x} y={y} fill={mark.color} fontSize={Math.max(14, mark.width * 4)}>{mark.text}</text>
                : mark.points.length === 1
                    ? <circle cx={x} cy={y} r={mark.width / 2} fill={mark.color} opacity={mark.kind === 'marker' ? 0.34 : 1} />
                    : <polyline points={mark.points.map(pair => pair.join(',')).join(' ')} fill="none" stroke={mark.color}
                        strokeWidth={mark.width} opacity={mark.kind === 'marker' ? 0.34 : 1} strokeLinecap="round" strokeLinejoin="round" />}
        </g>
    }
    const overlay = (page: number) => version && <>
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"
            className={`absolute inset-0 h-full w-full select-none ${active ? 'cursor-crosshair' : 'pointer-events-none'}`}
            onPointerDown={event => start(event, page)} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}>
            {marks.filter(mark => mark.page === page).map(draw)}
            {draft && draft.page === page && draw(draft)}
        </svg>
        {textPoint?.page === page && <form className="absolute left-2 top-14 flex max-w-[95%] gap-1 rounded bg-card p-2 text-foreground"
            onSubmit={event => { event.preventDefault(); insertText() }}>
            <input autoFocus value={text} maxLength={200} aria-label={t('pdfText')}
                onChange={event => setText(event.target.value)} className="min-w-0 rounded border p-1" />
            <Button size="sm" type="submit">{t('pdfApply')}</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setTextPoint(null)}>{t('cancel')}</Button>
        </form>}
    </>
    const controls = version && <>
        <select aria-label={t('pdfDrawTool')} className="rounded border bg-card p-1 text-foreground" value={tool}
            onChange={event => { setTextPoint(null); setTool(event.target.value as Tool) }}>
            {(['none', 'pen', 'marker', 'text', 'eraser'] as const).map(item =>
                <option key={item} value={item}>{t('pdfTool_' + item)}</option>)}
        </select>
        <select aria-label={t('pdfColor')} className="rounded border bg-card p-1 text-foreground" value={color}
            onChange={event => setColor(event.target.value)}>
            {COLORS.map((value, index) => <option key={value} value={value}>{t('pdfColor_' + index)}</option>)}
        </select>
        <select aria-label={t('pdfStrokeWidth')} className="rounded border bg-card p-1 text-foreground" value={width}
            onChange={event => setWidth(Number(event.target.value))}>
            {[1, 3, 5, 8, 12].map(value => <option key={value} value={value}>{value}</option>)}
        </select>
        <Button size="sm" variant="ghost" disabled={!historyCount} onClick={undo}>{t('pdfUndo')}</Button>
        <Button size="sm" variant="secondary" disabled={status === 'saving'} onClick={() => void save()}>{t('pdfSave')}</Button>
        {(status === 'failed' || status === 'saved') && <span role={status === 'failed' ? 'alert' : 'status'} className="text-sm">{t(status === 'failed' ? 'pdfSaveError' : 'pdfSaved')}</span>}
    </>
    return {
        overlay, controls, save, drawingActive: Boolean(active),
        hideTools: () => { setTool('none'); setTextPoint(null) },
    }
}
