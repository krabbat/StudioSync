import { designSizes, standardLayout, standardPalette, type DesignColor, type DesignLayout, type DesignMode, type DesignPalette } from './designTemplates'

export type PersonalDesign = {
    id: string
    name: string
    base: DesignMode
    colors: DesignPalette
    layout: DesignLayout
}

export type DesignPreferences = {
    revision: number
    active_id: string | null
    templates: PersonalDesign[]
    layout_profiles: Record<string, DesignLayout>
}

export const maxDesigns = 24
export const designColorKeys = Object.keys(standardPalette('light')) as DesignColor[]
export const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

export function createPersonalDesign(base: DesignMode, name: string): PersonalDesign {
    return { id: crypto.randomUUID(), name, base, colors: standardPalette(base), layout: { ...standardLayout } }
}

function record(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function readDesignPreferences(value: unknown): DesignPreferences {
    const source = record(value)
    const templates: PersonalDesign[] = []
    const ids = new Set<string>()
    const validId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
    if (Array.isArray(source.templates)) {
        for (const candidate of source.templates.slice(0, maxDesigns)) {
            const item = record(candidate)
            if (typeof item.id !== 'string' || !validId.test(item.id) || ids.has(item.id)
                || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 64
                || (item.base !== 'light' && item.base !== 'dark')) continue
            const base = item.base
            const rawColors = record(item.colors)
            const colors = standardPalette(base)
            for (const key of designColorKeys) {
                if (isHex(rawColors[key])) colors[key] = rawColors[key]
            }
            const rawLayout = record(item.layout)
            const layout = Object.fromEntries(Object.entries(designSizes).map(([key, options]) => [
                key, options.find(option => option === rawLayout[key]) ?? standardLayout[key as keyof DesignLayout],
            ])) as DesignLayout
            ids.add(item.id)
            templates.push({ id: item.id, name: item.name, base, colors, layout })
        }
    }
    const revision = typeof source.revision === 'number' && Number.isSafeInteger(source.revision) && source.revision >= 0
        ? source.revision : 0
    const layout_profiles: Record<string,DesignLayout> = {}
    for (const [key, value] of Object.entries(record(source.layout_profiles)).slice(0,256)) {
        const [template, profile, extra] = key.split(':')
        if (extra !== undefined || !/^(?:ipad|desktop)-[1-9][0-9]{0,4}x[1-9][0-9]{0,4}$/.test(profile ?? '') ||
            !(ids.has(template) || ['standard-light','standard-dark','standard-auto'].includes(template))) continue
        const raw = record(value)
        if (!Object.entries(designSizes).every(([name, options]) => (options as readonly unknown[]).includes(raw[name]))) continue
        layout_profiles[key] = Object.fromEntries(Object.keys(designSizes).map(name=>[name,raw[name]])) as DesignLayout
    }
    return {
        revision,
        layout_profiles,
        active_id: typeof source.active_id === 'string' && ids.has(source.active_id) ? source.active_id : null,
        templates,
    }
}
