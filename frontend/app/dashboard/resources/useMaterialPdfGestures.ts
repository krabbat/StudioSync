'use client'

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { MaterialAudioControls } from './MaterialAudioPlayer'

type Point = { x: number; y: number }
type Session = {
    start: number
    points: Map<number, Point>
    count: number
    moved: boolean
    cancelled: boolean
    pinchDistance: number
    zoom: number
    last: Point
}
const isControl = (target: EventTarget | null) =>
    target instanceof Element && Boolean(target.closest('button,input,select,textarea,a,form,[role="button"]'))
const isPen = (touch: Touch) => (touch as Touch & { touchType?: string }).touchType === 'stylus'
const point = (touch: Touch): Point => ({ x: touch.clientX, y: touch.clientY })
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

export function useMaterialPdfGestures(
    scroll: RefObject<HTMLDivElement | null>,
    zoom: number,
    changeZoom: (value: number) => void,
    audioControls?: RefObject<MaterialAudioControls | null>,
    drawingActive = false,
) {
    const latest = useRef({ zoom, changeZoom, audioControls, drawingActive })
    useLayoutEffect(() => { latest.current = { zoom, changeZoom, audioControls, drawingActive } })
    const lastTouch = useRef(-1000)
    const lastPointer = useRef('')
    const tap = useRef<{ time: number; side: number; point: Point } | null>(null)

    useEffect(() => {
        const element = scroll.current
        if (!element) return
        let session: Session | null = null
        const pointerDown = (event: PointerEvent) => { lastPointer.current = event.pointerType }
        const start = (event: TouchEvent) => {
            lastTouch.current = performance.now()
            if (isControl(event.target) || Array.from(event.touches).some(isPen) || (lastPointer.current === 'pen' && latest.current.drawingActive)) {
                tap.current = null
                if (session) session.cancelled = true
                return
            }
            const touches = Array.from(event.touches)
            if (!session) {
                if (!touches.length) return
                session = { start: performance.now(), points: new Map(), count: 0, moved: false,
                    cancelled: false, pinchDistance: 0, zoom: latest.current.zoom, last: point(touches[0]) }
            }
            const state = session
            state.count = Math.max(state.count, touches.length)
            if (touches.length > 2) { state.cancelled = true; tap.current = null; return }
            for (const touch of touches) {
                if (!state.points.has(touch.identifier)) state.points.set(touch.identifier, point(touch))
            }
            if (touches.length === 2 && !state.pinchDistance) {
                state.pinchDistance = distance(point(touches[0]), point(touches[1]))
                state.zoom = latest.current.zoom
            }
        }
        const trackMovement = (state: Session, touches: TouchList) => {
            for (const touch of Array.from(touches)) {
                const initial = state.points.get(touch.identifier)
                if (initial && distance(initial, point(touch)) > 10) state.moved = true
            }
        }
        const move = (event: TouchEvent) => {
            if (!session || session.cancelled) return
            const touches = Array.from(event.touches)
            if (!touches.length || touches.some(isPen)) return
            trackMovement(session, event.touches)
            if (session.count === 2) {
                // A moving two-finger gesture belongs to the PDF, not the player or Safari.
                if (event.cancelable) event.preventDefault()
                if (touches.length === 2 && session.pinchDistance > 0) {
                    const d = distance(point(touches[0]), point(touches[1]))
                    if (Math.abs(d - session.pinchDistance) > 8) session.moved = true
                    if (session.moved) latest.current.changeZoom(session.zoom * d / session.pinchDistance)
                }
                return
            }
            if (touches.length !== 1) return
            const current = point(touches[0])
            const dy = current.y - session.last.y
            const dx = current.x - session.last.x
            session.last = current
            // Leave normal, inertial finger scrolling native; cancel only pulls beyond the page stack.
            const atTop = element.scrollTop <= 1
            const atBottom = element.scrollTop + element.clientHeight >= element.scrollHeight - 1
            if (Math.abs(dy) >= Math.abs(dx) && ((dy > 0 && atTop) || (dy < 0 && atBottom))) {
                if (event.cancelable) event.preventDefault()
            }
        }
        const end = (event: TouchEvent) => {
            lastTouch.current = performance.now()
            if (!session) return
            trackMovement(session, event.changedTouches)
            if (event.touches.length) return
            const state = session
            session = null
            const now = performance.now()
            const controls = latest.current.audioControls?.current
            if (state.cancelled || state.moved || now - state.start > 350 || !controls) {
                tap.current = null
                return
            }
            if (state.count === 2) {
                tap.current = null
                if (event.cancelable) event.preventDefault()
                controls.toggle()
                return
            }
            const first = state.points.values().next().value
            if (state.count !== 1 || !first) return
            const rect = element.getBoundingClientRect()
            const side = first.x < rect.left + rect.width / 2 ? -1 : 1
            if (tap.current?.side === side && now - tap.current.time < 380 && distance(first, tap.current.point) < 70) {
                tap.current = null
                if (event.cancelable) event.preventDefault()
                controls.jump(side)
            } else tap.current = { time: now, side, point: first }
        }
        const cancel = () => { session = null; tap.current = null; lastTouch.current = performance.now() }
        const nativePinch = (event: Event) => { if (!isControl(event.target) && event.cancelable) event.preventDefault() }
        element.addEventListener('pointerdown', pointerDown, true)
        element.addEventListener('touchstart', start, { passive: true })
        element.addEventListener('touchmove', move, { passive: false })
        element.addEventListener('touchend', end, { passive: false })
        element.addEventListener('touchcancel', cancel)
        element.addEventListener('gesturestart', nativePinch, { passive: false })
        element.addEventListener('gesturechange', nativePinch, { passive: false })
        return () => {
            element.removeEventListener('pointerdown', pointerDown, true)
            element.removeEventListener('touchstart', start)
            element.removeEventListener('touchmove', move)
            element.removeEventListener('touchend', end)
            element.removeEventListener('touchcancel', cancel)
            element.removeEventListener('gesturestart', nativePinch)
            element.removeEventListener('gesturechange', nativePinch)
        }
    }, [scroll])

    return {
        doubleClick: (event: React.MouseEvent<HTMLDivElement>) => {
            if (isControl(event.target) || performance.now() - lastTouch.current < 650 ||
                lastPointer.current === 'pen' || latest.current.drawingActive) return
            const rect = event.currentTarget.getBoundingClientRect()
            latest.current.audioControls?.current?.jump(event.clientX < rect.left + rect.width / 2 ? -1 : 1)
        },
    }
}
