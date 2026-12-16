'use client'

import { ClearableSearchInput } from '@/components/ui/search-input'
import GestureInfo from '@/components/ui/gesture-info'
import ResourceSectionHeading from './ResourceSectionHeading'
import LinkLibrary from './LinkLibrary'

import { PageHeading, PageAction } from '@/components/ui/workspace'

import { useLocale, useTranslations } from 'next-intl'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo } from 'react'
import { useUser } from '@/contexts/UserContext'
import { useDashboardSubsection } from '@/contexts/DashboardLocationContext'
import { possessiveName } from '@/lib/materialLabels.mjs'
import { materialDownloadName, materialError, materialPath, safeMaterialLink, materialUploadSizeAllowed, type MaterialFile, type MaterialFolder } from '@/lib/materialManager'
import MaterialManager from './MaterialManager'
import { MaterialDialog, MaterialPreview } from './MaterialDialogs'
import { MaterialThumbnail } from './MaterialThumbnail'
import { MaterialOpenButton } from './MaterialOpenButton'
import { MaterialPractice } from './MaterialPractice'
import { isImageScore } from './MaterialImageScore'
import { MaterialFolderPicker } from './MaterialFolderPicker'
import { MaterialPopup } from './MaterialPopup'
import { MaterialPdfViewer } from './MaterialPdfViewer'
import {MaterialMarkdownEditor} from '../teaching-concept/StudentTextNotes'
import { useResources } from '@/hooks/useDashboardData'
import { fetchAllLibraryPages, filterLibraryResources, matchesMaterialSearch, libraryFolderIds, libraryScoreFolderIds, sortLibraryResources } from '@/lib/materialLibrary.mjs'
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
    X,
    Plus,
    Sparkles,
    Home,
    Folder,
    ExternalLink,
    FolderPlus,
    MoreVertical,
    MoveRight,
    CheckCircle2,
    AlertCircle,
    CloudUpload,
    Share2,
    Mail,
    Columns2,
    Eye,
    Pencil,
    ArrowUp,
    ArrowDown,
    Headphones,
    FileMusic,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { downloadAuthenticatedFile } from '@/lib/utils'
import { shareProtectedResource, shareFilesOrDownload, prepareProtectedResource } from '@/lib/shareFile'

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

type ResourceType = 'pdf' | 'audio' | 'video' | 'image' | 'link' | 'other'

type DisplayType = ResourceType | 'musicxml' | 'notion'
const LIBRARY_QUERY = { page_size: 200 }
const PAGE_SIZE = 60
const SORT_KEYS = ['title', 'upload', 'date', 'size', 'type'] as const
type SortKey = typeof SORT_KEYS[number]
type SortDirection = 'asc' | 'desc'
type LibraryView = { list: boolean; columns: number; sort: SortKey; direction: SortDirection }
type LibraryFilter = 'all' | 'pdf' | 'audio' | 'image' | 'musicxml' | 'notion' | 'other'
type LibraryVisit = {
    folder: string; page: number; scrollTop: number; query: string; filter: LibraryFilter; includeChildren: boolean
}
// Navigation state only: never cache permission grants or resource records here.
const libraryVisits = new Map<string, LibraryVisit>()

