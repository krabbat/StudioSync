'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { MaterialEntry } from '@/lib/materialManager'

type Drag = {
    entries: MaterialEntry[]
    pointer: number
    x: number
    y: number
    originX: number
    originY: number
    ready: boolean
    moving: boolean
    timer: number
    frame: number
    handle: HTMLElement
}

export function useMaterialDrag(copy: (entries: MaterialEntry[], folder: string | null) => void) {
    const current = useRef<Drag | null>(null)
    const [dragging, setDragging] = useState<{ x: number; y: number; count: number; key: string | null } | null>(null)

    function locate(drag: Drag, scroll = false) {
        const node = document.elementFromPoint(drag.x, drag.y)
        const box = node?.closest<HTMLElement>('[data-material-scroll]')
        if (scroll && box) {
            const bounds = box.getBoundingClientRect()
            if (drag.y - bounds.top < 40) box.scrollTop -= 12
            else if (bounds.bottom - drag.y < 40) box.scrollTop += 12
        }
        const drop = node?.closest<HTMLElement>('[data-material-drop]')
        const pane = drop?.closest<HTMLElement>('[data-material-pane]')?.dataset.materialPane
        if (!drop || !pane || drop.dataset.materialDrop === 'blocked') return null
        const folder = drop.dataset.materialDrop || null
        if (drag.entries.some(entry => entry.kind === 'folder' && entry.item.id === folder)) return null
        return { folder, key: pane + ':' + (folder ?? '') }
    }

    function finish(pointer: number, dropped = false) {
        const drag = current.current
        if (!drag || drag.pointer !== pointer) return
        current.current = null
        window.clearTimeout(drag.timer)
        cancelAnimationFrame(drag.frame)
        if (drag.handle.hasPointerCapture(pointer)) drag.handle.releasePointerCapture(pointer)
        setDragging(null)
        const target = dropped && drag.moving ? locate(drag) : null
        if (target) copy(drag.entries, target.folder)
    }

    function begin(event: PointerEvent<HTMLElement>, entries: MaterialEntry[]) {
        if (!event.isPrimary || event.button !== 0 || !entries.length || current.current) return
        const drag: Drag = {
            entries, pointer: event.pointerId, x: event.clientX, y: event.clientY,
            originX: event.clientX, originY: event.clientY, ready: event.pointerType !== 'touch',
            moving: false, timer: 0, frame: 0, handle: event.currentTarget,
        }
        current.current = drag
        event.currentTarget.setPointerCapture(event.pointerId)
        if (!drag.ready) {
            drag.timer = window.setTimeout(() => {
                if (current.current === drag) {
                    drag.ready = true
                    setDragging({ x: drag.x, y: drag.y, count: drag.entries.length, key: null })
                }
            }, 320)
        }
    }

    function move(event: PointerEvent<HTMLElement>) {
        const drag = current.current
        if (!drag || drag.pointer !== event.pointerId) return
        drag.x = event.clientX
        drag.y = event.clientY
        const distance = Math.hypot(drag.x - drag.originX, drag.y - drag.originY)
        if (!drag.ready && distance > 9) {
            finish(event.pointerId)
            return
        }
        if (!drag.ready || drag.moving || distance < 8) return
        drag.moving = true
        const paint = () => {
            if (current.current !== drag) return
            const { x, y } = drag
            const key = locate(drag, true)?.key ?? null
            setDragging(previous => previous?.x === x && previous.y === y && previous.key === key
                ? previous : { x, y, count: drag.entries.length, key })
            drag.frame = requestAnimationFrame(paint)
        }
        paint()
    }

    useEffect(() => () => {
        if (current.current) {
            window.clearTimeout(current.current.timer)
            cancelAnimationFrame(current.current.frame)
            current.current = null
        }
    }, [])

    return { dragging, begin, move, finish }
}
