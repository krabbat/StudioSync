import './globals.css'
import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import { Providers } from '@/components/Providers'
import GoogleCastScript from '@/components/GoogleCastScript'
import {NextIntlClientProvider} from 'next-intl';
import {getLocale} from 'next-intl/server';

const inter = Inter({ subsets: ['latin'] })

export const metadata: Metadata = {
    title: 'StudioSync - Music Studio Management',
    description: 'Sync your studio, students, and schedule — all in one place',
    icons: {
        icon: process.env.NODE_ENV === 'development' ? '/logo-dev.svg' : '/logo.png',
        apple: '/logo.png'
    }
}

export const viewport = {
    width: 'device-width',
    initialScale: 1,
    maximumScale: 1,
    userScalable: false,
}

export default async function RootLayout({
    children,
}: {
    children: React.ReactNode
}) {
    const locale = await getLocale()

    return (
        <html lang={locale} suppressHydrationWarning>
            <body className={`${inter.className} antialiased`} suppressHydrationWarning>
                <NextIntlClientProvider>
                    <Providers>
                        {children}
                    </Providers>
                </NextIntlClientProvider>
                <GoogleCastScript />
            </body>
        </html>
    )
}
