'use client'

import { useEffect, useRef } from 'react'

export function MaterialOpenButton({ title, className, open, context, children, singleClick }: {
    title: string
    className: string
    singleClick?: boolean
    open: () => void
    context: () => void
    children: React.ReactNode
}) {
    const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout>; consumed: boolean } | null>(null)
    const previousTap = useRef(0)
    const lastTouch = useRef(0)
    const cancel = () => {
        if (press.current) clearTimeout(press.current.timer)
        press.current = null
    }
    useEffect(() => cancel, [])

    return <button type="button" className={className + ' touch-manipulation select-none [-webkit-touch-callout:none]'}
        onClick={event => { if (singleClick || !event.detail) open() }}
        onDoubleClick={() => { if (!singleClick && performance.now() - lastTouch.current > 500) open() }}
        onContextMenu={event => {
            event.preventDefault()
            if (press.current?.consumed) return
            if (press.current) { clearTimeout(press.current.timer); press.current.consumed = true }
            context()
        }}
        onPointerDown={event => {
            if (event.button !== 0 || !event.isPrimary) return
            cancel()
            const timer = setTimeout(() => {
                if (press.current) press.current.consumed = true
                previousTap.current = 0
                context()
            }, 550)
            press.current = { x: event.clientX, y: event.clientY, timer, consumed: false }
        }}
        onPointerMove={event => {
            const start = press.current
            if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) cancel()
        }}
        onPointerCancel={cancel} onPointerLeave={cancel}
        onPointerUp={event => {
            const start = press.current
            cancel()
            if (event.pointerType === 'mouse') return
            const now = performance.now()
            lastTouch.current = now
            if (!start || start.consumed || singleClick) return
            if (previousTap.current && now - previousTap.current < 380) {
                previousTap.current = 0
                open()
            } else previousTap.current = now
        }}
        title={title}>{children}</button>
}
