'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useUser } from './UserContext'
import { getStoredColorScheme, resolveColorScheme, type ColorScheme } from '@/lib/colors'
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
    const [systemDark, setSystemDark] = useState(false)
    const theme = saved?.theme === 'dark' || saved?.theme === 'auto' ? saved.theme : 'light'
    const hasSavedScheme = typeof saved?.color_scheme === 'string' && saved.color_scheme !== 'default'
    const appearance: AppearanceContextType = {
        mode: theme === 'auto' ? (systemDark ? 'dark' : 'light') : theme,
        theme,
        colorScheme: resolveColorScheme(saved?.color_scheme, getStoredColorScheme()),
        fontSize: saved?.font_size === 'small' || saved?.font_size === 'large' ? saved.font_size : 'medium',
        compactMode: saved?.compact_mode === true,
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
            ...designVariables(standardPalette(mode, scheme), mode),
            ...designLayoutVariables({ ...standardLayout, fontSize, spacing: compactMode ? 'compact' : 'normal' }, mode),
        }
        root.classList.add('design-template')
        root.classList.toggle('dark', mode === 'dark')
        root.classList.toggle('compact-mode', compactMode)
        for (const [key, value] of Object.entries(properties)) root.style.setProperty(key, value)
        return () => {
            root.classList.remove('design-template', 'dark', 'compact-mode')
            for (const key of Object.keys(properties)) root.style.removeProperty(key)
        }
    }, [mode, compactMode, colorScheme, fontSize, hasSavedScheme])

    return <AppearanceContext.Provider value={appearance}>{children}</AppearanceContext.Provider>
}

export function useAppearance() {
    return useContext(AppearanceContext)
}
