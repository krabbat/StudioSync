'use client'

import { useEffect, useState, type RefObject } from 'react'

// Installed web apps already have a dedicated viewport. In regular browser tabs,
// retain native fullscreen when supported, including on iPad for player use and
// cross-browser testing. The browser's own exit gesture remains available.
function allowsNativeFullscreen(target: HTMLElement) {
    const standalone = window.matchMedia('(display-mode: standalone)').matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true
    return !standalone && Boolean(document.fullscreenEnabled && target.requestFullscreen)
}

/** One immersive surface per open material session. Keep the page behind it stationary. */
export function useMaterialSurface(dialog: RefObject<HTMLDialogElement | null>, surface: RefObject<HTMLDivElement | null>, enabled = true) {
    const [available, setAvailable] = useState(false)
    const [fullscreen, setFullscreen] = useState(false)

    useEffect(() => {
        if (!enabled) return
        const element = dialog.current
        const target = surface.current
        if (!element || !target) return
        const roots = [document.documentElement, document.body]
        const saved = roots.map(root => ({ overflow: root.style.overflow, overscroll: root.style.overscrollBehavior }))
        roots.forEach(root => { root.style.overflow = 'hidden'; root.style.overscrollBehavior = 'none' })
        element.showModal()
        const sync = () => {
            setAvailable(allowsNativeFullscreen(target))
            setFullscreen(document.fullscreenElement === target)
        }
        document.addEventListener('fullscreenchange', sync)
        sync()
        const frame = requestAnimationFrame(() => {
            if (allowsNativeFullscreen(target) && navigator.userActivation?.isActive) {
                void target.requestFullscreen().catch(() => undefined)
            }
        })
        return () => {
            cancelAnimationFrame(frame)
            document.removeEventListener('fullscreenchange', sync)
            if (document.fullscreenElement === target) void document.exitFullscreen().catch(() => undefined)
            element.close()
            roots.forEach((root, index) => {
                root.style.overflow = saved[index].overflow
                root.style.overscrollBehavior = saved[index].overscroll
            })
        }
    }, [dialog, surface, enabled])

    const toggleFullscreen = () => {
        const target = surface.current
        if (!target) return
        if (document.fullscreenElement === target) void document.exitFullscreen().catch(() => undefined)
        else if (allowsNativeFullscreen(target)) void target.requestFullscreen().catch(() => undefined)
    }
    return { available, fullscreen, toggleFullscreen }
}