interface Resource extends MaterialFile {
    description: string
    resource_type: ResourceType
    file: string | null
    file_url: string | null
    external_url: string
    tags: string[]
    composer?: string
    is_musicxml?: boolean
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
function getResourceCategory(r: Resource): DisplayType {
    if (r.resource_type === 'link' || (!r.file_url && r.external_url)) return 'link'
    const url = (r.file_url ?? '').toLowerCase().split('?')[0]
    if (url.endsWith('.notion')) return 'notion'
    if (r.is_musicxml) return 'musicxml'
    if (url.endsWith('.pdf')) return 'pdf'
    if (/\.(mp3|wav|ogg|flac|aac|m4a|aiff|opus)$/.test(url)) return 'audio'
    if (/\.(mp4|mov|avi|mkv|webm|m4v)$/.test(url)) return 'video'
    if (/\.(png|jpe?g|gif|webp|svg|heic|heif|avif|bmp)$/.test(url)) return 'image'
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

function ResourceIcon({ type, size = 'w-5 h-5' }: { type: DisplayType; size?: string }) {
    switch (type) {
        case 'notion': return <FileMusic className={`${size} text-primary-text`} />
        case 'musicxml': return <Music className={`${size} text-success`} />
        case 'audio': return <Music className={`${size} text-information`} />
        case 'video': return <Video className={`${size} text-error`} />
        case 'image': return <ImageIcon className={`${size} text-success`} />
        case 'link': return <LinkIcon className={`${size} text-success`} />
        case 'pdf': return <FileText className={`${size} text-warning`} />
        default: return <File className={`${size} text-muted-foreground`} />
    }
}

// Larger, type-specific artwork for files that cannot display a real preview.
function ResourceTileArt({ type, label, extension, compact = false }: { type: DisplayType; label: string; extension?: string; compact?: boolean }) {
    const styles = {
        audio: { icon: Headphones, surface: 'from-information-soft to-card text-information', ring: 'bg-information-soft border-information/30' },
        musicxml: { icon: FileMusic, surface: 'from-primary/10 to-card text-primary-text', ring: 'bg-primary/10 border-primary/30' },
        notion: { icon: FileMusic, surface: 'from-information-soft to-card text-information', ring: 'bg-information-soft border-information/30' },
        video: { icon: Video, surface: 'from-error-soft to-card text-error', ring: 'bg-error-soft border-error/30' },
        image: { icon: ImageIcon, surface: 'from-success-soft to-card text-success', ring: 'bg-success-soft border-success/30' },
        link: { icon: LinkIcon, surface: 'from-success-soft to-card text-success', ring: 'bg-success-soft border-success/30' },
        pdf: { icon: FileText, surface: 'from-warning-soft to-card text-warning', ring: 'bg-warning-soft border-warning/30' },
        other: { icon: File, surface: 'from-muted to-card text-secondary-foreground', ring: 'bg-muted border-input' },
    }[type]
    const Icon = styles.icon
    if (compact) return <span className={`flex h-full w-full items-center justify-center rounded-design-control bg-gradient-to-br ${styles.surface}`}>
        <span className={`flex size-12 shrink-0 items-center justify-center rounded-full border sm:size-14 ${styles.ring}`}>
            <Icon aria-hidden="true" strokeWidth={1.6} className="size-7 sm:size-8" />
        </span>
        <span className="sr-only">{label}</span>
    </span>
    return <span className={`relative flex h-full w-full flex-col items-center justify-center gap-3 overflow-hidden rounded-design-control bg-gradient-to-br px-2 text-center ${styles.surface}`}>
        <span className={`flex aspect-square w-[46%] max-w-36 items-center justify-center rounded-full border ${styles.ring}`}>
            <Icon aria-hidden="true" strokeWidth={1.45} className="h-[55%] w-[55%]" />
        </span>
        <span className="max-w-full break-words text-sm font-bold tracking-wide sm:text-base">{label}</span>
        {extension && extension.toLowerCase() !== label.toLowerCase() && <span className="text-xs font-medium opacity-80">{extension}</span>}
    </span>
}

// ─────────────────────────────────────────────
// Main Page
// ─────────────────────────────────────────────

export default function ResourcesPage() {
    return <ResourcesWorkspace/>
}

export function ResourcesWorkspace({family=false}:{family?:boolean}) {
    const { currentUser } = useUser()
    const familyMode=family||currentUser?.role==='parent'
    // Keep family and personal library navigation and results separate.
    return <Suspense fallback={null}>{currentUser && <ResourceSection key={currentUser.id+':'+familyMode} family={familyMode} />}</Suspense>
}

function ResourceSection({family}:{family:boolean}){
    const route = useSearchParams()
    const {currentUser}=useUser()
    return !family&&(currentUser?.role==='admin'||currentUser?.role==='teacher')&&route.get('view')==='links'&&!route.get('folder')&&!route.get('resource')?<LinkLibrary/>:<ResourceLibrary family={family}/>
}

function ResourceLibrary({family}:{family:boolean}) {
    const t = useTranslations('Resources')
    const board = useTranslations('LessonBoard')
    const route = useSearchParams()
    const linkedFolder = route.get('folder')
    const linkedResource = route.get('resource')
    const locale = useLocale()
    const { currentUser, setCurrentUser } = useUser()
    const role = family?'parent':currentUser?.role
    const admin = role === 'admin'
    const staff = admin || role === 'teacher'
    const router = useRouter()
    const { resources, loading, refetch } = useResources(family?{...LIBRARY_QUERY,family:'1'}:LIBRARY_QUERY, true)
    const previousVisit = useRef(!linkedFolder && !linkedResource && currentUser ? libraryVisits.get(currentUser.id+':'+family) : undefined)
    const libraryRoot = useRef<HTMLDivElement>(null)
    const scrollRestored = useRef(false)
    const [folderRestored, setFolderRestored] = useState(false)

    // Folder state
    const [folders, setFolders] = useState<ResourceFolder[]>([])
    const [foldersLoading, setFoldersLoading] = useState(true)
    const [activeFolderId, setActiveFolderId] = useState<string | 'root'>('root')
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
    const [searchQuery, setSearchQuery] = useState(previousVisit.current?.query ?? '')
    const [filterType, setFilterType] = useState<LibraryFilter>(previousVisit.current?.filter ?? 'all')
    const includeChildren = true
    const [page, setPage] = useState(previousVisit.current?.page ?? 0)
    const savedView = currentUser?.preferences?.material_library
    const [jumpOverride, setJumpOverride] = useState<number | null>(null)
    const savedJump = jumpOverride ?? ([2, 5, 10, 15, 30].includes(currentUser?.preferences?.material_jump) ? currentUser!.preferences!.material_jump as number : 5)
    const [viewOverride, setViewOverride] = useState<LibraryView | null>(null)
    const view: LibraryView = viewOverride ?? {
        list: savedView?.list === true,
        columns: [3, 4, 5].includes(savedView?.columns) ? savedView.columns as number : 4,
        sort: SORT_KEYS.includes(savedView?.sort) ? savedView.sort as SortKey : 'title',
        direction: savedView?.direction === 'desc' ? 'desc' : 'asc',
    }
    const { sort, direction } = view
    const savingView = useRef(Promise.resolve())
    const savePreference = (preferences: Record<string, unknown>) => {
        savingView.current = savingView.current.then(async () => {
            try {
                const { data } = await api.patch('/core/users/me/', { preferences })
                if (data.id === currentUser?.id) setCurrentUser(data)
            } catch { toast.error(t('operationFailed')) }
        })
    }
    const changeView = (next: typeof view) => {
        setViewOverride(next)
        savePreference({ material_library: next })
    }
    const [practiceScore, setPracticeScore] = useState<Resource | null>(null)
    const [practice, setPractice] = useState<{ audio: MaterialFile; pdf: MaterialFile | null; remembered: boolean } | null>(null)
    const practiceRequest = useRef<AbortController | null>(null)
    useEffect(() => () => practiceRequest.current?.abort(), [])
    const isScore = (resource: MaterialFile) => Boolean(resource.file_url &&
        (resource.file_url.toLowerCase().split(/[?#]/)[0].endsWith('.pdf') || resource.resource_type === 'pdf' || isImageScore(resource)))
    const openPreview = (resource: Resource) => {
        practiceRequest.current?.abort()
        if (resource.file_url || safeMaterialLink(resource.external_url)) setPreview(resource)
        else void handleDownload(resource)
    }
    const resolvePractice = async (resource: Resource, selected: Resource | null, signal: AbortSignal) => {
        const type = getResourceCategory(resource)
        let score: MaterialFile | null = selected
        let remembered = false
        let audio: MaterialFile | null = type === 'audio' ? resource : null
        try {
            if (type === 'audio') {
                if (selected) {
                    const { data } = await api.get<{ audio: MaterialFile | null }>(`/resources/library/${selected.id}/practice-pair/`, { signal })
                    remembered = data.audio?.id === resource.id
                } else {
                    const { data } = await api.get<{ pdf: MaterialFile | null }>(`/resources/library/${resource.id}/practice-pair/`, { signal })
                    score = data.pdf
                    remembered = Boolean(score)
                }
            } else if (isScore(resource)) {
                const { data } = await api.get<{ audio: MaterialFile | null }>(`/resources/library/${resource.id}/practice-pair/`, { signal })
                audio = data.audio
                score = resource
                remembered = Boolean(audio)
            }
        } catch { /* An unavailable pairing must not prevent opening a file. */ }
        if (signal.aborted) return
        if (audio) {
            setPractice({ audio, pdf: score, remembered })
            setPracticeScore(null)
        } else setPreview(resource)
    }
    const openMaterial = (resource: Resource) => {
        const type = getResourceCategory(resource)
        if (type === 'musicxml' || type === 'notion') { practiceRequest.current?.abort(); void handleNotationOpen(resource); return }
        if (resource.file_url && (type === 'audio' || isScore(resource))) {
            practiceRequest.current?.abort()
            const abort = new AbortController()
            practiceRequest.current = abort
            void resolvePractice(resource, practiceScore, abort.signal)
            return
        }
        openPreview(resource)
    }
    const selectPracticeScore = async (pdf: Resource, useSaved = true) => {
        practiceRequest.current?.abort()
        const abort = new AbortController()
        practiceRequest.current = abort
        setOpenMenuId(null)
        if (useSaved) {
            try {
                const { data } = await api.get<{ audio: MaterialFile | null }>(`/resources/library/${pdf.id}/practice-pair/`, { signal: abort.signal })
                if (!abort.signal.aborted && data.audio) {
                    setPractice({ audio: data.audio, pdf, remembered: true })
                    setPracticeScore(null)
                    return
                }
            } catch { /* The authorized library remains available for manual selection. */ }
        }
        if (abort.signal.aborted) return
        setActiveFolderId('root')
        setSearchQuery('')
        setPracticeScore(pdf)
        setPage(0)
    }
    const [deleting, setDeleting] = useState<string | null>(null)
    const [movingResource, setMovingResource] = useState<Resource | null>(null)
    const [showManager, setShowManager] = useState(false)
    const locationT = useTranslations('DashboardLocation')
    useDashboardSubsection(admin && showManager ? locationT('fileManager') : t('resourcesLibrary'))
    const [managerEntry, setManagerEntry] = useState<Resource | null>(null)
    const [preview, setPreview] = useState<Resource | null>(null)
    const [provisioning, setProvisioning] = useState(false)
    const [openMenuId, setOpenMenuId] = useState<string | null>(null)
    const [preparedScore, setPreparedScore] = useState<File | null>(null)

    const fileInputRef = useRef<HTMLInputElement>(null)
    const newFolderInputRef = useRef<HTMLInputElement>(null)
    const openedFolder = useRef<string | null>(null)

    // ── Load folders ──────────────────────────

    const fetchFolders = useCallback(async () => {
        setFoldersLoading(true)
        try {
            const allFolders = await fetchAllLibraryPages(async (page: number) =>
                (await api.get('/resources/folders/', { params: { ...LIBRARY_QUERY, page, ...(family?{family:'1'}:{}) } })).data)
            setFolders(allFolders)
        } catch {
            setFolders([])
            if(family)toast.error(t('operationFailed'))
        } finally {
            setFoldersLoading(false)
        }
    }, [family,t])

    useEffect(() => { fetchFolders() }, [fetchFolders])

    useLayoutEffect(() => {
        if (folderRestored || foldersLoading || !currentUser) return
        const preferred = linkedFolder ?? previousVisit.current?.folder ?? (family?undefined:currentUser.preferences?.material_last_folder) ?? 'root'
        const selected = preferred === 'root' || folders.some(folder => folder.id === preferred) ? preferred : 'root'
        setActiveFolderId(selected)
        if (selected !== preferred || linkedFolder || linkedResource) {
            setPage(0)
            setSearchQuery('')
            setFilterType('all')
        }
        setFolderRestored(true)
    }, [folderRestored, foldersLoading, folders, currentUser, linkedFolder, linkedResource])

    useLayoutEffect(() => {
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
        setSearchQuery('')
        setFilterType('all')
    }, [board, folders, foldersLoading, linkedFolder])

    useEffect(() => {
        if (!linkedResource || !/^[a-f0-9-]{36}$/i.test(linkedResource)) return
        const abort = new AbortController()
        void api.get<Resource>(`/resources/library/${linkedResource}/`, { signal: abort.signal,params:family?{family:'1'}:undefined }).then(
            ({ data }) => {
                if (!abort.signal.aborted) void resolvePractice(data, null, abort.signal)
            },
            () => { if (!abort.signal.aborted) toast.error(board('targetNotAvailable')) },
        )
        return () => abort.abort()
    }, [board, linkedResource,family])

    const activePath = materialPath(folders, activeFolderId)
    const selectedFolder = activePath.at(-1)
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
                setActiveFolderId(folder.parent ?? 'root')
                savePreference({ material_last_folder: folder.parent ?? 'root' })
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
            title: f.name.replace(/\.[^/.]+$/, ''),
            detectedType: detectType(f),
            status: materialUploadSizeAllowed(f) ? 'idle' : 'error',
            error: materialUploadSizeAllowed(f) ? undefined : t('error_upload_size'),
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

    const sendNotationFile = async (file: File) => {
        const result = await shareFilesOrDownload([file], '', '', true)
        if (result === 'downloaded') toast(t('shareFileFallback'))
        return result
    }
    const handleNotationOpen = async (resource: Resource) => {
        if (!resource.file_url) { toast.error(t('msgFileURLUnavailable')); return }
        try {
            const filename = materialDownloadName(resource) || resource.title
            const extension = filename.split('.').pop()?.toLowerCase()
            const mime = extension === 'mxl' ? 'application/vnd.recordare.musicxml'
                : extension === 'xml' || extension === 'musicxml' ? 'application/vnd.recordare.musicxml+xml' : undefined
            const file = await prepareProtectedResource(resource.file_url, filename, mime)
            // A slow authenticated fetch can exhaust the browser's transient activation.
            if (navigator.share && navigator.canShare?.({ files: [file] }) && navigator.userActivation?.isActive === false) {
                setPreparedScore(file)
            } else await sendNotationFile(file)
        } catch { toast.error(t('shareFailed')) }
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
            if (getResourceCategory(resource) === 'notion' || getResourceCategory(resource) === 'musicxml') {
                await handleNotationOpen(resource)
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

    const filteredResources = useMemo(() => {
        const scope = libraryFolderIds(folders, activeFolderId, includeChildren)
        const matching = filterLibraryResources(
            resources as Resource[], scope, practiceScore ? 'audio' : filterType, practiceScore ? '' : searchQuery,
            (resource: Resource) => {
                const type = getResourceCategory(resource)
                return type === 'video' || type === 'link' ? 'other' : type
            },
        )
        return sortLibraryResources(practiceScore ? matching.filter((resource: Resource) => matchesMaterialSearch(resource, searchQuery)) : matching, sort, locale, (resource: Resource) => t('type_' + getResourceCategory(resource)), direction)
    }, [resources, folders, activeFolderId, includeChildren, filterType, searchQuery, sort, direction, locale, practiceScore, t])
    const matchingAudio = useMemo(() => {
        if (!practiceScore) return []
        const normalize = (text?: string | null) => (text ?? '').normalize('NFKC').toLowerCase()
            .replace(/\.[a-z0-9]+$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
        return (resources as Resource[]).filter(file => {
            if (getResourceCategory(file) !== 'audio' || !file.file_url) return false
            const matchingComposer = !file.composer || !practiceScore.composer ||
                normalize(file.composer) === normalize(practiceScore.composer)
            if (!matchingComposer) return false
            return normalize(file.title) === normalize(practiceScore.title) ||
                normalize(file.file_url.split('/').pop()) === normalize(practiceScore.file_url?.split('/').pop())
        })
    }, [resources, practiceScore])
    // Decide from the entire filtered result, not just the current page, so pagination does not change the layout.
    const compactTiles = filteredResources.length > 0 && filteredResources.every(resource => {
        const type = getResourceCategory(resource)
        return !resource.file_url || (type !== 'pdf' && type !== 'image')
    })
    const pageCount = Math.ceil(filteredResources.length / PAGE_SIZE)
    const currentPage = Math.min(page, Math.max(0, pageCount - 1))
    const pageResources = filteredResources.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
    const folderPaths = folders.map(folder => ({
        id: folder.id,
        label: materialPath(folders, folder.id).map(folderLabel).join(' / '),
    })).sort((a, b) => a.label.localeCompare(b.label, locale, { numeric: true }))
    const pathLabels = new Map(folderPaths.map(folder => [folder.id, folder.label]))
    const scoreFolders = libraryScoreFolderIds(folders)
    const practiceScores = sortLibraryResources((resources as Resource[]).filter(resource =>
        scoreFolders.has(resource.folder) && isScore(resource)
    ), 'title', locale, getResourceCategory, 'asc') as Resource[]
    const selectFolder = (id: string) => {
        setActiveFolderId(id)
        if (!family&&!practiceScore) savePreference({ material_last_folder: id })
        setPage(0)
        setOpenMenuId(null)
        setShowNewFolderInput(false)
    }
    const filterClass = 'min-h-10 rounded-md border border-border bg-card px-2 text-sm'
    const toolbarSelect = 'h-9 min-w-0 max-w-[10rem] rounded-design-control border-0 bg-card text-card-foreground px-2 text-xs font-semibold shadow-design focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary'
    const toolbarGroup = 'flex min-w-0 shrink-0 items-center gap-1 rounded-design-group border border-border bg-muted p-1'
    const typeLabel = (type: DisplayType) => t('type_' + type)
    const typeFilters: DisplayType[] = ['pdf', 'audio', 'image', 'musicxml', 'notion', 'other']
    const menuButton = 'flex min-h-11 w-full items-center justify-start gap-2 rounded px-3 py-2 text-left text-sm font-medium text-media-text hover:bg-accent/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-media-text/80'

    // The grid has stable tile geometry. Restore the last reading position
    // once the fresh list and permitted folders have been loaded.
    useLayoutEffect(() => {
        if (loading || !folderRestored || showManager || !currentUser || !libraryRoot.current) return
        const scroller = libraryRoot.current.closest<HTMLElement>('.dashboard-main')
        if (!scroller) return
        const userId = currentUser.id+':'+family
        const prior = previousVisit.current
        if (!scrollRestored.current) {
            scrollRestored.current = true
            const same = prior && prior.folder === activeFolderId && prior.page === currentPage &&
                prior.query === searchQuery && prior.filter === filterType && prior.includeChildren === includeChildren
            scroller.scrollTop = same ? prior.scrollTop : 0
        }
        const remember = () => {
            if (practiceScore) return
            libraryVisits.set(userId, {
                folder: activeFolderId, page: currentPage, scrollTop: scroller.scrollTop,
                query: searchQuery, filter: filterType, includeChildren,
            })
        }
        remember()
        scroller.addEventListener('scroll', remember, { passive: true })
        return () => scroller.removeEventListener('scroll', remember)
    }, [loading, folderRestored, showManager, currentUser?.id, activeFolderId, currentPage, searchQuery, filterType, includeChildren, practiceScore])

    // ── Loading ───────────────────────────────

    // Keep the manager inside the dashboard workspace and mounted during refreshes.
    if (admin && showManager) {
        return <MaterialManager initialMove={managerEntry}
            close={() => setShowManager(false)} refreshLibrary={refreshLibrary} />
    }

    if (loading || !folderRestored) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
                <Loader2 className="w-10 h-10 text-primary-text animate-spin" />
                <p className="text-xs font-black text-muted-foreground uppercase tracking-widest">{t('loadingLibrary')}</p>
            </div>
        )
    }

    // ─────────────────────────────────────────
    // Render
    // ─────────────────────────────────────────

    return (
        <div ref={libraryRoot}
            className="min-w-0 px-3 sm:px-4 pb-5 space-y-3"
            onDragOver={handlePageDragOver}
            onDragLeave={handlePageDragLeave}
            onDrop={handlePageDrop}
        >
            {/* ── Page-level drop overlay ── */}
            {isDragging && (
                <div className="fixed inset-0 z-50 bg-primary/5 border-4 border-dashed border-primary/40 rounded-none flex items-center justify-center pointer-events-none">
                    <div className="text-center space-y-3">
                        <CloudUpload className="w-16 h-16 text-primary-text mx-auto animate-bounce" />
                        <p className="text-xl font-black text-primary-text uppercase tracking-widest">{t('dropFilesAnywhere')}</p>
                        <p className="text-sm font-medium text-primary-text/60">{t('releaseToAddToUploadQueue')}</p>
                    </div>
                </div>
            )}

            {/* ── Header ── */}
            <PageHeading title={<ResourceSectionHeading active="materials"><GestureInfo className="ml-2" gestures={['openMaterial','materialContext']}/></ResourceSectionHeading>} className="pt-4 mx-1 sm:mx-2 lg:mx-4" actions={<>{admin && <><PageAction variant="outline" onClick={provisionFolders} disabled={provisioning}>{t('provisionStudents')}</PageAction><PageAction variant="outline" onClick={() => {setManagerEntry(null); setShowManager(true)}}><Columns2 className="size-4" />{t('manager')}</PageAction></>}{canWriteHere && <PageAction onClick={() => setShowUploadPanel(true)}><CloudUpload className="size-4" />{t('uploadFiles')}</PageAction>}</>} />

            {practiceScore && <div className="flex flex-wrap items-center gap-2 rounded-md border bg-card p-2">
                <p className="text-sm font-semibold">{t('choosePracticeAudio', { title: practiceScore.title })}</p>
                {matchingAudio.filter(audio => matchesMaterialSearch(audio, searchQuery)).map(audio => <Button key={audio.id} size="sm" variant="outline"
                    onClick={() => { practiceRequest.current?.abort(); openMaterial(audio) }}>{audio.title}</Button>)}
                <Button className="ml-auto" variant="ghost" onClick={() => {
                    practiceRequest.current?.abort()
                    setPracticeScore(null)
                    setPage(0)
                }}>{t('cancel')}</Button>
            </div>}
            <div className="flex min-w-0 flex-wrap lg:flex-nowrap items-center justify-center gap-2 bg-card p-2 rounded-design-panel border border-border shadow-design-raised">
                <div className={toolbarGroup}>
                <MaterialFolderPicker folders={folders} value={activeFolderId} label={folderLabel} change={selectFolder} />
                {canWriteHere && <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 rounded-design-control bg-card text-card-foreground shadow-design" title={t('newFolder')} aria-label={t('newFolder')}
                    onClick={() => { setShowNewFolderInput(value => !value); setTimeout(() => newFolderInputRef.current?.focus(), 0) }}>
                    <FolderPlus className="size-4" />
                </Button>}
                </div>
                <div className={toolbarGroup}>
                <select aria-label={t('fileType')} className={toolbarSelect}
                    disabled={Boolean(practiceScore)} value={practiceScore ? 'audio' : filterType} onChange={event => { setFilterType(event.target.value as typeof filterType); setPage(0) }}>
                    <option value="all">{t('allFileTypes')}</option>
                    {typeFilters.map(type => <option key={type} value={type}>{typeLabel(type)}</option>)}
                </select>
                </div>
                <ClearableSearchInput type="search" aria-label={t('searchResources')} className="h-11 rounded-design-group border-2 border-transparent bg-muted px-3 text-sm font-medium text-card-foreground outline-none focus:border-primary"
                    placeholder={t('searchResources')} value={searchQuery}
                    onChange={event => { setSearchQuery(event.target.value); setPage(0) }}  onClear={()=>{setSearchQuery('');setPage(0)}} wrapperClassName="flex-1 w-auto min-w-[5rem]"/>
                <div className={toolbarGroup}>
                    <select aria-label={t('sortOrder')} className={toolbarSelect} value={sort}
                        onChange={event => {
                            const next = event.target.value as SortKey
                            changeView({ ...view, sort: next, direction: ['upload', 'date', 'size'].includes(next) ? 'desc' : 'asc' })
                            setPage(0)
                            setOpenMenuId(null)
                        }}>
                        {SORT_KEYS.map(value => <option key={value} value={value}>{t(value === 'title' ? 'sort_alphabetical' : 'sort_' + value)}</option>)}
                    </select>
                    <Button type="button" variant="outline" size="icon"
                        className="h-9 w-9 shrink-0 rounded-design-control border-0 bg-card text-card-foreground shadow-design"
                        aria-label={t(direction === 'asc' ? 'sortAscending' : 'sortDescending')}
                        title={t(direction === 'asc' ? 'sortAscending' : 'sortDescending')}
                        onClick={() => { changeView({ ...view, direction: direction === 'asc' ? 'desc' : 'asc' }); setPage(0); setOpenMenuId(null) }}>
                        {direction === 'asc' ? <ArrowUp className="size-5" /> : <ArrowDown className="size-5" />}
                    </Button>
                </div>
                <div className={toolbarGroup}>
                <select aria-label={t('viewMode')} className={toolbarSelect} value={view.list ? 'list' : 'thumbs'}
                    onChange={event => changeView({ ...view, list: event.target.value === 'list' })}>
                    <option value="thumbs">{t('thumbnailView')}</option>
                    <option value="list">{t('listView')}</option>
                </select>
                {!view.list && <select aria-label={t('thumbnailSize')} className={toolbarSelect} value={view.columns}
                    onChange={event => changeView({ ...view, columns: Number(event.target.value) })}>
                    {[3, 4, 5].map(columns => <option key={columns} value={columns}>{t('tilesPerRow', { count: columns })}</option>)}
                </select>}
                </div>
                {role === 'student' && selectedFolder?.can_edit && <>
                    <Button variant="ghost" size="icon" aria-label={t('rename')} onClick={() => void changeFolder(selectedFolder, 'rename')}><Pencil className="size-4" /></Button>
                    {selectedFolder.can_delete && <Button variant="ghost" size="icon" aria-label={t('delete')} onClick={() => void changeFolder(selectedFolder, 'delete')}><Trash className="size-4" /></Button>}
                </>}
            </div>
            {canWriteHere && showNewFolderInput && <form className="flex gap-2"
                onSubmit={event => { event.preventDefault(); void createFolder() }}>
                <input ref={newFolderInputRef} className={filterClass} aria-label={t('folderName')} placeholder={t('folderName')}
                    value={newFolderName} onChange={event => setNewFolderName(event.target.value)} />
                <Button type="submit" disabled={creatingFolder || !newFolderName.trim()}>{t('newFolder')}</Button>
                <Button type="button" variant="ghost" size="icon" aria-label={t('closeWindow')} onClick={() => setShowNewFolderInput(false)}><X className="size-4" /></Button>
            </form>}
            {pageResources.length ? <div className={view.list ? 'overflow-x-auto' : 'grid gap-2'}
                style={view.list ? undefined : { gridTemplateColumns: `repeat(${view.columns}, minmax(0, 1fr))` }}
                role={view.list ? 'table' : undefined}>
                {view.list && <div role="row" className="grid min-w-[35rem] grid-cols-[2fr_1fr_1.5fr_5rem_7rem_3rem] gap-2 bg-muted px-2 py-2 text-xs font-semibold">
                    {['sort_title', 'fileType', 'libraryFolders', 'sort_size', 'sort_date', 'entryActions'].map(key =>
                        <span role="columnheader" key={key} className={key === 'entryActions' ? 'sr-only' : undefined}>{t(key)}</span>)}
                </div>}
                {pageResources.map(resource => {
                    const type = getResourceCategory(resource)
                    const open = () => {
                        practiceRequest.current?.abort()
                        openMaterial(resource)
                    }
                    const toggleMenu = () => setOpenMenuId(openMenuId === resource.id ? null : resource.id)
                    return <div key={resource.id} role={view.list ? 'row' : undefined}
                        className={view.list
                            ? 'grid min-w-[35rem] grid-cols-[2fr_1fr_1.5fr_5rem_7rem_3rem] items-center gap-2 border-b px-2 text-sm'
                            : 'relative isolate flex min-w-0 flex-col rounded-design-control border border-border bg-card shadow-design'}>
                        <div role={view.list ? 'cell' : undefined} className={view.list ? 'min-w-0' : 'flex min-w-0 flex-1 flex-col'}>
                            <MaterialOpenButton className={view.list
                                ? 'flex min-h-10 w-full items-center gap-2 text-left'
                                : `flex h-full min-w-0 w-full flex-1 select-none flex-col items-center justify-start rounded-design-control p-2 text-center text-sm ${compactTiles ? 'gap-1' : 'gap-2'}`}
                                open={open} singleClick={Boolean(practiceScore)} context={() => setOpenMenuId(resource.id)} title={resource.title}>
                                {view.list ? <ResourceIcon type={type} /> :
                                    <span className={`relative z-0 flex w-full shrink-0 items-center justify-center overflow-hidden rounded-design-control ${compactTiles ? 'h-16 sm:h-20' : 'aspect-[210/297]'}`}>
                                        {currentUser && resource.file_url && (type === 'pdf' || type === 'image')
                                            ? <MaterialThumbnail key={JSON.stringify([currentUser.id, resource.id, resource.thumbnail_version ?? resource.file_version ?? resource.file_url])}
                                                file={resource} kind={type} userId={currentUser.id}
                                                fallback={<ResourceTileArt type={type} label={typeLabel(type)} />} />
                                            : <ResourceTileArt type={type} label={typeLabel(type)} compact={compactTiles}
                                                extension={resource.file_url?.split(/[?#]/)[0].match(/\.([a-z0-9]{1,10})$/i)?.[1].toUpperCase()} />}
                                    </span>}
                                <span className={view.list ? 'min-w-0 break-words font-medium' : `mt-auto flex w-full min-w-0 flex-col items-center justify-center break-words px-1 pb-1 font-medium [overflow-wrap:anywhere] ${compactTiles ? 'min-h-8' : 'min-h-10'}`}>
                                    {compactTiles && !view.list && resource.composer && !resource.title.toLocaleLowerCase(locale).includes(resource.composer.toLocaleLowerCase(locale)) && <span className="text-xs font-normal text-secondary-foreground">{resource.composer}</span>}
                                    <span className="min-w-0 max-w-full [overflow-wrap:anywhere]">{resource.title}</span>
                                </span>
                            </MaterialOpenButton>
                        </div>
                        {view.list && <>
                            <span role="cell">{typeLabel(type)}</span>
                            <span role="cell" className="break-words">{pathLabels.get(resource.folder ?? '') ?? t('root')}</span>
                            <span role="cell">{resource.file_size == null ? '—' : formatBytes(resource.file_size)}</span>
                            <span role="cell">{new Date(resource.updated_at).toLocaleDateString(locale)}</span>
                        </>}
                        <div role={view.list ? 'cell' : undefined} className={view.list ? 'relative' : 'absolute right-0 top-0 z-10'}>
                            <Button id={'material-menu-' + resource.id} variant="ghost" size="icon" className={view.list ? undefined : 'm-1 border border-border bg-secondary text-secondary-foreground shadow-design hover:bg-accent'}
                                aria-label={t('entryActions')} aria-expanded={openMenuId === resource.id}
                                onClick={toggleMenu}><MoreVertical className="size-4" /></Button>
                            {openMenuId === resource.id && <MaterialPopup anchorId={'material-menu-' + resource.id}
                                label={t('entryActions')} close={() => setOpenMenuId(null)}>
                                <div className="divide-y divide-white/10">
                                    {isScore(resource) && <>
                                        <button type="button" className={menuButton} onClick={() => void selectPracticeScore(resource)}><Music />{t('practiceAction')}</button>
                                        <button type="button" className={menuButton} onClick={() => void selectPracticeScore(resource, false)}><Headphones />{t('menuChooseAudio')}</button>
                                    </>}
                                    {type === 'musicxml' || type === 'notion'
                                        ? <button type="button" className={menuButton} onClick={() => { setOpenMenuId(null); void handleNotationOpen(resource) }}><FileMusic />{t('openNotation')}</button>
                                        : <button type="button" className={menuButton} onClick={() => { setOpenMenuId(null); type === 'audio' ? open() : openPreview(resource) }}><Eye />{t('preview')}</button>}
                                    <button type="button" className={menuButton} onClick={() => { void handleDownload(resource); setOpenMenuId(null) }}>
                                        {type === 'link' ? <ExternalLink /> : <Download />}{t(type === 'link' ? 'open' : 'download')}
                                    </button>
                                    {admin && <button type="button" className={menuButton} onClick={() => { setOpenMenuId(null); router.push('/dashboard/messages?compose=1&resource=' + encodeURIComponent(resource.id)) }}><Mail />{t('menuMail')}</button>}
                                    {staff && <button type="button" className={menuButton} onClick={() => { void handleShare(resource); setOpenMenuId(null) }}><Share2 />{t('menuShare')}</button>}
                                    {staff && resource.can_edit && <button type="button" className={menuButton} onClick={() => {
                                        if (admin) { setManagerEntry(resource); setShowManager(true) }
                                        else setMovingResource(resource)
                                        setOpenMenuId(null)
                                    }}><MoveRight />{t('menuMove')}</button>}
                                    {!family&&resource.can_edit && <button type="button" className={menuButton} onClick={() => { void renameResource(resource); setOpenMenuId(null) }}><Pencil />{t('rename')}</button>}
                                    {!family&&resource.can_delete && <button type="button" className={menuButton} disabled={deleting === resource.id}
                                        onClick={() => { void handleDelete(resource.id); setOpenMenuId(null) }}><Trash />{t('delete')}</button>}
                                </div>
                            </MaterialPopup>}
                        </div>
                    </div>
                })}
            </div> : <p className="py-8 text-center text-sm text-muted-foreground">{t('noMatchingMaterials')}</p>}
            {pageCount > 1 && <div className="flex items-center justify-center gap-2">
                <Button variant="outline" disabled={!currentPage} onClick={() => { setPage(currentPage - 1); setOpenMenuId(null) }}>{t('previousPage')}</Button>
                <span aria-live="polite" className="text-sm">{t('pageNumber', { page: currentPage + 1, total: pageCount })}</span>
                <Button variant="outline" disabled={currentPage + 1 >= pageCount} onClick={() => { setPage(currentPage + 1); setOpenMenuId(null) }}>{t('nextPage')}</Button>
            </div>}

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
                    <div className="fixed right-0 top-0 h-full w-full max-w-lg z-50 bg-card shadow-design-raised flex flex-col animate-in slide-in-from-right duration-300">

                        {/* Panel header */}
                        <div className="flex items-center justify-between px-8 py-6 border-b border-border">
                            <div>
                                <h2 className="text-lg font-black text-foreground uppercase tracking-tighter">{t('uploadFiles')}</h2>
                                <p className="text-design-10 font-bold text-muted-foreground uppercase tracking-widest mt-0.5">
                                    {t('uploadingTo', { folder: folderLabel(activePath.at(-1)) })}
                                </p>
                            </div>
                            <button
                                onClick={() => !uploadingAll && setShowUploadPanel(false)}
                                className="p-2 rounded-design-control hover:bg-accent text-muted-foreground hover:text-secondary-foreground transition-colors"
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
                            className={`mx-4 sm:mx-6 mt-6 border-2 border-dashed rounded-design-panel p-6 sm:p-10 text-center cursor-pointer transition-all flex-shrink-0 ${panelDragging ? 'border-primary bg-primary/[0.03]' : 'border-border hover:border-primary/50 hover:bg-accent/50'
                                }`}
                        >
                            <input
                                ref={fileInputRef}
                                type="file"
                                multiple
                                className="hidden"
                                onChange={e => e.target.files && addFilesToQueue(e.target.files)}
                            />
                            <CloudUpload className={`w-8 h-8 sm:w-10 sm:h-10 mx-auto mb-3 transition-colors ${panelDragging ? 'text-primary-text' : 'text-muted-foreground'}`} />
                            <p className="text-xs font-black text-secondary-foreground uppercase tracking-widest">{t('dropFilesHere')}</p>
                            <p className="text-design-10 font-bold text-muted-foreground mt-1">{t('orClickToBrowseSelectMultiple')}</p>
                        </div>

                        {/* Queue */}
                        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
                            {queue.length === 0 && (
                                <p className="text-center text-design-10 font-black text-muted-foreground uppercase tracking-widest py-8">{t('addFilesAboveToGetStarted')}</p>
                            )}

                            {queue.map(item => (
                                <div key={item.id} className={`bg-muted rounded-design-group p-4 flex gap-3 items-start transition-all ${item.status === 'done' ? 'bg-success-soft' : item.status === 'error' ? 'bg-error-soft' : ''
                                    }`}>
                                    <div className="w-10 h-10 bg-card rounded-design-control flex items-center justify-center shadow-design shrink-0">
                                        <ResourceIcon type={item.detectedType} size="w-4 h-4" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-xs font-black text-foreground truncate">{item.file.name}</p>
                                        <p className="text-design-10 font-medium text-muted-foreground mt-0.5">{formatBytes(item.file.size)}</p>

                                        {/* Progress bar */}
                                        {item.status === 'uploading' && (
                                            <div className="mt-2 h-1.5 bg-accent rounded-full overflow-hidden">
                                                <div
                                                    className="h-full bg-primary rounded-full transition-all duration-200"
                                                    style={{ width: `${item.progress}%` }}
                                                />
                                            </div>
                                        )}

                                        {item.status === 'error' && (
                                            <p className="text-design-10 text-error font-bold mt-1">{item.error}</p>
                                        )}
                                    </div>

                                    {/* Status icon */}
                                    <div className="shrink-0">
                                        {item.status === 'done' && <CheckCircle2 className="w-5 h-5 text-success" />}
                                        {item.status === 'error' && <AlertCircle className="w-5 h-5 text-error" />}
                                        {item.status === 'uploading' && <Loader2 className="w-5 h-5 text-primary-text animate-spin" />}
                                        {item.status === 'idle' && (
                                            <button onClick={() => removeFromQueue(item.id)} className="text-muted-foreground hover:text-error transition-colors">
                                                <X className="w-5 h-5" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Footer actions */}
                        <div className="px-6 py-6 border-t border-border flex flex-col sm:flex-row gap-3">
                            {queue.some(q => q.status === 'done') && (
                                <Button variant="ghost" onClick={clearCompleted} className="text-design-10 font-black uppercase tracking-widest text-muted-foreground py-6 sm:py-2">
                                    {t('clearDone')}
                                </Button>
                            )}
                            <Button
                                onClick={uploadAll}
                                disabled={uploadingAll || !queue.some(q => q.status === 'idle')}
                                className="flex-1 py-6 gap-2 font-black uppercase tracking-widest text-design-10 shadow-design-raised"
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
                        <div className="bg-card rounded-t-design-panel sm:rounded-design-panel shadow-design-raised w-full max-w-md p-6 sm:p-10 space-y-6 animate-in slide-in-from-bottom sm:zoom-in-95">
                            <div>
                                <h2 className="text-lg font-black text-foreground uppercase tracking-tighter">{t('moveResource')}</h2>
                                <p className="text-xs text-muted-foreground mt-1 font-medium">{t('chooseADestinationFor')} <span className="font-black text-foreground">{movingResource.title}</span></p>
                            </div>

                            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                                {/* Root option */}
                                <button
                                    onClick={() => handleMoveResource(null)}
                                    className="w-full flex items-center gap-3 px-4 py-3 rounded-design-group hover:bg-primary/5 hover:text-primary-text text-secondary-foreground transition-all text-left"
                                >
                                    <Home className="w-4 h-4 shrink-0" />
                                    <span className="text-sm font-bold">{t('rootNoFolder')}</span>
                                </button>

                                {folders.map(folder => (
                                    <button
                                        key={folder.id}
                                        onClick={() => handleMoveResource(folder.id)}
                                        disabled={movingResource.folder === folder.id}
                                        className="w-full flex items-center gap-3 px-4 py-3 rounded-design-group hover:bg-primary/5 hover:text-primary-text text-secondary-foreground transition-all text-left disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                        <Folder className="w-4 h-4 text-warning shrink-0" />
                                        <span className="text-sm font-bold">{folderLabel(folder)}</span>
                                        {movingResource.folder === folder.id && (
                                            <span className="ml-auto text-design-10 font-black text-primary-text uppercase">{t('current')}</span>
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
            {practice && <MaterialPractice key={practice.audio.id} audio={practice.audio} initialPdf={practice.pdf}
                remembered={practice.remembered} close={() => setPractice(null)} savedJump={savedJump}
                changeJump={value => { setJumpOverride(value); savePreference({ material_jump: value }) }}
                scores={practiceScores} />}
            {preparedScore && <MaterialDialog label={t('openNotation')} close={() => setPreparedScore(null)}>
                <h2 className="mb-2 font-semibold">{preparedScore.name}</h2>
                <p className="mb-3 text-sm text-secondary-foreground">{t('notationReady')}</p>
                <div className="flex flex-wrap gap-2">
                    <Button onClick={() => {
                        const file = preparedScore
                        void sendNotationFile(file).then(result => { if (result !== 'cancelled') setPreparedScore(null) })
                            .catch(() => toast.error(t('shareFailed')))
                    }}><FileMusic className="mr-2 size-4" />{t('openNotation')}</Button>
                    <Button variant="outline" onClick={() => setPreparedScore(null)}>{t('cancel')}</Button>
                </div>
            </MaterialDialog>}
            {preview && (preview.file_url?.split(/[?#]/)[0].toLowerCase().endsWith('.md')
                ? <MaterialMarkdownEditor key={preview.id} file={preview} close={()=>{setPreview(null);refreshLibrary()}} />
                : getResourceCategory(preview) === 'pdf' && preview.file_url
                ? <MaterialPdfViewer key={preview.id} file={preview} close={() => setPreview(null)} />
                : <MaterialPreview file={preview} close={() => setPreview(null)} />)}
        </div>
    )
}
