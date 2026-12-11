'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// A single overlay consumes outside taps; they cannot fall through to a file.
export function MaterialPopup({ anchorId, align = 'right', label, close, children, tree = false, point }: {
    anchorId: string; align?: 'left' | 'right'; label: string; close: () => void
    children: ReactNode; tree?: boolean; point?: { x: number; y: number }
}) {
    const panel = useRef<HTMLDivElement>(null)
    const closeRef = useRef(close)
    closeRef.current = close
    const [position, setPosition] = useState<{ left: number; top: number; maxHeight: number } | null>(null)
    useLayoutEffect(() => {
        const anchor = document.getElementById(anchorId)
        if (!anchor || !panel.current) { closeRef.current(); return }
        const place = () => {
            const rect = anchor.getBoundingClientRect()
            const width = panel.current?.offsetWidth ?? 240
            const desired = panel.current?.scrollHeight ?? 360
            // Entry menus follow the actual press, not the full-width list row.
            if (point) {
                const gap = 10, edge = 8
                const availableHeight = Math.max(0, window.innerHeight - edge * 2)
                const height = Math.min(desired, availableHeight)
                const right = point.x + gap
                const left = right + width <= window.innerWidth - edge ? right : point.x - width - gap
                setPosition({
                    left: Math.max(edge, Math.min(left, window.innerWidth - width - edge)),
                    top: Math.max(edge, Math.min(point.y + gap, window.innerHeight - height - edge)),
                    maxHeight: availableHeight,
                })
                return
            }
            const below = Math.max(0, window.innerHeight - rect.bottom - 12)
            const above = Math.max(0, rect.top - 12)
            const up = below < desired && above > below
            const maxHeight = Math.max(0, up ? above : below)
            const height = Math.min(desired, maxHeight)
            setPosition({
                left: Math.max(8, Math.min(align === 'left' ? rect.left : rect.right - width, window.innerWidth - width - 8)),
                top: Math.max(8, up ? rect.top - height - 4 : rect.bottom + 4),
                maxHeight,
            })
        }
        place()
        const key = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                closeRef.current()
                anchor.focus({ preventScroll: true })
            }
        }
        const resize = new ResizeObserver(place)
        resize.observe(panel.current)
        window.addEventListener('resize', place)
        document.addEventListener('keydown', key, true)
        return () => {
            resize.disconnect()
            window.removeEventListener('resize', place)
            document.removeEventListener('keydown', key, true)
        }
    }, [anchorId, align, point])
    return createPortal(<>
        <div className="fixed inset-0 z-[80] touch-none" aria-hidden="true" onClick={event => {
            event.stopPropagation()
            closeRef.current()
        }} onContextMenu={event => { event.preventDefault(); closeRef.current() }} />
        <div ref={panel} role="group" aria-label={label}
            style={position ? { left: position.left, top: position.top, maxHeight: position.maxHeight } : { visibility: 'hidden', top: 0, left: 0 }}
            className={`workspace-popup fixed z-[81] max-w-[calc(100vw-16px)] overflow-auto overscroll-contain rounded-design-control border border-media-border/60 bg-media-panel text-media-text shadow-design-raised ${tree ? 'w-80 p-1' : 'w-60 p-1'}`}>
            {children}
        </div>
    </>, document.body)
}
