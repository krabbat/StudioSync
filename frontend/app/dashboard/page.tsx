'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useUser } from '@/contexts/UserContext'

// The deployed root and login already target /dashboard. Redirect before
// mounting statistics. All supported account roles start at the studio.
export default function DashboardEntry() {
    const { currentUser, isLoading } = useUser()
    const router = useRouter()
    useEffect(() => {
        if (isLoading || !currentUser) return
        router.replace('/dashboard/studios')
    }, [currentUser, isLoading, router])
    return null
}
