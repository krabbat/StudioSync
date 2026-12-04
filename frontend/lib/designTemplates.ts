import { colorSchemes, type ColorScheme } from './colors'

export type DesignMode = 'light' | 'dark'

const light = {
    page: '#faf7f2',
    text: '#1c1309',
    secondaryText: '#655849',
    surface: '#ffffff',
    surfaceText: '#1c1309',
    raised: '#f8fafc',
    raisedText: '#302519',
    border: '#e2e8f0',
    primary: '#3498db',
    primaryText: '#000000',
    accent: '#c17c2e',
    selection: '#f0e8d8',
    selectionText: '#4d2d0b',
    header: '#faf7f2',
    headerText: '#1c1309',
    headerIcon: '#7a6145',
    navigation: '#1c1309',
    navigationText: '#faf7f2',
    navigationActive: '#d6974e',
    navigationHighlight: '#37220e',
    success: '#166534',
    warning: '#92400e',
    error: '#b91c1c',
    information: '#1e40af',
}

export type DesignPalette = { [K in keyof typeof light]: string }
export type DesignColor = keyof DesignPalette

const dark: DesignPalette = {
    page: '#11131b',
    text: '#f1f5f9',
    secondaryText: '#aeb9ca',
    surface: '#1e2130',
    surfaceText: '#f1f5f9',
    raised: '#2a3041',
    raisedText: '#edf2fa',
    border: '#435069',
    primary: '#79b9e8',
    primaryText: '#000000',
    accent: '#e0aa69',
    selection: '#3e332a',
    selectionText: '#ffe0b6',
    header: '#1e2130',
    headerText: '#f1f5f9',
    headerIcon: '#b7c3d6',
    navigation: '#13151f',
    navigationText: '#f1f5f9',
    navigationActive: '#e0aa69',
    navigationHighlight: '#302b2a',
    success: '#86efac',
    warning: '#fcd34d',
    error: '#fca5a5',
    information: '#93c5fd',
}

export const standardPalettes = {
    light: Object.freeze(light),
    dark: Object.freeze(dark),
} as const

export function hexChannels(hex: string) {
    return [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16))
}

function luminance(hex: string) {
    const [r, g, b] = hexChannels(hex).map(channel => {
        const value = channel / 255
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
    })
    return r * 0.2126 + g * 0.7152 + b * 0.0722
}

export function contrastRatio(first: string, second: string) {
    const a = luminance(first) + 0.05
    const b = luminance(second) + 0.05
    return Math.max(a, b) / Math.min(a, b)
}

export function contrastingText(background: string) {
    return contrastRatio(background, '#000000') >= contrastRatio(background, '#ffffff')
        ? '#000000' : '#ffffff'
}

function mix(base: string, toward: string, amount: number) {
    const target = hexChannels(toward)
    return '#' + hexChannels(base).map((channel, index) =>
        Math.round(channel + (target[index] - channel) * amount).toString(16).padStart(2, '0')
    ).join('')
}

function readableColor(color: string, background: string, minimum: number) {
    const target = contrastingText(background)
    for (let step = 0; step < 10; step++) {
        const candidate = mix(color, target, step / 10)
        if (contrastRatio(candidate, background) >= minimum) return candidate
    }
    return target
}

function hslChannels(hex: string) {
    const [r, g, b] = hexChannels(hex).map(channel => channel / 255)
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const difference = max - min
    const lightness = (max + min) / 2
    const saturation = difference === 0 ? 0 : difference / (1 - Math.abs(2 * lightness - 1))
    let hue = 0
    if (difference) {
        if (max === r) hue = (g - b) / difference
        else if (max === g) hue = 2 + (b - r) / difference
        else hue = 4 + (r - g) / difference
    }
    return `${((hue * 60 + 360) % 360).toFixed(2)} ${(saturation * 100).toFixed(2)}% ${(lightness * 100).toFixed(2)}%`
}

export function standardPalette(mode: DesignMode, scheme?: ColorScheme): DesignPalette {
    return {
        ...standardPalettes[mode],
        ...(scheme ? { primary: colorSchemes[scheme].primary, primaryText: contrastingText(colorSchemes[scheme].primary) } : {}),
    }
}

