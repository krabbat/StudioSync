'use client'

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useUser } from './UserContext'
import { colorSchemes, resolveColorScheme, type ColorScheme } from '@/lib/colors'
import { readDesignPreferences } from '@/lib/designPreferences'
import { useResolutionProfile } from '@/hooks/useResolutionProfile'
import { resolveProfileLayout } from '@/lib/resolutionProfile.mjs'
import { designLayoutVariables, designVariables, standardLayout, standardPalette, type DesignLayout, type DesignMode } from '@/lib/designTemplates'

interface AppearanceContextType {
    mode: DesignMode
    theme: DesignMode | 'auto'
    colorScheme: ColorScheme
    fontSize: DesignLayout['fontSize']
    compactMode: boolean
}

const AppearanceContext = createContext<AppearanceContextType>({
    mode: 'light',
    theme: 'light',
    colorScheme: 'blue',
    fontSize: 'medium',
    compactMode: false,
})

export function AppearanceProvider({ children }: { children: ReactNode }) {
    const { currentUser } = useUser()
    const saved = currentUser?.preferences?.appearance
    const savedDesign = currentUser?.preferences?.studiosync_design
    const designs = useMemo(() => readDesignPreferences(savedDesign), [savedDesign])
    const activeDesign = designs.templates.find(design => design.id === designs.active_id)
    const activeColors = activeDesign?.colors
    const profile = useResolutionProfile()
    const [systemDark, setSystemDark] = useState(false)
    const theme = saved?.theme === 'dark' || saved?.theme === 'auto' ? saved.theme : 'light'
    const fallbackLayout = useMemo<DesignLayout>(()=>activeDesign?.layout ?? {
        ...standardLayout, fontSize: saved?.font_size === 'small' || saved?.font_size === 'large' ? saved.font_size : 'medium',
        spacing: saved?.compact_mode === true ? 'compact' : 'normal',
    },[activeDesign?.layout,saved?.font_size,saved?.compact_mode])
    const activeLayout = resolveProfileLayout(designs.layout_profiles, activeDesign?.id ?? 'standard-'+theme, profile, fallbackLayout)
    const hasSavedScheme = typeof saved?.color_scheme === 'string' && Object.hasOwn(colorSchemes, saved.color_scheme)
    const appearance: AppearanceContextType = {
        mode: activeDesign?.base ?? (theme === 'auto' ? (systemDark ? 'dark' : 'light') : theme),
        theme,
        colorScheme: resolveColorScheme(saved?.color_scheme),
        fontSize: activeLayout.fontSize,
        compactMode: activeLayout.spacing === 'compact',
    }

    useEffect(() => {
        if (theme !== 'auto') return
        const media = window.matchMedia('(prefers-color-scheme: dark)')
        const sync = () => setSystemDark(media.matches)
        sync()
        media.addEventListener('change', sync)
        return () => media.removeEventListener('change', sync)
    }, [theme])

    const { mode, compactMode, colorScheme, fontSize } = appearance
    useEffect(() => {
        const root = document.documentElement
        const scheme = mode === 'light' || hasSavedScheme ? colorScheme : undefined
        const properties = {
            ...designVariables(activeColors ?? standardPalette(mode, scheme), mode),
            ...designLayoutVariables(activeLayout, mode),
        }
        root.classList.add('design-template')
        root.classList.toggle('dark', mode === 'dark')
        root.classList.toggle('compact-mode', activeLayout.spacing === 'compact')
        for (const [key, value] of Object.entries(properties)) root.style.setProperty(key, value)
        return () => {
            root.classList.remove('design-template', 'dark', 'compact-mode')
            for (const key of Object.keys(properties)) root.style.removeProperty(key)
        }
    }, [mode, compactMode, colorScheme, fontSize, hasSavedScheme, activeColors, activeLayout])

    return <AppearanceContext.Provider value={appearance}>{children}</AppearanceContext.Provider>
}

export function useAppearance() {
    return useContext(AppearanceContext)
}
