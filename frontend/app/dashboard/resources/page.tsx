'use client'

import { useLocale, useTranslations } from 'next-intl'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useState, useRef, useCallback, useEffect } from 'react'
import { useUser } from '@/contexts/UserContext'
import { possessiveName } from '@/lib/materialLabels.mjs'
import { materialDownloadName, materialError, materialPath, safeMaterialLink, type MaterialFile, type MaterialFolder } from '@/lib/materialManager'
import MaterialManager from './MaterialManager'
import { MaterialPreview } from './MaterialDialogs'
import { useResources } from '@/hooks/useDashboardData'
import { fetchAllLibraryPages, filterLibraryResources, isGlobalLibraryView } from '@/lib/materialLibrary.mjs'
import api from '@/services/api'
import { toast } from 'react-hot-toast'
import {
    FileText,
    Music,
    Video,
    Link as LinkIcon,
    Download,
    Upload,
    Loader2,
    Image as ImageIcon,
    File,
    Trash,
    Search,
    X,
    Plus,
    ExternalLink,
    Grid,
    BookOpen,
    Sparkles,
    Folder,
    FolderOpen,
    FolderPlus,
    ChevronRight,
    Home,
    MoreVertical,
    MoveRight,
    CheckCircle2,
    AlertCircle,
    CloudUpload,
    Target,
    Share2,
    Mail,
    Columns2,
    Eye,
    Pencil,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { downloadAuthenticatedFile } from '@/lib/utils'
import { shareProtectedResource, shareFilesOrDownload } from '@/lib/shareFile'

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

type ResourceType = 'pdf' | 'audio' | 'video' | 'image' | 'link' | 'other'

interface Resource extends MaterialFile {
    description: string
    resource_type: ResourceType
    file: string | null
    file_url: string | null
    external_url: string
    tags: string[]
    category: string
    folder: string | null
    folder_name: string | null
    uploaded_by_name: string
    uploaded_by?: string | null
    created_at: string
}

type ResourceFolder = MaterialFolder

type UploadStatus = 'idle' | 'uploading' | 'done' | 'error'

interface QueueItem {
    id: string          // local-only uuid
    file: File
    title: string
    detectedType: ResourceType
    status: UploadStatus
    progress: number    // 0-100
    error?: string
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function detectType(file: File): ResourceType {
    if (file.type === 'application/pdf') return 'pdf'
    if (file.type.startsWith('audio/')) return 'audio'
    if (file.type.startsWith('video/')) return 'video'
    if (file.type.startsWith('image/')) return 'image'
    return 'other'
}

// Derive the display category from the actual file URL extension so that files
// uploaded via the Songbook (resource_type = 'tablature', 'sheet_music', etc.)
// still appear under the correct tab in the Resources filter.
function getResourceCategory(r: Resource): ResourceType {
    if (r.resource_type === 'link' || (!r.file_url && r.external_url)) return 'link'
    const url = (r.file_url ?? '').toLowerCase().split('?')[0]
    if (url.endsWith('.pdf')) return 'pdf'
    if (/\.(mp3|wav|ogg|flac|aac|m4a|aiff)$/.test(url)) return 'audio'
    if (/\.(mp4|mov|avi|mkv|webm|m4v)$/.test(url)) return 'video'
    if (/\.(png|jpe?g|gif|webp|svg|heic)$/.test(url)) return 'image'
    // Fall back to resource_type only when it's a recognised category value
    if (['pdf', 'audio', 'video', 'image', 'other'].includes(r.resource_type)) {
        return r.resource_type as ResourceType
    }
    return 'other'
}

function formatBytes(bytes: number) {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

function localId() {
    return Math.random().toString(36).slice(2)
}

// ─────────────────────────────────────────────
// Icon helper
// ─────────────────────────────────────────────

function ResourceIcon({ type, size = 'w-5 h-5' }: { type: ResourceType; size?: string }) {
    switch (type) {
        case 'audio': return <Music className={`${size} text-blue-500`} />
        case 'video': return <Video className={`${size} text-red-500`} />
        case 'image': return <ImageIcon className={`${size} text-purple-500`} />
        case 'link': return <LinkIcon className={`${size} text-green-500`} />
        case 'pdf': return <FileText className={`${size} text-orange-500`} />
        default: return <File className={`${size} text-gray-500`} />
    }
}

// ─────────────────────────────────────────────
// Main Page
// ─────────────────────────────────────────────

export default function ResourcesPage() {
    return <Suspense fallback={null}><ResourceLibrary /></Suspense>
}

function ResourceLibrary() {
    const t = useTranslations('Resources')
    const board = useTranslations('LessonBoard')
    const route = useSearchParams()
    const linkedFolder = route.get('folder')
    const linkedResource = route.get('resource')
    const locale = useLocale()
    const { currentUser } = useUser()
    const role = currentUser?.role
    const admin = role === 'admin'
    const staff = admin || role === 'teacher'
    const router = useRouter()
    const { resources, loading, refetch } = useResources(undefined, true)

    // Folder state
    const [folders, setFolders] = useState<ResourceFolder[]>([])
    const [foldersLoading, setFoldersLoading] = useState(true)
    const [activeFolderId, setActiveFolderId] = useState<string | 'root'>('root')
    const [breadcrumb, setBreadcrumb] = useState<ResourceFolder[]>([])
    const [newFolderName, setNewFolderName] = useState('')
    const [creatingFolder, setCreatingFolder] = useState(false)
    const [showNewFolderInput, setShowNewFolderInput] = useState(false)

    // Upload panel state
    const [showUploadPanel, setShowUploadPanel] = useState(false)
    const [queue, setQueue] = useState<QueueItem[]>([])
    const [uploadingAll, setUploadingAll] = useState(false)
    const [isDragging, setIsDragging] = useState(false)
    const [panelDragging, setPanelDragging] = useState(false)

    // Resource management
    const [searchQuery, setSearchQuery] = useState('')
    const [filterType, setFilterType] = useState<ResourceType | 'all'>('all')
    const [deleting, setDeleting] = useState<string | null>(null)
    const [movingResource, setMovingResource] = useState<Resource | null>(null)
    const [showManager, setShowManager] = useState(false)
    const [managerEntry, setManagerEntry] = useState<Resource | null>(null)
    const [preview, setPreview] = useState<Resource | null>(null)
    const [provisioning, setProvisioning] = useState(false)
    const [openMenuId, setOpenMenuId] = useState<string | null>(null)

    const fileInputRef = useRef<HTMLInputElement>(null)
    const newFolderInputRef = useRef<HTMLInputElement>(null)
    const openedFolder = useRef<string | null>(null)

    // ── Load folders ──────────────────────────

    const fetchFolders = useCallback(async () => {
        setFoldersLoading(true)
        try {
            const allFolders = await fetchAllLibraryPages(async (page: number) =>
                (await api.get('/resources/folders/', { params: { page } })).data)
            setFolders(allFolders)
        } catch {
            // non-fatal
        } finally {
            setFoldersLoading(false)
        }
    }, [])

    useEffect(() => { fetchFolders() }, [fetchFolders])

    useEffect(() => {
        if (!linkedFolder) {
            openedFolder.current = null
            return
        }
        if (foldersLoading || openedFolder.current === linkedFolder) return
        openedFolder.current = linkedFolder
        const path = materialPath(folders, linkedFolder)
        if (!path.length) {
            toast.error(board('targetNotAvailable'))
            return
        }
        setActiveFolderId(linkedFolder)
        setBreadcrumb(path)
        setSearchQuery('')
        setFilterType('all')
    }, [board, folders, foldersLoading, linkedFolder])

    useEffect(() => {
        if (!linkedResource || !/^[a-f0-9-]{36}$/i.test(linkedResource)) return
        const abort = new AbortController()
        void api.get<Resource>(`/resources/library/${linkedResource}/`, { signal: abort.signal }).then(
            ({ data }) => setPreview(data),
            () => { if (!abort.signal.aborted) toast.error(board('targetNotAvailable')) },
        )
        return () => abort.abort()
    }, [board, linkedResource])

    // ── Folder navigation ─────────────────────

    const navigateToFolder = (folder: ResourceFolder | null) => {
        setSearchQuery('')
        setFilterType('all')
        if (!folder) {
            setActiveFolderId('root')
            setBreadcrumb([])
        } else {
            setActiveFolderId(folder.id)
            setBreadcrumb(prev => {
                const idx = prev.findIndex(f => f.id === folder.id)
                if (idx !== -1) return prev.slice(0, idx + 1)
                return [...prev, folder]
            })
        }
    }

    // Root-level folders (no parent)
    const rootFolders = folders.filter(f => f.parent === null)
    // Children of active folder
    const childFolders = folders.filter(f => f.parent === activeFolderId)
    const visibleFolders = activeFolderId === 'root' ? rootFolders : childFolders
    const activePath = materialPath(folders, activeFolderId)
    const canWriteHere = (staff && activePath.at(-1)?.kind !== 'students')
        || (role === 'student' && activePath.some(folder => folder.kind === 'personal'))
    const folderLabel = (folder: ResourceFolder | undefined) => {
        if (!folder) return t('root')
        if (folder.kind === 'students') return t('studentFolders')
        if (role === 'student' && folder.kind === 'personal') {
            return folder.first_name ? t('personalFolder', { name: possessiveName(folder.first_name, locale) }) : t('ownFolder')
        }
        return folder.name
    }
    const changeFolder = async (folder: ResourceFolder, action: 'rename' | 'delete') => {
        if (action === 'rename') {
            const name = window.prompt(t('rename'), folder.name)?.trim()
            if (!name || name === folder.name) return
            try {
                await api.patch('/resources/folders/' + folder.id + '/', { name })
                await fetchFolders()
            } catch { toast.error(t('operationFailed')) }
        } else {
            if (!window.confirm(t('deleteTreeHelp', { count: 1 }))) return
            try {
                await api.delete('/resources/folders/' + folder.id + '/')
                await fetchFolders()
                refetch()
            } catch { toast.error(t('folderDeleteFailed')) }
        }
    }
    const provisionFolders = async () => {
        setProvisioning(true)
        try {
            const { data } = await api.post('/resources/folders/provision-students/')
            await fetchFolders()
            toast.success(t('provisioned', { count: data.created }))
        } catch { toast.error(t('msgFailedToCreateFolder')) }
        finally { setProvisioning(false) }
    }
    const renameResource = async (resource: Resource) => {
        const title = window.prompt(t('rename'), resource.title)?.trim()
        if (!title || title === resource.title) return
        try {
            await api.patch('/resources/library/' + resource.id + '/', { title })
            refetch()
        } catch { toast.error(t('operationFailed')) }
    }
    const refreshLibrary = () => { void fetchFolders(); refetch() }

    const createFolder = async () => {
        if (!canWriteHere || !newFolderName.trim()) return
        setCreatingFolder(true)
        try {
            await api.post('/resources/folders/', {
                name: newFolderName.trim(),
                parent: activeFolderId === 'root' ? null : activeFolderId,
            })
            setNewFolderName('')
            setShowNewFolderInput(false)
            fetchFolders()
            toast.success(t('msgFolderCreated'))
        } catch {
            toast.error(t('msgFailedToCreateFolder'))
        } finally {
            setCreatingFolder(false)
        }
    }

    // ── Queue management ──────────────────────

    const addFilesToQueue = (files: FileList | File[]) => {
        const arr = Array.from(files)
        const items: QueueItem[] = arr.map(f => ({
            id: localId(),
            file: f,
            title: f.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' '),
            detectedType: detectType(f),
            status: 'idle',
            progress: 0,
        }))
        setQueue(prev => [...prev, ...items])
    }

    const removeFromQueue = (id: string) => {
        setQueue(prev => prev.filter(q => q.id !== id))
    }

    const updateQueueItem = (id: string, patch: Partial<QueueItem>) => {
        setQueue(prev => prev.map(q => q.id === id ? { ...q, ...patch } : q))
    }

    // ── Drag & drop (page level) ──────────────

    const handlePageDragOver = useCallback((e: React.DragEvent) => {
        if (!canWriteHere || !e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setIsDragging(true)
    }, [canWriteHere])

    const handlePageDragLeave = useCallback((e: React.DragEvent) => {
        if (e.currentTarget === e.target) setIsDragging(false)
    }, [])

    const handlePageDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault()
        setIsDragging(false)
        const files = e.dataTransfer.files
        if (canWriteHere && files.length > 0) {
            addFilesToQueue(files)
            setShowUploadPanel(true)
        }
    }, [canWriteHere])

    // ── Panel drag & drop ─────────────────────

    const handlePanelDragOver = (e: React.DragEvent) => {
        e.preventDefault()
        setPanelDragging(true)
    }

    const handlePanelDragLeave = (e: React.DragEvent) => {
        e.preventDefault()
        setPanelDragging(false)
    }

    const handlePanelDrop = (e: React.DragEvent) => {
        e.preventDefault()
        e.stopPropagation()
        setPanelDragging(false)
        addFilesToQueue(e.dataTransfer.files)
    }

    // ── Upload all ────────────────────────────

    const uploadAll = async () => {
        const pending = queue.filter(q => q.status === 'idle')
        if (!canWriteHere || pending.length === 0) return
        setUploadingAll(true)
        let done = 0
        for (const item of pending) {
            updateQueueItem(item.id, { status: 'uploading', progress: 0 })
            try {
                const fd = new FormData()
                fd.append('files', item.file)
                if (activeFolderId !== 'root') fd.append('folder', activeFolderId)
                await api.post('/resources/library/bulk-upload/', fd, {
                    onUploadProgress: (evt) => {
                        if (evt.total) updateQueueItem(item.id, { progress: Math.round(evt.loaded / evt.total * 100) })
                    },
                })
                updateQueueItem(item.id, { status: 'done', progress: 100 })
                done++
            } catch (error) {
                const details = (error as { response?: { data?: { errors?: { code: string }[] } } })?.response?.data
                const code = details?.errors?.[0]?.code ?? materialError(error).code
                const key = 'error_' + code
                updateQueueItem(item.id, { status: 'error', error: t.has(key) ? t(key) : t('operationFailed') })
            }
        }
        setUploadingAll(false)
        if (done) {
            refreshLibrary()
            toast.success(t('uploadedCount', { count: done }))
        }
    }

    const clearCompleted = () => {
        setQueue(prev => prev.filter(q => q.status !== 'done'))
    }

    // ── Resource actions ──────────────────────

    const handleDownload = async (resource: Resource) => {
        if (resource.resource_type === 'link') {
            const url = safeMaterialLink(resource.external_url)
            if (url) window.open(url, '_blank', 'noopener,noreferrer')
            return
        }
        if (!resource.file_url) { toast.error(t('msgFileURLUnavailable')); return }
        try {
            await downloadAuthenticatedFile(resource.file_url, materialDownloadName(resource))
            toast.success(t('msgDownloadStarted'))
        } catch {
            toast.error(t('msgDownloadFailed'))
        }
    }

    const handleShare = async (resource: Resource) => {
        try {
            if (resource.resource_type === 'link') {
                const result = await shareFilesOrDownload([], resource.title,
                    resource.external_url || '')
                if (result === 'downloaded') toast(t('shareLinkFallback'))
                return
            }
            if (!resource.file_url) {
                toast.error(t('msgFileURLUnavailable'))
                return
            }
            const filename = resource.file?.split('/').pop() ||
                resource.file_url.split('/').pop()?.split('?')[0] || resource.title
            const result = await shareProtectedResource(
                resource.file_url, filename, resource.title,
            )
            if (result === 'downloaded') {
                toast(t('shareFileFallback'))
            }
        } catch {
            toast.error(t('shareFailed'))
        }
    }

    const handleDelete = async (resourceId: string) => {
        if (!confirm(t('msgDeleteThisResource'))) return
        setDeleting(resourceId)
        try {
            await api.delete(`/resources/library/${resourceId}/`)
            toast.success(t('msgResourceDeleted'))
            refetch()
        } catch {
            toast.error(t('msgDeleteFailed'))
        } finally {
            setDeleting(null)
        }
    }

    const handleMoveResource = async (folderId: string | null) => {
        if (!movingResource) return
        try {
            await api.patch(`/resources/library/${movingResource.id}/`, { folder: folderId })
            toast.success(t('moved'))
            refetch()
        } catch {
            toast.error(t('msgMoveFailed'))
        } finally {
            setMovingResource(null)
        }
    }

    // ── Filter ────────────────────────────────

    const globalView = isGlobalLibraryView(activeFolderId, filterType, searchQuery)
    const filteredResources: Resource[] = filterLibraryResources(
        resources as Resource[], activeFolderId, filterType, searchQuery, getResourceCategory
    )

    const typeFilters: { value: ResourceType | 'all'; label: string }[] = [
        { value: 'all', label: t('filterAll') },
        { value: 'pdf', label: t('type_pdf') },
        { value: 'audio', label: t('type_audio') },
        { value: 'video', label: t('type_video') },
        { value: 'image', label: t('filterImages') },
        { value: 'other', label: t('filterOther') },
    ]

    // ── Loading ───────────────────────────────

    // Keep the manager inside the dashboard workspace and mounted during refreshes.
    if (admin && showManager) {
        return <MaterialManager initialMove={managerEntry}
            close={() => setShowManager(false)} refreshLibrary={refreshLibrary} />
    }

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
                <Loader2 className="w-10 h-10 text-primary animate-spin" />
                <p className="text-xs font-black text-gray-400 uppercase tracking-widest">{t('loadingLibrary')}</p>
            </div>
        )
    }

    // ─────────────────────────────────────────
    // Render
    // ─────────────────────────────────────────

    return (
        <div
            className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pb-12 space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700"
            onDragOver={handlePageDragOver}
            onDragLeave={handlePageDragLeave}
            onDrop={handlePageDrop}
        >
            {/* ── Page-level drop overlay ── */}
            {isDragging && (
                <div className="fixed inset-0 z-50 bg-primary/5 border-4 border-dashed border-primary/40 rounded-none flex items-center justify-center pointer-events-none">
                    <div className="text-center space-y-3">
                        <CloudUpload className="w-16 h-16 text-primary mx-auto animate-bounce" />
                        <p className="text-xl font-black text-primary uppercase tracking-widest">{t('dropFilesAnywhere')}</p>
                        <p className="text-sm font-medium text-primary/60">{t('releaseToAddToUploadQueue')}</p>
                    </div>
                </div>
            )}

            {/* ── Header ── */}
            <header className="flex flex-col md:flex-row md:items-end justify-between gap-6 pt-4 text-center md:text-left">
                <div className="space-y-2">
                    <h1 className="text-2xl md:text-4xl font-black text-gray-900 tracking-tight flex flex-col md:flex-row items-center gap-2 md:gap-3">
                        {t('resourcesLibrary')}
                        <div className="bg-primary/10 px-3 py-1 rounded-full text-[10px] font-black text-primary uppercase tracking-widest">
                            {t('fileCount', { count: resources.length })}
                        </div>
                    </h1>
                    <p className="text-gray-500 font-medium max-w-lg mx-auto md:mx-0 text-sm md:text-base">{t(canWriteHere ? 'yourStudioSCloudFileStorageDragDropOrPickMultipleFilesAtOnce' : 'materialsRead')}</p>
                </div>
                <div className="flex flex-wrap justify-center gap-2 md:justify-end">
                    {admin && <>
                        <Button variant="outline" className="min-h-11" onClick={provisionFolders} disabled={provisioning}>
                            {t('provisionStudents')}
                        </Button>
                        <Button variant="outline" className="min-h-11 gap-2" onClick={() => {
                            setManagerEntry(null); setShowManager(true)
                        }}><Columns2 className="size-4" /> {t('manager')}</Button>
                    </>}
                    {canWriteHere && <Button onClick={() => setShowUploadPanel(true)}
                        className="gap-2 hover:scale-105 shadow-xl shadow-primary/20 transition-all py-6 px-10 font-black uppercase tracking-widest text-[10px] w-full md:w-auto">
                        <CloudUpload className="size-4" /> {t('uploadFiles')}
                    </Button>}
                </div>
            </header>

            {/* ── Stats ── */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-6">
                {[
                    { label: t('totalFiles'), value: resources.length, icon: Grid, color: 'blue' },
                    { label: t('libraryFolders'), value: folders.length, icon: Folder, color: 'amber' },
                    { label: t('links'), value: (resources as Resource[]).filter(r => r.resource_type === 'link').length, icon: LinkIcon, color: 'purple' },
                    { label: t('categories'), value: new Set((resources as Resource[]).map(r => r.category).filter(Boolean)).size, icon: Target, color: 'orange' },
                ].map((stat, i) => (
                    <div key={i} className="bg-white p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow group text-center sm:text-left">
                        <div className={`w-8 h-8 sm:w-10 sm:h-10 mx-auto sm:mx-0 bg-gray-50 rounded-lg sm:rounded-xl flex items-center justify-center mb-3 sm:mb-4 group-hover:scale-110 transition-transform`}>
                            <stat.icon className={`w-4 h-4 sm:w-5 sm:h-5 text-gray-600`} />
                        </div>
                        <p className="text-[9px] sm:text-[10px] font-black text-gray-400 uppercase tracking-widest mb-0.5 sm:mb-1">{stat.label}</p>
                        <h3 className="text-xl sm:text-2xl font-black text-gray-900 tabular-nums">{stat.value}</h3>
                    </div>
                ))}
            </div>

            {/* ── Main layout: sidebar + grid ── */}
            <div className="flex flex-col md:flex-row gap-8">

                {/* ─── Folder Navigation (Sidebar on desktop, Row on mobile) ─── */}
                <aside className="w-full md:w-64 shrink-0 space-y-4 md:sticky md:top-6 self-start">
                    <div className="bg-white rounded-[2rem] border border-gray-100 shadow-sm p-5 space-y-4">
                        <div className="flex items-center justify-between">
                            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{t('libraryFolders')}</p>
                            {canWriteHere && <button
                                onClick={() => { setShowNewFolderInput(v => !v); setTimeout(() => newFolderInputRef.current?.focus(), 50) }}
                                className="w-7 h-7 rounded-xl bg-primary/10 text-primary hover:bg-primary/20 flex items-center justify-center transition-colors px-0 py-0"
                                title={t('newFolder')}
                            >
                                <FolderPlus className="w-3.5 h-3.5" />
                            </button>}
                        </div>

                        {canWriteHere && showNewFolderInput && (
                            <div className="flex gap-2 animate-in slide-in-from-top-2">
                                <input
                                    ref={newFolderInputRef}
                                    value={newFolderName}
                                    onChange={e => setNewFolderName(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') createFolder(); if (e.key === 'Escape') setShowNewFolderInput(false) }}
                                    placeholder={t('folderName')}
                                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-gray-50 border-2 border-transparent focus:border-primary text-xs font-bold outline-none"
                                />
                                <button
                                    onClick={createFolder}
                                    disabled={creatingFolder || !newFolderName.trim()}
                                    className="px-3 py-2 rounded-xl bg-primary text-white text-xs font-black disabled:opacity-40"
                                >
                                    {creatingFolder ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
                                </button>
                            </div>
                        )}

                        <div className="flex flex-col gap-1">
                            {/* Root */}
                            <button
                                onClick={() => navigateToFolder(null)}
                                className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${activeFolderId === 'root' ? 'bg-primary/10 text-primary' : 'text-gray-500 hover:bg-gray-50'
                                    }`}
                            >
                                <Home className="w-3.5 h-3.5 shrink-0" />
                                {t('allMaterials')}
                                <span className="ml-auto text-[10px] font-bold opacity-50">
                                    {resources.length}
                                </span>
                            </button>

                            {/* Folder list */}
                            {foldersLoading ? (
                                <div className="flex justify-center py-4">
                                    <Loader2 className="w-4 h-4 text-gray-300 animate-spin" />
                                </div>
                            ) : (
                                <div className="space-y-1">
                                    {/* Breadcrumb back navigation */}
                                    {breadcrumb.length > 0 && (
                                        <div className="flex items-center gap-1 text-[10px] font-black text-gray-400 uppercase tracking-wider px-1 pb-2 overflow-x-auto no-scrollbar pt-2 border-t border-gray-50 mt-2">
                                            <button onClick={() => navigateToFolder(null)} className="hover:text-primary shrink-0 transition-colors">{t('root')}</button>
                                            {breadcrumb.map((f, i) => (
                                                <span key={f.id} className="flex items-center gap-1 shrink-0">
                                                    <ChevronRight className="w-2.5 h-2.5 opacity-30" />
                                                    <button onClick={() => navigateToFolder(f)} className={`transition-colors ${i === breadcrumb.length - 1 ? 'text-primary' : 'hover:text-primary'}`}>
                                                        {folderLabel(f)}
                                                    </button>
                                                </span>
                                            ))}
                                        </div>
                                    )}

                                    {visibleFolders.length === 0 && (
                                        <p className="text-[10px] text-gray-300 font-bold uppercase tracking-widest text-center py-4">{t('emptyDirectory')}</p>
                                    )}

                                    <div className="max-h-[300px] md:max-h-none overflow-y-auto no-scrollbar space-y-1">
                                        {visibleFolders.map(folder => (
                                            <div key={folder.id} className="flex items-center">
                                            <button
                                                onClick={() => navigateToFolder(folder)}
                                                className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold transition-all group ${activeFolderId === folder.id ? 'bg-primary/10 text-primary' : 'text-gray-600 hover:bg-gray-50'
                                                    }`}
                                            >
                                                {activeFolderId === folder.id
                                                    ? <FolderOpen className="w-3.5 h-3.5 shrink-0 text-primary" />
                                                    : <Folder className="w-3.5 h-3.5 shrink-0 text-amber-400 opacity-70 group-hover:opacity-100" />
                                                }
                                                <span className="truncate">{folderLabel(folder)}</span>
                                                <span className="ml-auto text-[10px] opacity-40 shrink-0 tabular-nums">{folder.resources_count}</span>
                                                {!!folder.children_count && <ChevronRight className="w-3 h-3 opacity-30 shrink-0 ml-1" />}
                                            </button>
                                            {role === 'student' && folder.can_edit && <>
                                                <Button size="icon" variant="ghost" aria-label={t('rename')} onClick={() => void changeFolder(folder, 'rename')}>
                                                    <Pencil className="size-4" />
                                                </Button>
                                                {folder.can_delete && <Button size="icon" variant="ghost" aria-label={t('delete')} onClick={() => void changeFolder(folder, 'delete')}>
                                                    <Trash className="size-4" />
                                                </Button>}
                                            </>}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </aside>

                {/* ─── Content area ─── */}
                <div className="flex-1 min-w-0 space-y-6">

                    {/* Search + filter bar */}
                    <div className="flex flex-col md:flex-row gap-4 items-center justify-between bg-white p-4 rounded-3xl border border-gray-100 shadow-xl">
                        <div className="relative flex-1 w-full max-w-xl">
                            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                            <input
                                type="text"
                                placeholder={t('searchResources')}
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                                className="w-full pl-12 pr-4 py-3.5 bg-gray-50 border-transparent focus:bg-white border-2 focus:border-primary rounded-2xl font-bold text-sm text-gray-700 outline-none transition-all"
                            />
                        </div>
                        <div className="flex p-1 bg-gray-50 rounded-2xl border border-gray-100 overflow-x-auto no-scrollbar">
                            {typeFilters.map(t => (
                                <button
                                    key={t.value}
                                    onClick={() => setFilterType(t.value)}
                                    className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${filterType === t.value ? 'bg-white text-primary shadow-sm' : 'text-gray-400 hover:text-gray-600'
                                        }`}
                                >
                                    {t.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <p className="text-xs text-gray-500" aria-live="polite">
                        {globalView ? t('scopeAllFolders') : t('scopeCurrentFolder')} · {filteredResources.length} {t('fileCountLabel')}
                    </p>

                    {/* Resource grid */}
                    {filteredResources.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
                            {filteredResources.map((resource: Resource) => (
                                <div
                                    key={resource.id}
                                    className="bg-white rounded-[2rem] sm:rounded-[2.5rem] border border-gray-100 p-6 sm:p-8 shadow-sm hover:shadow-2xl hover:-translate-y-1 transition-all group relative overflow-hidden flex flex-col"
                                >
                                    <div className="absolute top-0 right-0 w-24 h-24 bg-gray-50 rounded-full translate-x-1/2 -translate-y-1/2 group-hover:bg-primary/5 transition-colors" />

                                    <div className="flex items-start justify-between mb-6 sm:mb-8 relative z-10">
                                        <div className="w-12 h-12 sm:w-14 sm:h-14 bg-gray-50 rounded-2xl flex items-center justify-center border-2 border-white shadow-sm group-hover:scale-110 transition-transform">
                                            <ResourceIcon type={getResourceCategory(resource)} size="w-5 h-5 sm:w-6 sm:h-6" />
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <span className="text-[9px] sm:text-[10px] font-black text-gray-300 uppercase tracking-widest">{t.has('type_' + resource.resource_type) ? t('type_' + resource.resource_type) : t('filterOther')}</span>
                                            {/* Kebab menu */}
                                            {resource.can_edit && <div className="relative">
                                                <button aria-label={t('entryActions')}
                                                    onClick={() => setOpenMenuId(openMenuId === resource.id ? null : resource.id)}
                                                    className="p-1 rounded-lg hover:bg-gray-100 text-gray-300 hover:text-gray-600 transition-colors"
                                                >
                                                    <MoreVertical className="w-4 h-4" />
                                                </button>
                                                {openMenuId === resource.id && (
                                                    <div className="absolute right-0 top-7 z-20 bg-white rounded-2xl shadow-2xl border border-gray-100 py-2 w-44 animate-in zoom-in-95 fade-in">
                                                        {staff && <button
                                                            onClick={() => {
                                                                if (admin) { setManagerEntry(resource); setShowManager(true) }
                                                                else setMovingResource(resource)
                                                                setOpenMenuId(null)
                                                            }}
                                                            className="w-full flex items-center gap-2 px-4 py-2.5 text-[11px] sm:text-xs font-bold text-gray-700 hover:bg-gray-50 hover:text-primary transition-colors text-left"
                                                        >
                                                            <MoveRight className="w-3.5 h-3.5" /> {t('moveToFolder')}
                                                        </button>}
                                                        <button onClick={() => { void renameResource(resource); setOpenMenuId(null) }}
                                                            className="w-full flex items-center gap-2 px-4 py-2.5 text-xs font-bold hover:bg-gray-50">
                                                            <Pencil className="size-4" /> {t('rename')}
                                                        </button>
                                                        {resource.can_delete && <button
                                                            onClick={() => { handleDelete(resource.id); setOpenMenuId(null) }}
                                                            className="w-full flex items-center gap-2 px-4 py-2.5 text-[11px] sm:text-xs font-bold text-red-500 hover:bg-red-50 transition-colors text-left"
                                                        >
                                                            <Trash className="w-3.5 h-3.5" /> {t('delete')}
                                                        </button>}
                                                    </div>
                                                )}
                                            </div>}
                                        </div>
                                    </div>

                                    <div className="flex-1 space-y-2 relative z-10">
                                        <h3 className="text-sm sm:text-base font-black text-gray-900 uppercase tracking-tighter leading-tight line-clamp-2">{resource.title}</h3>
                                        {resource.description && <p className="text-[11px] sm:text-xs font-medium text-gray-500 line-clamp-2 leading-relaxed">{resource.description}</p>}
                                        {resource.folder_name && (
                                            <div className="flex items-center gap-1.5 text-[9px] sm:text-[10px] font-black text-amber-600 uppercase tracking-wider">
                                                <Folder className="w-3 h-3" /> {folderLabel(folders.find(folder => folder.id === resource.folder))}
                                            </div>
                                        )}
                                    </div>

                                    <div className="mt-4 sm:mt-6 pt-4 border-t border-gray-50 flex items-center justify-between text-[9px] sm:text-[10px] font-black text-gray-400 uppercase tracking-widest">
                                        <span className="truncate max-w-[80px]">{resource.uploaded_by && resource.uploaded_by_name?.split(' ')[0]}</span>
                                        <span>{new Date(resource.created_at).toLocaleDateString(locale)}</span>
                                    </div>

                                    <div className="mt-4 flex gap-2 relative z-10">
                                        <Button
                                            onClick={() => handleDownload(resource)}
                                            className="flex-1 px-3 sm:px-4 rounded-xl sm:rounded-[1.25rem] text-[9px] sm:text-[10px] font-black uppercase tracking-widest gap-2 py-4 sm:py-5 shadow-lg shadow-primary/10"
                                        >
                                            {resource.resource_type === 'link' ? <ExternalLink className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                                            {resource.resource_type === 'link' ? t('open') : t('download')}
                                        </Button>
                                        {(resource.file_url || safeMaterialLink(resource.external_url)) && <Button variant="ghost" size="icon"
                                            aria-label={t('preview')} title={t('preview')} onClick={() => setPreview(resource)}>
                                            <Eye className="size-4" />
                                        </Button>}
                                        {admin && <Button variant="ghost" size="icon"
                                            aria-label={t('mailNamed', { name: resource.title })}
                                            title={t('mailAction')}
                                            onClick={() => router.push(
                                                '/dashboard/messages?compose=1&resource=' +
                                                    encodeURIComponent(resource.id)
                                            )}>
                                            <Mail className="w-4 h-4" />
                                        </Button>}
                                        {staff && <Button variant="ghost" size="icon"
                                            aria-label={t('shareNamed', { name: resource.title })}
                                            title={t('shareAction')}
                                            onClick={() => void handleShare(resource)}>
                                            <Share2 className="w-4 h-4" />
                                        </Button>}
                                        {resource.can_delete && <Button aria-label={t('delete')}
                                            variant="ghost"
                                            size="icon"
                                            onClick={() => handleDelete(resource.id)}
                                            disabled={deleting === resource.id}
                                            className="p-4 rounded-xl sm:rounded-[1.25rem] text-gray-400 hover:text-red-500 hover:bg-red-50 transition-all py-4 sm:py-5 h-auto"
                                        >
                                            {deleting === resource.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash className="w-4 h-4" />}
                                        </Button>}
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="bg-white rounded-[2rem] sm:rounded-[3rem] border border-gray-100 shadow-xl p-12 sm:p-24 text-center">
                            <div className="flex flex-col items-center gap-6">
                                <div className="w-16 h-16 sm:w-24 sm:h-24 bg-gray-50 rounded-[1.5rem] sm:rounded-[2rem] flex items-center justify-center border-2 border-dashed border-gray-200">
                                    <BookOpen className="w-8 h-8 sm:w-12 sm:h-12 text-gray-200" />
                                </div>
                                <div className="space-y-1 sm:space-y-2">
                                    <h3 className="text-xl sm:text-2xl font-black text-gray-900 uppercase tracking-tighter">{t('noMatchingMaterials')}</h3>
                                    <p className="text-[11px] sm:text-sm font-medium text-gray-500 max-w-sm mx-auto leading-relaxed">
                                        {globalView ? t('noResultsAllFolders') : t('emptyDirectory')}
                                    </p>
                                </div>
                                {canWriteHere && <Button onClick={() => setShowUploadPanel(true)} className="px-6 sm:px-10 py-5 sm:py-6 rounded-2xl shadow-lg shadow-primary/10 w-full sm:w-auto">
                                    <CloudUpload className="w-4 h-4 mr-2" /> {t('uploadFiles')}
                                </Button>}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* ══════════════════════════════════════════════════
                Upload Side Panel (Drawer)
            ══════════════════════════════════════════════════ */}
            {canWriteHere && showUploadPanel && (
                <>
                    {/* Backdrop */}
                    <div
                        className="fixed inset-0 z-40 bg-black/20 backdrop-blur-sm"
                        onClick={() => !uploadingAll && setShowUploadPanel(false)}
                    />

                    {/* Panel */}
                    <div className="fixed right-0 top-0 h-full w-full max-w-lg z-50 bg-white shadow-2xl flex flex-col animate-in slide-in-from-right duration-300">

                        {/* Panel header */}
                        <div className="flex items-center justify-between px-8 py-6 border-b border-gray-100">
                            <div>
                                <h2 className="text-lg font-black text-gray-900 uppercase tracking-tighter">{t('uploadFiles')}</h2>
                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">
                                    {t('uploadingTo', { folder: folderLabel(activePath.at(-1)) })}
                                </p>
                            </div>
                            <button
                                onClick={() => !uploadingAll && setShowUploadPanel(false)}
                                className="p-2 rounded-xl hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition-colors"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        {/* Drop zone */}
                        <div
                            onDragOver={handlePanelDragOver}
                            onDragLeave={handlePanelDragLeave}
                            onDrop={handlePanelDrop}
                            onClick={() => fileInputRef.current?.click()}
                            className={`mx-4 sm:mx-6 mt-6 border-2 border-dashed rounded-3xl p-6 sm:p-10 text-center cursor-pointer transition-all flex-shrink-0 ${panelDragging ? 'border-primary bg-primary/[0.03]' : 'border-gray-200 hover:border-primary/50 hover:bg-gray-50/50'
                                }`}
                        >
                            <input
                                ref={fileInputRef}
                                type="file"
                                multiple
                                className="hidden"
                                onChange={e => e.target.files && addFilesToQueue(e.target.files)}
                            />
                            <CloudUpload className={`w-8 h-8 sm:w-10 sm:h-10 mx-auto mb-3 transition-colors ${panelDragging ? 'text-primary' : 'text-gray-300'}`} />
                            <p className="text-xs font-black text-gray-700 uppercase tracking-widest">{t('dropFilesHere')}</p>
                            <p className="text-[10px] font-bold text-gray-400 mt-1">{t('orClickToBrowseSelectMultiple')}</p>
                        </div>

                        {/* Queue */}
                        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
                            {queue.length === 0 && (
                                <p className="text-center text-[10px] font-black text-gray-300 uppercase tracking-widest py-8">{t('addFilesAboveToGetStarted')}</p>
                            )}

                            {queue.map(item => (
                                <div key={item.id} className={`bg-gray-50 rounded-2xl p-4 flex gap-3 items-start transition-all ${item.status === 'done' ? 'bg-green-50' : item.status === 'error' ? 'bg-red-50' : ''
                                    }`}>
                                    <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center shadow-sm shrink-0">
                                        <ResourceIcon type={item.detectedType} size="w-4 h-4" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-xs font-black text-gray-900 truncate">{item.file.name}</p>
                                        <p className="text-[10px] font-medium text-gray-400 mt-0.5">{formatBytes(item.file.size)}</p>

                                        {/* Progress bar */}
                                        {item.status === 'uploading' && (
                                            <div className="mt-2 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                                                <div
                                                    className="h-full bg-primary rounded-full transition-all duration-200"
                                                    style={{ width: `${item.progress}%` }}
                                                />
                                            </div>
                                        )}

                                        {item.status === 'error' && (
                                            <p className="text-[10px] text-red-500 font-bold mt-1">{item.error}</p>
                                        )}
                                    </div>

                                    {/* Status icon */}
                                    <div className="shrink-0">
                                        {item.status === 'done' && <CheckCircle2 className="w-5 h-5 text-green-500" />}
                                        {item.status === 'error' && <AlertCircle className="w-5 h-5 text-red-500" />}
                                        {item.status === 'uploading' && <Loader2 className="w-5 h-5 text-primary animate-spin" />}
                                        {item.status === 'idle' && (
                                            <button onClick={() => removeFromQueue(item.id)} className="text-gray-300 hover:text-red-400 transition-colors">
                                                <X className="w-5 h-5" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Footer actions */}
                        <div className="px-6 py-6 border-t border-gray-100 flex flex-col sm:flex-row gap-3">
                            {queue.some(q => q.status === 'done') && (
                                <Button variant="ghost" onClick={clearCompleted} className="text-[10px] font-black uppercase tracking-widest text-gray-400 py-6 sm:py-2">
                                    {t('clearDone')}
                                </Button>
                            )}
                            <Button
                                onClick={uploadAll}
                                disabled={uploadingAll || !queue.some(q => q.status === 'idle')}
                                className="flex-1 py-6 gap-2 font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20"
                            >
                                {uploadingAll ? (
                                    <><Loader2 className="w-4 h-4 animate-spin" /> {t('uploading')}</>
                                ) : (
                                    <><Sparkles className="w-4 h-4" /> {t('uploadAll', { count: queue.filter(q => q.status === 'idle').length })}</>
                                )}
                            </Button>
                        </div>
                    </div>
                </>
            )}

            {/* ══════════════════════════════════════════════════
                Move-to-folder modal
            ══════════════════════════════════════════════════ */}
            {movingResource && (
                <>
                    <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
                        <div className="bg-white rounded-t-[2rem] sm:rounded-[2.5rem] shadow-2xl w-full max-w-md p-6 sm:p-10 space-y-6 animate-in slide-in-from-bottom sm:zoom-in-95">
                            <div>
                                <h2 className="text-lg font-black text-gray-900 uppercase tracking-tighter">{t('moveResource')}</h2>
                                <p className="text-xs text-gray-500 mt-1 font-medium">{t('chooseADestinationFor')} <span className="font-black text-gray-800">{movingResource.title}</span></p>
                            </div>

                            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                                {/* Root option */}
                                <button
                                    onClick={() => handleMoveResource(null)}
                                    className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl hover:bg-primary/5 hover:text-primary text-gray-600 transition-all text-left"
                                >
                                    <Home className="w-4 h-4 shrink-0" />
                                    <span className="text-sm font-bold">{t('rootNoFolder')}</span>
                                </button>

                                {folders.map(folder => (
                                    <button
                                        key={folder.id}
                                        onClick={() => handleMoveResource(folder.id)}
                                        disabled={movingResource.folder === folder.id}
                                        className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl hover:bg-primary/5 hover:text-primary text-gray-600 transition-all text-left disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                        <Folder className="w-4 h-4 text-amber-400 shrink-0" />
                                        <span className="text-sm font-bold">{folderLabel(folder)}</span>
                                        {movingResource.folder === folder.id && (
                                            <span className="ml-auto text-[10px] font-black text-primary uppercase">{t('current')}</span>
                                        )}
                                    </button>
                                ))}
                            </div>

                            <Button variant="ghost" onClick={() => setMovingResource(null)} className="w-full">
                                {t('cancel')}
                            </Button>
                        </div>
                    </div>
                </>
            )}
            {preview && <MaterialPreview file={preview} close={() => setPreview(null)} />}
        </div>
    )
}
