'use client'

import { useState, type PointerEvent } from 'react'
import { useTranslations } from 'next-intl'
import { hexChannels } from '@/lib/designTemplates'
import { isHex } from '@/lib/designPreferences'
import { Button } from '@/components/ui/button'
import { WorkspaceInput } from '@/components/ui/workspace'

function toHsl(hex: string) {
    const [red, green, blue] = hexChannels(hex).map(channel => channel / 255)
    const high = Math.max(red, green, blue)
    const low = Math.min(red, green, blue)
    const delta = high - low
    const lightness = (high + low) / 2
    let hue = 0
    if (delta) {
        if (high === red) hue = (green - blue) / delta
        else if (high === green) hue = 2 + (blue - red) / delta
        else hue = 4 + (red - green) / delta
    }
    return {
        hue: (hue * 60 + 360) % 360,
        saturation: delta === 0 ? 0 : 100 * delta / (1 - Math.abs(2 * lightness - 1)),
        lightness: lightness * 100,
    }
}

function toHex(hue: number, saturation: number, lightness: number) {
    const light = lightness / 100
    const amplitude = saturation / 100 * Math.min(light, 1 - light)
    return '#' + [0, 8, 4].map(offset => {
        const k = (offset + hue / 30) % 12
        const channel = light - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1))
        return Math.round(channel * 255).toString(16).padStart(2, '0')
    }).join('')
}

export default function ColorWheel({ color, onChange, onReset, disabled }: {
    color: string
    onChange: (color: string) => void
    onReset: () => void
    disabled: boolean
}) {
    const t = useTranslations('DesignEditor')
    const [hexDraft, setHexDraft] = useState<string | null>(null)
    const [lastHue, setLastHue] = useState(0)
    const hsl = toHsl(color)
    const hue = hsl.saturation < 0.01 ? lastHue : hsl.hue

    function update(nextHue: number, saturation: number, lightness: number) {
        setLastHue(nextHue)
        setHexDraft(null)
        onChange(toHex(nextHue, saturation, lightness))
    }

    function point(event: PointerEvent<HTMLDivElement>) {
        const rect = event.currentTarget.getBoundingClientRect()
        const radius = rect.width / 2
        const x = event.clientX - rect.left - radius
        const y = event.clientY - rect.top - radius
        const nextHue = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360
        update(nextHue, Math.min(100, 100 * Math.hypot(x, y) / radius),
            hsl.lightness === 0 || hsl.lightness === 100 ? 50 : hsl.lightness)
    }

    const angle = hue / 180 * Math.PI
    const position = hsl.saturation * 0.45
    const invalidHex = hexDraft !== null && !isHex(hexDraft)

    return (
        <div className="flex flex-wrap items-center gap-4">
            <div
                aria-hidden="true"
                className="relative size-32 shrink-0 touch-none cursor-crosshair select-none rounded-full border border-input"
                style={{ background: 'radial-gradient(circle, white 0%, transparent 72%), conic-gradient(from 90deg, red, yellow, lime, cyan, blue, magenta, red)' }}
                onPointerDown={event => {
                    if (disabled || event.button !== 0) return
                    event.currentTarget.setPointerCapture(event.pointerId)
                    point(event)
                }}
                onPointerMove={event => {
                    if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) point(event)
                }}
            >
                <span className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_black]"
                    style={{ left: `${50 + Math.cos(angle) * position}%`, top: `${50 + Math.sin(angle) * position}%`, backgroundColor: color }} />
            </div>
            <div className="min-w-[10rem] flex-1 space-y-1">
                {([
                    ['hue', hue, 359, (value: number) => update(value, hsl.saturation || 100, hsl.lightness)],
                    ['saturation', hsl.saturation, 100, (value: number) => update(hue, value, hsl.lightness)],
                    ['lightness', hsl.lightness, 100, (value: number) => update(hue, hsl.saturation, value)],
                ] as const).map(([label, value, max, change]) => (
                    <label className="flex items-center gap-2 text-sm" key={label}>
                        <span className="w-24 shrink-0">{t(label)}</span>
                        <input type="range" min={0} max={max} value={Math.min(max, Math.round(value))}
                            disabled={disabled} onChange={event => change(event.currentTarget.valueAsNumber)}
                            className="h-8 min-w-0 flex-1 accent-primary" />
                    </label>
                ))}
                <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-sm">
                        <span className="size-7 shrink-0 rounded-full border border-input" style={{ backgroundColor: color }} />
                        <span>HEX</span>
                        <WorkspaceInput type="text" value={hexDraft ?? color.toUpperCase()} maxLength={7}
                            autoComplete="off" spellCheck={false} aria-invalid={invalidHex} disabled={disabled}
                            className="w-28 font-mono" onBlur={() => setHexDraft(null)}
                            onChange={event => {
                                const value = event.currentTarget.value
                                setHexDraft(value)
                                if (isHex(value)) onChange(value.toLowerCase())
                            }} />
                    </label>
                    <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => { setHexDraft(null); onReset() }}>{t('resetColor')}</Button>
                </div>
                {invalidHex && <p className="text-sm text-error" role="status">{t('invalidHex')}</p>}
            </div>
        </div>
    )
}