export function designVariables(palette: DesignPalette, mode: DesignMode) {
    const { primaryText } = palette
    const hover = mix(palette.primary, luminance(primaryText) < luminance(palette.primary) ? '#ffffff' : '#000000', 0.12)
    const accentText = readableColor(palette.primary, palette.surface, 4.5)
    const focus = readableColor(palette.primary, palette.surface, 3)
    const controlBorder = readableColor(palette.border, palette.surface, 3)
    const lightMedia = mode === 'light'
    const mediaStage = lightMedia && palette.page === light.page ? '#171717' : palette.page
    const mediaPanel = lightMedia && palette.surface === light.surface ? '#1e293b' : palette.surface
    const mediaControl = lightMedia && palette.raised === light.raised ? '#334155' : palette.raised
    const mediaText = readableColor(palette.surfaceText, mediaPanel, 4.5)
    const mediaControlText = readableColor(mediaText, mediaControl, 4.5)
    const colorValues = {
        background: palette.page,
        foreground: palette.text,
        card: palette.surface,
        'card-foreground': palette.surfaceText,
        popover: palette.surface,
        'popover-foreground': palette.surfaceText,
        primary: palette.primary,
        'primary-foreground': primaryText,
        secondary: palette.raised,
        'secondary-foreground': palette.raisedText,
        muted: palette.raised,
        'muted-foreground': palette.secondaryText,
        accent: palette.selection,
        'accent-foreground': palette.selectionText,
        border: palette.border,
        input: controlBorder,
        ring: focus,
        destructive: palette.error,
        'destructive-foreground': contrastingText(palette.error),
        success: palette.success,
        'success-foreground': contrastingText(palette.success),
        warning: palette.warning,
        'warning-foreground': contrastingText(palette.warning),
        information: palette.information,
        'information-foreground': contrastingText(palette.information),
    }
    const semantic = Object.fromEntries(Object.entries(colorValues).map(([name, value]) => [`--${name}`, hslChannels(value)]))
    const statusTints = Object.fromEntries(
        (['success', 'warning', 'error', 'information'] as const).map(name => [
            `--design-${name}-soft`, hslChannels(mix(palette.surface, palette[name], mode === 'dark' ? 0.13 : 0.09)),
        ]),
    )
    // Stable category identity, with tint and ink contrast derived from the
    // selected template instead of light-only Tailwind colors in each page.
    const categoryColors = Object.fromEntries(
        Object.entries({ violet: '#7c3aed', teal: '#0f766e', rose: '#be123c', pink: '#be185d', cyan: '#0e7490' }).flatMap(([name, hue]) => {
            const color = mix(hue, palette.primary, 0.18)
            const surface = mix(palette.surface, color, mode === 'dark' ? 0.16 : 0.09)
            return [
                [`--design-category-${name}`, hslChannels(readableColor(color, surface, 4.5))],
                [`--design-category-${name}-soft`, hslChannels(surface)],
            ]
        }),
    )
    return {
        ...semantic,
        ...statusTints,
        ...categoryColors,
        '--color-primary': palette.primary,
        '--color-primary-hover': hover,
        '--color-primary-light': mix(palette.surface, palette.primary, 0.15),
        '--color-primary-dark': accentText,
        '--design-primary-dark-foreground': hslChannels(contrastingText(accentText)),
        '--design-primary-text': hslChannels(accentText),
        '--design-accent': hslChannels(palette.accent),
        '--dashboard-header-background': palette.header,
        '--dashboard-header-border': mode === 'light' && palette.border === light.border ? '#e3d4bc' : palette.border,
        '--dashboard-header-text': palette.headerText,
        '--dashboard-header-muted': palette.headerIcon,
        '--dashboard-header-faint': palette.headerIcon,
        '--dashboard-header-accent': readableColor(palette.accent, palette.header, 4.5),
        '--dashboard-header-accent-foreground': contrastingText(readableColor(palette.accent, palette.header, 4.5)),
        '--dashboard-header-accent-soft': mix(palette.header, palette.accent, 0.1),
        '--dashboard-header-card': mix(palette.header, palette.headerText, 0.07),
        '--dashboard-header-hover': mix(palette.header, palette.headerText, 0.07),
        '--dashboard-sidebar-background': palette.navigation,
        '--dashboard-sidebar-border': mix(palette.navigation, palette.navigationText, 0.13),
        '--dashboard-sidebar-accent': palette.navigationActive,
        '--dashboard-sidebar-accent-soft': palette.navigationHighlight,
        '--dashboard-sidebar-text': palette.navigationText,
        '--dashboard-sidebar-muted': mix(palette.navigationText, palette.navigation, 0.23),
        '--dashboard-sidebar-hover': mix(palette.navigation, palette.navigationText, 0.11),
        '--dashboard-sidebar-badge': mix(palette.navigation, palette.navigationActive, 0.2),
        '--design-media-stage': mediaStage,
        '--design-media-stage-text': contrastingText(mediaStage),
        '--design-media-panel': mediaPanel,
        '--design-media-text': mediaText,
        '--design-media-control': mediaControl,
        '--design-media-control-text': mediaControlText,
        '--design-media-hover': mix(mediaControl, mediaControlText, 0.1),
        '--design-media-border': readableColor(palette.border, mediaControl, 3),
        '--design-media-error': readableColor(palette.error, mediaPanel, 4.5),
        '--design-media-success': readableColor(palette.success, mediaControl, 4.5),
        '--design-calendar-chrome': mode === 'light' && palette.raised === light.raised ? '#e2e8f0' : palette.raised,
        '--dashboard-shell-background': palette.page,
    }
}

