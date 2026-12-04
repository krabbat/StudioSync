'use client'

import { useState, useEffect, useCallback } from 'react'
import { X, RefreshCw, Download, ChevronDown, ChevronUp, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react'
import api from '@/services/api'
import { useUser } from '@/contexts/UserContext'
import { Button } from '@/components/ui/button'

interface UpdateInfo {
    current_version: string
    latest_version: string
    update_available: boolean
    release_notes: string | null
    download_url: string | null
    manifest_url: string
    error: string | null
}

type UpdateState = 'idle' | 'checking' | 'updating' | 'success' | 'error'

const DISMISSED_KEY = 'studiosync_update_dismissed'

export default function UpdateBanner() {
    const { currentUser } = useUser()
    const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)
    const [updateState, setUpdateState] = useState<UpdateState>('idle')
    const [updateOutput, setUpdateOutput] = useState<string | null>(null)
    const [showNotes, setShowNotes] = useState(false)
    const [dismissed, setDismissed] = useState(false)

    // Only admins see this
    const isAdmin = currentUser?.role === 'admin'

    const checkForUpdates = useCallback(async () => {
        if (!isAdmin) return
        try {
            setUpdateState('checking')
            const res = await api.get('/system/update/status/')
            setUpdateInfo(res.data)
        } catch {
            // Silently ignore — update checks are non-critical
        } finally {
            setUpdateState('idle')
        }
    }, [isAdmin])

    useEffect(() => {
        if (!isAdmin) return
        // Check on mount, then every hour
        checkForUpdates()
        const interval = setInterval(checkForUpdates, 60 * 60 * 1000)
        return () => clearInterval(interval)
    }, [isAdmin, checkForUpdates])

    // Reset dismissal when a new version is detected
    useEffect(() => {
        if (!updateInfo?.update_available) return
        const lastDismissed = localStorage.getItem(DISMISSED_KEY)
        if (lastDismissed === updateInfo.latest_version) {
            setDismissed(true)
        } else {
            setDismissed(false)
        }
    }, [updateInfo?.latest_version, updateInfo?.update_available])

    const handleDismiss = () => {
        if (updateInfo?.latest_version) {
            localStorage.setItem(DISMISSED_KEY, updateInfo.latest_version)
        }
        setDismissed(true)
    }

    const handleUpdate = async () => {
        if (!window.confirm(
            `This will update StudioSync to v${updateInfo?.latest_version} and restart the server.\n\nThe app may be briefly unavailable. Continue?`
        )) return

        setUpdateState('updating')
        setUpdateOutput(null)

        try {
            const res = await api.post('/system/update/perform/')
            setUpdateOutput(res.data.output || null)
            if (res.data.success) {
                setUpdateState('success')
                // Refresh update info after a short delay so the banner re-evaluates
                setTimeout(checkForUpdates, 3000)
            } else {
                setUpdateState('error')
            }
        } catch (err: any) {
            const msg = err?.response?.data?.output || err?.response?.data?.detail || String(err)
            setUpdateOutput(msg)
            setUpdateState('error')
        }
    }

    // Don't render anything if not admin, no update, or dismissed
    if (!isAdmin || !updateInfo?.update_available || dismissed) return null

    const isWorking = updateState === 'updating'

    return (
        <div className="bg-information-soft text-foreground border-b border-information/30 px-4 py-3 relative z-30">
            <div className="max-w-screen-xl mx-auto">
                {/* Main row */}
                <div className="flex items-center gap-3 flex-wrap">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                        <RefreshCw className="w-4 h-4 flex-shrink-0 opacity-80" />
                        <span className="text-sm font-medium truncate">
                            StudioSync{' '}
                            <span className="font-bold">v{updateInfo.latest_version}</span>{' '}
                            is available
                            <span className="hidden sm:inline text-muted-foreground ml-1">
                                — you're on v{updateInfo.current_version}
                            </span>
                        </span>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                        {/* Release notes toggle */}
                        {updateInfo.release_notes && (
                            <button
                                onClick={() => setShowNotes(n => !n)}
                                className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 flex items-center gap-0.5 transition-colors"
                            >
                                {showNotes ? 'Hide' : 'What\'s new'}
                                {showNotes ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            </button>
                        )}

                        {/* External download link (shown alongside the update button) */}
                        {updateInfo.download_url && (
                            <a
                                href={updateInfo.download_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                                title="View release on GitHub"
                            >
                                <Download className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Release</span>
                            </a>
                        )}

                        {/* One-click update */}
                        {updateState === 'success' ? (
                            <span className="flex items-center gap-1 text-xs font-semibold text-success">
                                <CheckCircle2 className="w-4 h-4" />
                                Updated!
                            </span>
                        ) : updateState === 'error' ? (
                            <span className="flex items-center gap-1 text-xs font-semibold text-error">
                                <AlertTriangle className="w-4 h-4" />
                                Failed — see output below
                            </span>
                        ) : (
                            <Button
                                size="sm"
                                onClick={handleUpdate}
                                disabled={isWorking}
                                className="bg-card text-information hover:bg-information-soft font-semibold text-xs h-7 px-3 shadow-design disabled:opacity-60"
                            >
                                {isWorking ? (
                                    <>
                                        <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                                        Updating…
                                    </>
                                ) : (
                                    'Update now'
                                )}
                            </Button>
                        )}

                        {/* Dismiss */}
                        {!isWorking && updateState !== 'success' && (
                            <button
                                onClick={handleDismiss}
                                className="text-muted-foreground hover:text-foreground transition-colors ml-1"
                                title="Dismiss"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        )}
                    </div>
                </div>

                {/* Release notes (collapsible) */}
                {showNotes && updateInfo.release_notes && (
                    <div className="mt-3 text-sm text-foreground bg-card rounded-design-control px-4 py-3 whitespace-pre-wrap leading-relaxed border border-border">
                        {updateInfo.release_notes}
                    </div>
                )}

                {/* Update output (shown after attempt) */}
                {updateOutput && (
                    <div className={`mt-3 text-xs font-mono rounded-design-control px-4 py-3 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto border ${
                        updateState === 'error'
                            ? 'bg-error-soft text-error border-error/30'
                            : 'bg-card text-foreground border-border'
                    }`}>
                        {updateOutput}
                    </div>
                )}
            </div>
        </div>
    )
}
