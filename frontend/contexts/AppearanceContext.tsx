'use client'

import { createContext, useContext, useEffect, ReactNode } from 'react'
import { useUser } from './UserContext'
import { applyColorScheme, getStoredColorScheme, resolveColorScheme } from '@/lib/colors'
import type { ColorScheme } from '@/lib/colors'
import { useSettings } from '@/hooks/useSettings'
import { THEMES } from '@/lib/themes'

interface AppearanceContextType {
    theme: 'light' | 'dark' | 'auto'
    colorScheme: ColorScheme
    fontSize: 'small' | 'medium' | 'large'
    compactMode: boolean
}

const AppearanceContext = createContext<AppearanceContextType>({
    theme: 'light',
    colorScheme: 'blue',
    fontSize: 'medium',
    compactMode: false
})

export function AppearanceProvider({ children }: { children: ReactNode }) {
    const { currentUser } = useUser()
    const { studio } = useSettings()
    const studioTheme = THEMES[studio?.settings?.theme || 'default'] || THEMES.default
    const saved = currentUser?.preferences?.appearance
    const appearance: AppearanceContextType = {
        theme: saved?.theme === 'dark' || saved?.theme === 'auto' ? saved.theme : 'light',
        colorScheme: resolveColorScheme(saved?.color_scheme, getStoredColorScheme()),
        fontSize: saved?.font_size === 'small' || saved?.font_size === 'large' ? saved.font_size : 'medium',
        compactMode: saved?.compact_mode === true,
    }

    useEffect(() => {
        const root = document.documentElement
        for (const [key, value] of Object.entries(studioTheme.colors)) {
            root.style.setProperty(`--${key}`, value)
        }
    }, [studioTheme])

    useEffect(() => {
        // Only run on client-side
        if (typeof window === 'undefined') return

        // Apply theme
        if (appearance.theme === 'dark') {
            document.documentElement.classList.add('dark')
        } else if (appearance.theme === 'auto') {
            // Use system preference
            if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
                document.documentElement.classList.add('dark')
            } else {
                document.documentElement.classList.remove('dark')
            }
        } else {
            document.documentElement.classList.remove('dark')
        }

        // Apply color scheme
        applyColorScheme(appearance.colorScheme)

        // Apply font size
        const fontSizeMap = {
            small: '14px',
            medium: '16px',
            large: '18px'
        }
        document.documentElement.style.setProperty('--base-font-size', fontSizeMap[appearance.fontSize])

        // Apply compact mode
        if (appearance.compactMode) {
            document.documentElement.classList.add('compact-mode')
        } else {
            document.documentElement.classList.remove('compact-mode')
        }
    }, [appearance.theme, appearance.colorScheme, appearance.fontSize, appearance.compactMode])

    return (
        <AppearanceContext.Provider value={appearance}>
            {children}
        </AppearanceContext.Provider>
    )
}

export function useAppearance() {
    return useContext(AppearanceContext)
}
