'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useUser } from '@/contexts/UserContext'
import { Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'

export default function AuthGuard({ children }: { children: React.ReactNode }) {
    const { currentUser, isLoading, connectionError, checkAuth, logout } = useUser()
    const router = useRouter()
    const t = useTranslations('AppShell')
    const common = useTranslations('Common')

    useEffect(() => {
        if (!isLoading && !currentUser && !connectionError) {
            router.push('/login')
        }
    }, [currentUser, isLoading, connectionError, router])

    if (isLoading) {
        return (
            <div className="h-screen w-full flex items-center justify-center bg-gray-50">
                <div className="flex flex-col items-center gap-2">
                    <Loader2 className="w-8 h-8 text-[#F39C12] animate-spin" />
                    <p className="text-sm text-gray-500">{common('loading')}</p>
                </div>
            </div>
        )
    }

    if (!currentUser && connectionError) {
        return <div className="h-screen w-full flex items-center justify-center bg-gray-50">
            <div className="max-w-md p-6 text-center space-y-3">
                <p className="font-semibold">{t('connectionUnavailable')}</p>
                <p className="text-sm text-gray-600">{t('connectionRetryHint')}</p>
                <button type="button" className="border rounded-lg px-4 py-2" onClick={()=>void checkAuth()}>{t('retry')}</button>
                <button type="button" className="block mx-auto text-sm underline" onClick={logout}>{t('signOut')}</button>
            </div>
        </div>
    }
    if (!currentUser) return null

    return <>{children}</>
}
