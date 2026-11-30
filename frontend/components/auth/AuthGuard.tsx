'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useUser } from '@/contexts/UserContext'
import { Loader2 } from 'lucide-react'

export default function AuthGuard({ children }: { children: React.ReactNode }) {
    const { currentUser, isLoading, connectionError, checkAuth, logout } = useUser()
    const router = useRouter()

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
                    <p className="text-sm text-gray-500">Loading...</p>
                </div>
            </div>
        )
    }

    if (!currentUser && connectionError) {
        return <div className="h-screen w-full flex items-center justify-center bg-gray-50">
            <div className="max-w-md p-6 text-center space-y-3">
                <p className="font-semibold">StudioSync ist momentan nicht erreichbar.</p>
                <p className="text-sm text-gray-600">Die Anmeldung bleibt gespeichert. Sobald die Verbindung wieder verfügbar ist, wird sie erneut geprüft.</p>
                <button type="button" className="border rounded-lg px-4 py-2" onClick={()=>void checkAuth()}>Erneut versuchen</button>
                <button type="button" className="block mx-auto text-sm underline" onClick={logout}>Abmelden</button>
            </div>
        </div>
    }
    if (!currentUser) return null

    return <>{children}</>
}
