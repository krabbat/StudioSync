'use client'

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { refreshAccessToken } from '@/services/tokenRefresh.mjs'
import { clearMaterialThumbnailCache } from '@/lib/materialThumbnailCache'

export type UserRole = 'admin' | 'teacher' | 'student' | 'parent'

export interface User {
    id: string
    email: string
    first_name: string
    last_name: string
    full_name: string
    initials: string
    role: UserRole
    avatar: string | null
    personal_studio_cover?: string | null
    timezone: string
    is_staff: boolean
    preferences?: Record<string, any>
    phone?: string
    bio?: string
    instrument?: string
    studio?: { id: string; name: string;[key: string]: any }
    student_profile?: { id: string;[key: string]: any }
    family_access?: boolean
    teacher_profile?: { id: string; studio?: { id: string };[key: string]: any }
}

interface UserContextType {
    currentUser: User | null
    isLoading: boolean
    connectionError: boolean
    login: (email: string, pass: string, otp?: string) => Promise<void>
    logout: () => void
    checkAuth: () => Promise<void>
    setCurrentUser: (user: User | null) => void
}

const UserContext = createContext<UserContextType | undefined>(undefined)

// API URL configuration
// API URL configuration
const API_URL = process.env.NEXT_PUBLIC_API_URL || '/api'

export function UserProvider({ children }: { children: React.ReactNode }) {
    const [currentUser, setCurrentUser] = useState<User | null>(null)
    const [isLoading, setIsLoading] = useState(true)
    const router = useRouter()
    const [connectionError, setConnectionError] = useState(false)
    const authCheck = useRef<Promise<void> | null>(null)
    const generation = useRef(0)

    const checkAuth = useCallback(async () => {
        if (typeof window === 'undefined') return
        if (authCheck.current) return authCheck.current
        const version = generation.current
        const check = async () => {
            const token = localStorage.getItem('accessToken')
            const refresh = localStorage.getItem('refreshToken')
            if (!token && !refresh) {
                if (generation.current === version) {
                    clearMaterialThumbnailCache()
                    setCurrentUser(null); setConnectionError(false); setIsLoading(false)
                }
                return
            }
            try {
                let access = token || await refreshAccessToken()
                const me = (value:string) => fetch(API_URL + '/auth/me/', {
                    headers: { Authorization: 'Bearer ' + value },
                    credentials: 'include', cache: 'no-store',
                    signal: AbortSignal.timeout(15000)
                })
                let res = await me(access)
                if (res.status === 401) {
                    access = await refreshAccessToken(access)
                    res = await me(access)
                }
                if (!res.ok) throw Object.assign(new Error('Sitzungsprüfung fehlgeschlagen'), {status:res.status})
                const userData = await res.json()
                if (generation.current !== version || !localStorage.getItem('refreshToken')) return
                setCurrentUser(userData);setConnectionError(false)
            } catch (error:any) {
                if (generation.current !== version) return
                if (error?.status === 401 || error?.status === 403) {
                    // Only invalidate this session; another tab may have logged in.
                    if (localStorage.getItem('refreshToken') === refresh || !localStorage.getItem('refreshToken')) {
                        localStorage.removeItem('accessToken')
                        localStorage.removeItem('refreshToken')
                        clearMaterialThumbnailCache()
                        setCurrentUser(null);setConnectionError(false)
                    } else {
                        setConnectionError(true)
                    }
                } else {
                    // Network outage or server restart is not a logout.
                    setConnectionError(true)
                }
            } finally {
                if (generation.current === version) setIsLoading(false)
            }
        }
        const promise = check().finally(() => { if (authCheck.current === promise) authCheck.current = null })
        authCheck.current = promise
        return promise
    }, [])

    useEffect(() => {
        void checkAuth()
        const resume = () => { if (document.visibilityState === 'visible') void checkAuth() }
        const storageChanged = (event:StorageEvent) => {
            if (event.key === 'refreshToken' && !localStorage.getItem('refreshToken')) {
                generation.current++
                clearMaterialThumbnailCache()
                setCurrentUser(null);setConnectionError(false);setIsLoading(false)
            } else if (event.key === 'accessToken') resume()
        }
        window.addEventListener('online', resume)
        window.addEventListener('focus', resume)
        document.addEventListener('visibilitychange', resume)
        window.addEventListener('storage', storageChanged)
        const interval = window.setInterval(resume, 5*60*1000)
        return () => {
            window.removeEventListener('online',resume)
            window.removeEventListener('focus',resume)
            document.removeEventListener('visibilitychange',resume)
            window.removeEventListener('storage',storageChanged)
            window.clearInterval(interval)
        }
    }, [checkAuth])

    const login = async (email: string, pass: string, otp?:string) => {
        if (typeof window === 'undefined') return

        generation.current++
        setIsLoading(true)
        setConnectionError(false)
        try {
            const res = await fetch(`${API_URL}/auth/token/`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ email, password: pass, otp })
            })

            if (!res.ok) {
                const error = await res.json()
                throw Object.assign(new Error(typeof error.detail==='string'?error.detail:'Anmeldung fehlgeschlagen'), {code:error.code})
            }

            const data = await res.json()
            localStorage.setItem('accessToken', data.access)
            localStorage.setItem('refreshToken', data.refresh)

            if (authCheck.current) await authCheck.current
            await checkAuth()
            router.push('/dashboard')
        } catch (error) {
            setIsLoading(false)
            throw error
        }
    }

    const logout = () => {
        if (typeof window === 'undefined') return

        generation.current++
        const refresh = localStorage.getItem('refreshToken')
        localStorage.removeItem('accessToken')
        localStorage.removeItem('refreshToken')
        clearMaterialThumbnailCache()
        setCurrentUser(null)
        setConnectionError(false)
        setIsLoading(false)
        if (refresh) void fetch(API_URL + '/auth/token/logout/', {
            method:'POST', headers:{'Content-Type':'application/json'},
            body:JSON.stringify({refresh}), credentials:'include', keepalive:true
        }).catch(() => {})
        router.push('/login')
    }

    return (
        <UserContext.Provider value={{ currentUser, isLoading, connectionError, login, logout, checkAuth, setCurrentUser }}>
            {children}
        </UserContext.Provider>
    )
}

export function useUser() {
    const context = useContext(UserContext)
    if (context === undefined) {
        throw new Error('useUser must be used within a UserProvider')
    }
    return context
}

