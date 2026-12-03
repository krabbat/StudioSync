'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useUser } from '@/contexts/UserContext'

// The deployed root and login already target /dashboard. Redirect before
// mounting any financial or student statistics; retain the learner dashboard.
export default function DashboardEntry() {
    const { currentUser, isLoading } = useUser()
    const router = useRouter()
    useEffect(() => {
        if (isLoading || !currentUser) return
        router.replace(currentUser.role === 'admin' || currentUser.role === 'teacher'
            ? '/dashboard/studios'
            : '/dashboard/overview')
    }, [currentUser, isLoading, router])
    return null
}
