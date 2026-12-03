import { StudioThemeProvider } from '@/contexts/StudioThemeContext';
import type { CSSProperties } from 'react';
import { THEMES } from '@/lib/themes';
import { notFound } from 'next/navigation';

async function getStudio(subdomain: string) {
    const baseUrl = process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL;
    const res = await fetch(`${baseUrl}/core/studios/by-subdomain/${subdomain}/`, {
        next: { revalidate: 60 }, // Cache for 1 minute
    });

    if (!res.ok) return null;
    return res.json();
}

export default async function StudioLayout({
    children,
    params,
}: {
    children: React.ReactNode;
    params: Promise<{ studio: string }>;
}) {
    const resolvedParams = await params;
    const studio = await getStudio(resolvedParams.studio);

    if (!studio) {
        notFound();
    }

    const themeId = studio.settings?.theme || 'default';

    const theme = THEMES[themeId] || THEMES.default;
    const variables = Object.fromEntries(
        Object.entries(theme.colors).map(([key, value]) => [`--${key}`, value]),
    ) as CSSProperties;

    return (
        <StudioThemeProvider themeId={themeId} studioName={studio.name}>
            <div style={variables} className="min-h-screen bg-background text-foreground transition-colors duration-300">
                {children}
            </div>
        </StudioThemeProvider>
    );
}