export const designSizes = {
    fontSize: ['small', 'medium', 'large'],
    radius: ['low', 'medium', 'high'],
    shadow: ['none', 'subtle', 'normal', 'strong'],
    spacing: ['compact', 'normal', 'spacious'],
} as const

export type DesignLayout = {
    [K in keyof typeof designSizes]: typeof designSizes[K][number]
}

export const standardLayout: DesignLayout = {
    fontSize: 'medium',
    radius: 'medium',
    shadow: 'normal',
    spacing: 'normal',
}

export function designLayoutVariables(layout: DesignLayout, mode: DesignMode) {
    const radius = { low: 0.6, medium: 1, high: 1.4 }[layout.radius]
    const shadow = { none: 0, subtle: 0.5, normal: 1, strong: 1.7 }[layout.shadow]
    const opacity = shadow * (mode === 'dark' ? 0.22 : 0.09)
    return {
        '--base-font-size': { small: '14px', medium: '16px', large: '18px' }[layout.fontSize],
        '--design-type-scale': String({ small: 0.9, medium: 1, large: 1.12 }[layout.fontSize]),
        '--radius': `${0.75 * radius}rem`,
        '--design-control-radius': `${0.75 * radius}rem`,
        '--design-group-radius': `${1 * radius}rem`,
        '--design-panel-radius': `${1.5 * radius}rem`,
        '--design-density': String({ compact: 0.75, normal: 1, spacious: 1.25 }[layout.spacing]),
        '--design-shadow': `0 1px 3px rgb(0 0 0 / ${opacity})`,
        '--design-shadow-raised': `0 8px 20px rgb(0 0 0 / ${opacity})`,
        '--design-shadow-inset': `inset 0 1px 3px rgb(0 0 0 / ${opacity})`,
    }
}

export function designContrastIssues(palette: DesignPalette, mode: DesignMode) {
    const pairs: Array<{ foreground: DesignColor; background: DesignColor; minimum: number }> = [
        { foreground: 'text', background: 'page', minimum: 4.5 },
        { foreground: 'text', background: 'page', minimum: 3 },
        { foreground: 'secondaryText', background: 'page', minimum: 4.5 },
        { foreground: 'secondaryText', background: 'raised', minimum: 4.5 },
        { foreground: 'surfaceText', background: 'surface', minimum: 4.5 },
        { foreground: 'raisedText', background: 'raised', minimum: 4.5 },
        { foreground: 'primaryText', background: 'primary', minimum: 4.5 },
        { foreground: 'selectionText', background: 'selection', minimum: 4.5 },
        { foreground: 'headerText', background: 'header', minimum: 4.5 },
        { foreground: 'headerIcon', background: 'header', minimum: 3 },
        { foreground: 'navigationText', background: 'navigation', minimum: 4.5 },
        { foreground: 'navigationActive', background: 'navigationHighlight', minimum: 4.5 },
        ...(palette.border !== standardPalettes[mode].border ? [{ foreground: 'border' as const, background: 'surface' as const, minimum: 3 }] : []),
        ...(['success', 'warning', 'error', 'information'] as const).map(foreground => ({
            foreground, background: 'surface' as const, minimum: 4.5,
        })),
    ]
    return pairs.flatMap(({ foreground, background, minimum }) => {
        const color = palette[foreground]
        const base = palette[background]
        const isStatus = ['success', 'warning', 'error', 'information'].includes(foreground)
        const surface = isStatus ? mix(base, color, mode === 'dark' ? 0.13 : 0.09) : base
        const ratio = contrastRatio(color, surface)
        if (ratio >= minimum) return []
        return [{ foreground, background, ratio, minimum, suggested: readableColor(color, surface, minimum) }]
    })
}
