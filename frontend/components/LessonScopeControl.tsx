'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'

export type LessonScope = 'all' | 'my_lessons'

export default function LessonScopeControl({ value, onChange }: { value: LessonScope; onChange: (scope: LessonScope) => void }) {
    const t = useTranslations('Lessons')
    const [expanded, setExpanded] = useState(false)
    const holdTimer = useRef<number | null>(null)
    const clickTimer = useRef<number | null>(null)
    const pointer = useRef<{ x: number; y: number } | null>(null)
    const held = useRef(false)
    const showSecondRow = expanded
    const alternate: LessonScope = value === 'all' ? 'my_lessons' : 'all'
    const root = useRef<HTMLDivElement>(null)

    const cancelHold = () => {
        if (holdTimer.current !== null) window.clearTimeout(holdTimer.current)
        holdTimer.current = null
        pointer.current = null
    }
    const cancelClick = () => {
        if (clickTimer.current !== null) window.clearTimeout(clickTimer.current)
        clickTimer.current = null
    }
    const expand = () => { cancelClick(); setExpanded(true) }
    const close = () => { cancelClick(); setExpanded(false) }

    useEffect(() => {
        if (!expanded) return
        const dismiss = (event: PointerEvent) => {
            if (event.target instanceof Node && !root.current?.contains(event.target)) setExpanded(false)
        }
        document.addEventListener('pointerdown', dismiss)
        return () => document.removeEventListener('pointerdown', dismiss)
    }, [expanded])

    useEffect(() => () => {
        if (holdTimer.current !== null) window.clearTimeout(holdTimer.current)
        if (clickTimer.current !== null) window.clearTimeout(clickTimer.current)
    }, [])

    return <div ref={root} className="relative flex flex-col bg-muted rounded-design-group p-1 border border-border flex-1 sm:flex-none min-w-0">
        <Button type="button" variant="secondary" size="sm"
            aria-expanded={showSecondRow} aria-pressed={true} aria-description={t('scopeHint')} title={t('scopeHint')}
            onPointerDown={event => {
                if (event.button !== 0) return
                cancelHold()
                held.current = false
                pointer.current = { x: event.clientX, y: event.clientY }
                holdTimer.current = window.setTimeout(() => {
                    held.current = true
                    expand()
                    cancelHold()
                }, 500)
            }}
            onPointerMove={event => {
                if (pointer.current && Math.hypot(event.clientX - pointer.current.x, event.clientY - pointer.current.y) > 10) cancelHold()
            }}
            onPointerUp={cancelHold} onPointerCancel={cancelHold} onPointerLeave={cancelHold}
            onContextMenu={event => { event.preventDefault(); cancelHold(); held.current = true; expand() }}
            onClick={event => {
                if (held.current) { held.current = false; return }
                if (event.detail === 0) { setExpanded(old => !old); return }
                if (clickTimer.current !== null) { expand(); return }
                // Both mouse double-clicks and touch double-taps use the same path.
                clickTimer.current = window.setTimeout(close, 320)
            }}
            onKeyDown={event => {
                if (event.key === 'ArrowDown') { event.preventDefault(); expand() }
                if (event.key === 'Escape') { cancelClick(); setExpanded(false) }
            }}
            style={{ WebkitTouchCallout: 'none' }}
            className="w-full px-2 sm:px-3 rounded-design-control text-design-10 font-black uppercase tracking-wide touch-manipulation select-none bg-card shadow-design">
            {t(value === 'all' ? 'all' : 'myLessons')}
        </Button>
        {showSecondRow && <Button type="button" variant="secondary" size="sm"
            onClick={() => { cancelClick(); onChange(alternate); setExpanded(false) }}
            onKeyDown={event => { if (event.key === 'Escape') close() }}
            className="absolute left-0 top-full z-30 mt-1 min-w-full w-max px-3 border border-border rounded-design-control text-design-10 font-black uppercase tracking-wide bg-card shadow-design-raised">
            {t(alternate === 'all' ? 'all' : 'myLessons')}
        </Button>}
    </div>
}
