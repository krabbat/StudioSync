'use client'

import { useEffect, useState, type ImgHTMLAttributes } from 'react'
import { proxyFileUrl, isPublicMediaPath } from '@/lib/utils'
import { refreshAccessToken } from '@/services/tokenRefresh.mjs'
import { useUser } from '@/contexts/UserContext'

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src?: string | null }

/** Never place session tokens in image URLs. Fetch only our own private media. */
export default function PrivateImage({ src, ...props }: Props) {
    const { currentUser } = useUser()
    const path = proxyFileUrl(src || null)
    const privatePath = !!path && path.startsWith('/media/') && !isPublicMediaPath(path)
    const [loaded, setLoaded] = useState<{ path: string; user: string; url: string } | null>(null)
    const userId = String(currentUser?.id || '')
    useEffect(() => {
        if (!privatePath || !path || !userId) return
        let active = true
        let objectUrl: string | undefined
        const controller = new AbortController()
        const get = (token: string) => fetch(path!, {
            headers: { Authorization: 'Bearer ' + token },
            cache: 'no-store', signal: controller.signal,
        })
        async function load() {
            try {
                let token = localStorage.getItem('accessToken') || await refreshAccessToken()
                let response = await get(token)
                if (response.status === 401 && active) {
                    token = await refreshAccessToken(token)
                    response = await get(token)
                }
                if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) return
                const blob = await response.blob()
                if (!active) return
                objectUrl = URL.createObjectURL(blob)
                setLoaded({ path: path!, user: userId, url: objectUrl })
            } catch {
                // Missing or unauthorized photos are not retried indefinitely.
            }
        }
        void load()
        return () => {
            active = false
            controller.abort()
            if (objectUrl) URL.revokeObjectURL(objectUrl)
        }
    }, [path, privatePath, userId])
    const display = privatePath
        ? (loaded?.path === path && loaded.user === userId ? loaded.url : undefined)
        : path || undefined
    return <img {...props} src={display} />
}
