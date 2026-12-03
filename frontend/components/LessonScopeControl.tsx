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
    const showSecondRow = expanded || value === 'my_lessons'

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
    const selectAll = () => { cancelClick(); onChange('all'); setExpanded(false) }

    useEffect(() => () => {
        if (holdTimer.current !== null) window.clearTimeout(holdTimer.current)
        if (clickTimer.current !== null) window.clearTimeout(clickTimer.current)
    }, [])

    return <div className="flex flex-col bg-muted rounded-design-group p-1 border border-border flex-1 sm:flex-none min-w-0">
        <Button type="button" variant={value === 'all' ? 'secondary' : 'ghost'} size="sm"
            aria-expanded={showSecondRow} aria-pressed={value === 'all'} aria-description={t('scopeHint')} title={t('scopeHint')}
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
                if (event.detail === 0) { selectAll(); return }
                if (clickTimer.current !== null) { expand(); return }
                // Both mouse double-clicks and touch double-taps use the same path.
                clickTimer.current = window.setTimeout(() => { clickTimer.current = null; selectAll() }, 320)
            }}
            onKeyDown={event => {
                if (event.key === 'ArrowDown') { event.preventDefault(); expand() }
                if (event.key === 'Escape') { cancelClick(); setExpanded(false) }
            }}
            style={{ WebkitTouchCallout: 'none' }}
            className={`w-full sm:px-4 rounded-design-control text-[10px] font-black uppercase tracking-widest touch-manipulation select-none ${value === 'all' ? 'bg-card shadow-design' : 'text-muted-foreground'}`}>
            {t('all')}
        </Button>
        {showSecondRow && <Button type="button" variant={value === 'my_lessons' ? 'secondary' : 'ghost'} size="sm"
            aria-pressed={value === 'my_lessons'}
            onClick={() => { cancelClick(); onChange('my_lessons'); setExpanded(true) }}
            className={`w-full sm:px-4 rounded-design-control text-[10px] font-black uppercase tracking-widest ${value === 'my_lessons' ? 'bg-card shadow-design' : 'text-muted-foreground'}`}>
            {t('myLessons')}
        </Button>}
    </div>
}
