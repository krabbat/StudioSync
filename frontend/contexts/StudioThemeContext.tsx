'use client';

import React, { createContext, useContext } from 'react';
import { THEMES, Theme } from '@/lib/themes';

type StudioThemeContextType = {
    theme: Theme;
    studioName: string;
};

const StudioThemeContext = createContext<StudioThemeContextType | undefined>(undefined);

export function StudioThemeProvider({
    children,
    themeId = 'default',
    studioName
}: {
    children: React.ReactNode;
    themeId?: string;
    studioName: string;
}) {
    const currentTheme = THEMES[themeId] || THEMES.default;

    return (
        <StudioThemeContext.Provider value={{ theme: currentTheme, studioName }}>
            {children}
        </StudioThemeContext.Provider>
    );
}

export function useStudioTheme() {
    const context = useContext(StudioThemeContext);
    if (context === undefined) {
        throw new Error('useStudioTheme must be used within a StudioThemeProvider');
    }
    return context;
}
