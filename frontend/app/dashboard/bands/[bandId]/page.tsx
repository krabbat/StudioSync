'use client'

import PrivateImage from '@/components/PrivateImage'
import { useTranslations } from 'next-intl'
import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import {
    Music, Users as UsersIcon, Loader2, ArrowLeft,
    Mail, Upload, Download, ExternalLink, Trash,
    FileText, Video, Image as ImageIcon, Link as LinkIcon,
    File, Search, Plus, X, Sparkles, BookOpen, ChevronLeft,
    Library, CalendarDays, RefreshCw, MapPin, Clock
} from 'lucide-react'
import api from '@/services/api'
import { toast } from 'react-hot-toast'
import { Button } from '@/components/ui/button'
import { Dialog, DialogHeader, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { downloadAuthenticatedFile } from '@/lib/utils'

type ResourceType = 'pdf' | 'audio' | 'video' | 'image' | 'link' | 'other'

interface Resource {
    id: string
    title: string
    description: string
    resource_type: ResourceType
    file: string | null
    file_url: string | null
    external_url: string
    tags: string[]
    category: string
    uploaded_by_name: string
    created_at: string
}

interface BandMember {
    id: string
    full_name: string
    instrument: string
}

interface Band {
    id: string
    name: string
    genre: string
    photo: string | null
    billing_email: string
    notes: string
    members_count: number
    member_details: BandMember[]
    ical_feed_url: string
    last_calendar_sync: string | null
}

interface ExternalEvent {
    id: string
    title: string
    description: string
    start_time: string
    end_time: string
}

export default function BandDetailPage() {
  const t = useTranslations('BandDetail')
    const params = useParams()
    const router = useRouter()
    const bandId = params.bandId as string

    const [band, setBand] = useState<Band | null>(null)
    const [resources, setResources] = useState<Resource[]>([])
    const [externalEvents, setExternalEvents] = useState<ExternalEvent[]>([])
    const [syncing, setSyncing] = useState(false)
    const [loading, setLoading] = useState(true)
    const [uploading, setUploading] = useState(false)
    const [showUploadModal, setShowUploadModal] = useState(false)
    const [searchQuery, setSearchQuery] = useState('')
    const [filterType, setFilterType] = useState<ResourceType | 'all'>('all')
    const [deleting, setDeleting] = useState<string | null>(null)
    const [isDragging, setIsDragging] = useState(false)
    const fileInputRef = useRef<HTMLInputElement>(null)

    const [uploadForm, setUploadForm] = useState({
        title: '',
        description: '',
        resource_type: 'pdf' as ResourceType,
        file: null as File | null,
        external_url: '',
        category: '',
        tags: [] as string[]
    })

    const fetchBandData = async () => {
        try {
            const [bandResponse, resourcesResponse, eventsResponse] = await Promise.all([
                api.get(`/core/bands/${bandId}/`),
                api.get(`/resources/library/?band=${bandId}`),
                api.get(`/gigs/external-events/?band=${bandId}`),
            ])

            setBand(bandResponse.data)
            setResources(resourcesResponse.data.results || resourcesResponse.data || [])
            const evts = eventsResponse.data.results ?? eventsResponse.data ?? []
            setExternalEvents(evts)
        } catch (error) {
            console.error('Failed to fetch band data:', error)
            toast.error(t('msgFailedToLoadBandDetails'))
            router.push('/dashboard/bands')
        } finally {
            setLoading(false)
        }
    }

    const handleSync = async () => {
        setSyncing(true)
        try {
            const res = await api.post('/gigs/external-events/sync/', { band_id: bandId })
            setExternalEvents(res.data.events ?? [])
            toast.success(t('msgCalendarSyncedWith317booking'))
        } catch (err: any) {
            const msg = err.response?.data?.detail || 'Sync failed'
            toast.error(msg)
        } finally {
            setSyncing(false)
        }
    }

    useEffect(() => {
        if (bandId) {
            fetchBandData()
        }
    }, [bandId])

    const getIcon = (type: ResourceType, size: string = 'w-6 h-6') => {
        switch (type) {
            case 'audio':
                return <Music className={`${size} text-information`} />
            case 'video':
                return <Video className={`${size} text-error`} />
            case 'image':
                return <ImageIcon className={`${size} text-category-violet`} />
            case 'link':
                return <LinkIcon className={`${size} text-success`} />
            case 'pdf':
                return <FileText className={`${size} text-warning`} />
            default:
                return <File className={`${size} text-muted-foreground`} />
        }
    }

    const handleDragOver = useCallback((e: React.DragEvent) => {
        e.preventDefault()
        setIsDragging(true)
    }, [])

    const handleDragLeave = useCallback((e: React.DragEvent) => {
        e.preventDefault()
        setIsDragging(false)
    }, [])

    const handleDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault()
        setIsDragging(false)

        const files = Array.from(e.dataTransfer.files)
        if (files.length > 0) {
            handleFileSelect(files[0])
        }
    }, [])

    const handleFileSelect = (file: File) => {
        let resourceType: ResourceType = 'other'
        if (file.type.startsWith('audio/')) resourceType = 'audio'
        else if (file.type.startsWith('video/')) resourceType = 'video'
        else if (file.type.startsWith('image/')) resourceType = 'image'
        else if (file.type === 'application/pdf') resourceType = 'pdf'

        setUploadForm(prev => ({
            ...prev,
            file,
            resource_type: resourceType,
            title: prev.title || file.name.replace(/\.[^/.]+$/, '')
        }))
        setShowUploadModal(true)
    }

    const handleUpload = async () => {
        if (!uploadForm.title) {
            toast.error(t('msgTitleRequired'))
            return
        }

        if (uploadForm.resource_type === 'link' && !uploadForm.external_url) {
            toast.error(t('msgExternalURLRequired'))
            return
        }

        if (uploadForm.resource_type !== 'link' && !uploadForm.file) {
            toast.error(t('msgFileRequired'))
            return
        }

        setUploading(true)
        try {
            const formData = new FormData()
            formData.append('title', uploadForm.title)
            formData.append('description', uploadForm.description)
            formData.append('resource_type', uploadForm.resource_type)
            formData.append('category', uploadForm.category)
            formData.append('tags', JSON.stringify(uploadForm.tags))
            formData.append('band', bandId)

            if (uploadForm.resource_type === 'link') {
                formData.append('external_url', uploadForm.external_url)
            } else if (uploadForm.file) {
                formData.append('file', uploadForm.file)
            }

            await api.post('/resources/library/', formData, {
                headers: {
                    'Content-Type': 'multipart/form-data'
                }
            })

            toast.success(t('msgResourceAddedToBandRepository'))
            setShowUploadModal(false)
            setUploadForm({
                title: '',
                description: '',
                resource_type: 'pdf',
                file: null,
                external_url: '',
                category: '',
                tags: []
            })
            fetchBandData()
        } catch (error: any) {
            console.error('Upload failed:', error)
            toast.error(error.response?.data?.message || 'Upload failed')
        } finally {
            setUploading(false)
        }
    }

    const handleDownload = async (resource: Resource) => {
        if (resource.resource_type === 'link') {
            window.open(resource.external_url, '_blank')
            return
        }

        if (!resource.file_url) {
            toast.error(t('msgFileURLUnavailable'))
            return
        }

        try {
            await downloadAuthenticatedFile(resource.file_url, resource.title)
            toast.success(t('msgDownloadInitiated'))
        } catch (error) {
            console.error('Download failed:', error)
            toast.error(t('msgDownloadFailed'))
        }
    }

    const handleDelete = async (resourceId: string) => {
        if (!confirm(t('msgAreYouSureYouWantToDeleteThisResource'))) {
            return
        }

        setDeleting(resourceId)
        try {
            await api.delete(`/resources/library/${resourceId}/`)
            toast.success(t('msgResourceDeleted'))
            fetchBandData()
        } catch (error) {
            console.error('Delete failed:', error)
            toast.error(t('msgDeleteFailed'))
        } finally {
            setDeleting(null)
        }
    }

    const filteredResources = resources.filter((resource: Resource) => {
        const matchesSearch = resource.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                            resource.description.toLowerCase().includes(searchQuery.toLowerCase())
        const matchesFilter = filterType === 'all' || resource.resource_type === filterType
        return matchesSearch && matchesFilter
    })

    const resourceTypes: { value: ResourceType | 'all'; label: string }[] = [
        { value: 'all', label: 'All Resources' },
        { value: 'pdf', label: 'PDFs' },
        { value: 'audio', label: 'Audio' },
        { value: 'video', label: 'Video' },
        { value: 'image', label: 'Images' },
        { value: 'link', label: 'Links' },
    ]

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4 animate-in fade-in duration-500">
                <Loader2 className="w-10 h-10 text-primary-text animate-spin" />
                <p className="text-xs font-black text-muted-foreground uppercase tracking-widest">{t('loadingBand')}</p>
            </div>
        )
    }

    if (!band) {
        return null
    }

    return (
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pb-12 space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
            {/* Back Button */}
            <Button
                variant="ghost"
                onClick={() => router.push('/dashboard/bands')}
                className="gap-2 text-secondary-foreground hover:text-foreground -ml-2"
            >
                <ChevronLeft className="w-4 h-4" />
                {t('backToBands')}
            </Button>

            {/* Band Header */}
            <div className="bg-card rounded-design-panel border border-border p-8 md:p-12 shadow-design">
                <div className="flex flex-col md:flex-row gap-8 items-start">
                    {/* Band Photo */}
                    <div className="relative">
                        {band.photo ? (
                            <div className="w-32 h-32 rounded-design-panel overflow-hidden border-4 border-white shadow-design-raised bg-muted">
                                <PrivateImage src={band.photo} alt={band.name} className="w-full h-full object-cover" />
                            </div>
                        ) : (
                            <div className="w-32 h-32 bg-primary rounded-design-panel flex items-center justify-center shadow-design-raised border-4 border-white">
                                <Music className="w-16 h-16 text-white" />
                            </div>
                        )}
                    </div>

                    {/* Band Info */}
                    <div className="flex-1 space-y-4">
                        <div className="space-y-2">
                            <div className="flex items-center gap-3 flex-wrap">
                                <h1 className="workspace-title">
                                    {band.name}
                                </h1>
                                {band.genre && (
                                    <span className="px-4 py-2 bg-primary/10 text-primary-text text-xs font-black uppercase tracking-widest rounded-design-control border border-primary/20">
                                        {band.genre}
                                    </span>
                                )}
                            </div>
                            <div className="flex items-center gap-6 text-sm font-bold text-muted-foreground">
                                <div className="flex items-center gap-2">
                                    <Mail className="w-4 h-4" />
                                    {band.billing_email}
                                </div>
                                <div className="flex items-center gap-2">
                                    <UsersIcon className="w-4 h-4" />
                                    {band.members_count} Members
                                </div>
                            </div>
                        </div>

                        {band.notes && (
                            <div className="bg-muted/50 rounded-design-group p-6 border border-border">
                                <p className="text-sm font-medium text-secondary-foreground italic leading-relaxed">
                                    "{band.notes}"
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Band Members */}
            {band.member_details && band.member_details.length > 0 && (
                <div className="bg-card rounded-design-panel border border-border p-8 shadow-design">
                    <h2 className="text-xl font-black text-foreground uppercase tracking-tight mb-6 flex items-center gap-3">
                        <UsersIcon className="w-6 h-6 text-primary-text" />
                        {t('bandMembers')}
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {band.member_details.map((member) => (
                            <div key={member.id} className="flex items-center gap-4 p-4 bg-muted/50 rounded-design-group border border-border hover:bg-accent transition-colors">
                                <div className="w-12 h-12 bg-primary rounded-design-control flex items-center justify-center text-primary-foreground font-black text-sm">
                                    {member.full_name.split(' ').map(n => n[0]).join('')}
                                </div>
                                <div className="flex-1">
                                    <div className="text-sm font-black text-foreground uppercase tracking-tight">
                                        {member.full_name}
                                    </div>
                                    <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                                        {member.instrument || 'Unassigned'}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* 317booking Calendar */}
            <div className="bg-card rounded-design-panel border border-border p-8 shadow-design space-y-6">
                <div className="flex items-center justify-between">
                    <div>
                        <h2 className="text-xl font-black text-foreground uppercase tracking-tight flex items-center gap-3">
                            <CalendarDays className="w-6 h-6 text-primary-text" />
                            Confirmed Gigs
                            {externalEvents.length > 0 && (
                                <span className="bg-primary/10 text-primary-text text-xs font-black px-3 py-1 rounded-full uppercase tracking-widest">
                                    {externalEvents.length}
                                </span>
                            )}
                        </h2>
                        <p className="text-xs text-muted-foreground mt-1 font-medium">
                            Synced from 317booking
                            {band?.last_calendar_sync && (
                                <> · Last synced {new Date(band.last_calendar_sync).toLocaleString()}</>
                            )}
                        </p>
                    </div>
                    {band?.ical_feed_url && (
                        <Button
                            variant="ghost"
                            onClick={handleSync}
                            disabled={syncing}
                            className="gap-2 text-muted-foreground hover:text-primary-text text-xs font-bold uppercase tracking-widest"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                            {t('syncNow')}
                        </Button>
                    )}
                </div>

                {!band?.ical_feed_url ? (
                    <div className="text-center py-10 text-muted-foreground">
                        <CalendarDays className="w-10 h-10 mx-auto mb-3 opacity-20" />
                        <p className="text-sm font-bold uppercase tracking-widest">{t('notConnectedTo317booking')}</p>
                        <p className="text-xs mt-1">{t('createThisBandIn317bookingToStartSyncingConfirmedGigs')}</p>
                    </div>
                ) : externalEvents.length === 0 ? (
                    <div className="text-center py-10 text-muted-foreground">
                        <CalendarDays className="w-10 h-10 mx-auto mb-3 opacity-20" />
                        <p className="text-sm font-bold uppercase tracking-widest">{t('noConfirmedGigs')}</p>
                        <p className="text-xs mt-1">{t('confirmedGigsFrom317bookingWillAppearHere')}</p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {externalEvents.map(evt => {
                            const start = new Date(evt.start_time)
                            const end = new Date(evt.end_time)
                            const isPast = end < new Date()
                            return (
                                <div
                                    key={evt.id}
                                    className={`flex items-start gap-4 p-4 rounded-design-group border transition-colors ${
                                        isPast
                                            ? 'bg-muted border-border opacity-60'
                                            : 'bg-primary/[0.02] border-primary/10 hover:bg-primary/[0.04]'
                                    }`}
                                >
                                    {/* Date block */}
                                    <div className="shrink-0 w-12 text-center">
                                        <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">
                                            {start.toLocaleString('default', { month: 'short' })}
                                        </p>
                                        <p className="text-2xl font-black text-foreground leading-none">
                                            {start.getDate()}
                                        </p>
                                        <p className="text-design-10 font-bold text-muted-foreground">
                                            {start.getFullYear()}
                                        </p>
                                    </div>

                                    <div className="flex-1 min-w-0">
                                        <p className="font-black text-sm text-foreground uppercase tracking-tight">{evt.title}</p>
                                        {evt.description && (
                                            <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{evt.description}</p>
                                        )}
                                        <div className="flex items-center gap-3 mt-1.5 text-design-11 text-muted-foreground font-semibold">
                                            <span className="flex items-center gap-1">
                                                <Clock className="w-3 h-3" />
                                                {start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                {' – '}
                                                {end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                            </span>
                                        </div>
                                    </div>

                                    <span className={`shrink-0 text-design-10 font-black uppercase tracking-widest px-2.5 py-1 rounded-full ${
                                        isPast
                                            ? 'bg-muted text-muted-foreground'
                                            : 'bg-primary/10 text-primary-text'
                                    }`}>
                                        {isPast ? 'Past' : 'Upcoming'}
                                    </span>
                                </div>
                            )
                        })}
                    </div>
                )}
            </div>

            {/* Resources Section */}
            <div className="space-y-6">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
                    <div className="space-y-2">
                        <h2 className="text-2xl md:text-3xl font-black text-foreground tracking-tight flex items-center gap-3">
                            {t('bandResources')}
                            <div className="bg-primary/10 px-3 py-1 rounded-full text-xs font-black text-primary-text uppercase tracking-widest">
                                {resources.length} Assets
                            </div>
                        </h2>
                        <p className="text-muted-foreground font-medium">Dedicated resource repository for {band.name}</p>
                    </div>
                    <Button
                        onClick={() => setShowUploadModal(true)}
                        className="gap-2 hover:scale-105 shadow-design-raised shadow-primary/20 transition-all py-6 px-10 font-black uppercase tracking-widest text-design-10"
                    >
                        <Upload className="w-4 h-4" />
                        {t('addResource')}
                    </Button>
                </div>

                {/* Search and Filter */}
                <div className="flex flex-col md:flex-row gap-4 items-center justify-between bg-card p-4 rounded-design-panel border border-border shadow-design-raised">
                    <div className="relative flex-1 w-full max-w-xl">
                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <input
                            type="text"
                            placeholder={t('searchResources')}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-12 pr-4 py-3.5 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-sm text-secondary-foreground outline-none transition-all"
                        />
                    </div>
                    <div className="flex p-1 bg-muted rounded-design-group border border-border overflow-x-auto w-full md:w-auto no-scrollbar">
                        {resourceTypes.slice(0, 4).map(type => (
                            <button
                                key={type.value}
                                onClick={() => setFilterType(type.value)}
                                className={`px-6 py-2 rounded-design-control text-design-10 font-black uppercase tracking-widest transition-all whitespace-nowrap ${
                                    filterType === type.value
                                        ? 'bg-card text-primary-text shadow-design'
                                        : 'text-muted-foreground hover:text-secondary-foreground'
                                }`}
                            >
                                {type.label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Resources Grid */}
                {filteredResources.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                        {filteredResources.map((resource: Resource) => (
                            <div
                                key={resource.id}
                                className="bg-card rounded-design-panel border border-border p-8 shadow-design hover:shadow-design-raised hover:-translate-y-2 transition-all group relative overflow-hidden flex flex-col"
                            >
                                <div className="absolute top-0 right-0 w-24 h-24 bg-muted rounded-full translate-x-1/2 -translate-y-1/2 group-hover:bg-primary/5 transition-colors" />
                                
                                <div className="flex items-start justify-between mb-8 relative z-10">
                                    <div className="w-14 h-14 bg-muted rounded-design-group flex items-center justify-center border-2 border-white shadow-design group-hover:scale-110 transition-transform">
                                        {getIcon(resource.resource_type, 'w-6 h-6')}
                                    </div>
                                    <div className="text-design-10 font-black text-muted-foreground uppercase tracking-widest group-hover:text-primary-text transition-colors">
                                        {resource.resource_type}
                                    </div>
                                </div>

                                <div className="flex-1 space-y-2 relative z-10">
                                    <h3 className="text-base font-black text-foreground uppercase tracking-tighter leading-tight line-clamp-2">
                                        {resource.title}
                                    </h3>
                                    <p className="text-xs font-medium text-muted-foreground line-clamp-3 leading-relaxed">
                                        {resource.description || 'No description provided.'}
                                    </p>
                                </div>

                                <div className="mt-8 pt-6 border-t border-border flex items-center justify-between text-design-10 font-black text-muted-foreground uppercase tracking-widest">
                                    <span>{resource.uploaded_by_name?.split(' ')[0]}</span>
                                    <span>{new Date(resource.created_at).toLocaleDateString()}</span>
                                </div>

                                <div className="mt-6 flex gap-2 relative z-10">
                                    <Button
                                        onClick={() => handleDownload(resource)}
                                        className="flex-1 px-4 rounded-design-group text-design-10 font-black uppercase tracking-widest gap-2 py-6 shadow-design-raised shadow-primary/10"
                                    >
                                        {resource.resource_type === 'link' ? <ExternalLink className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                                        {resource.resource_type === 'link' ? 'Open' : 'Download'}
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => handleDelete(resource.id)}
                                        disabled={deleting === resource.id}
                                        className="p-4 rounded-design-group text-muted-foreground hover:text-error hover:bg-error-soft transition-all py-6 h-auto"
                                    >
                                        {deleting === resource.id ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : (
                                            <Trash className="w-4 h-4" />
                                        )}
                                    </Button>
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="bg-card rounded-design-panel border border-border shadow-design-raised p-24 text-center">
                        <div className="flex flex-col items-center gap-6">
                            <div className="w-24 h-24 bg-muted rounded-design-panel flex items-center justify-center border-2 border-dashed border-border">
                                <BookOpen className="w-12 h-12 text-muted-foreground" />
                            </div>
                            <div className="space-y-2">
                                <h3 className="text-2xl font-black text-foreground uppercase tracking-tighter">{t('noResourcesYet')}</h3>
                                <p className="text-sm font-medium text-muted-foreground max-w-sm mx-auto leading-relaxed">
                                    {t('thisBandDoesnTHaveAnyResourcesYetUploadFilesSheetMusicOrLinksToGetStarted')}
                                </p>
                            </div>
                            <Button
                                onClick={() => setShowUploadModal(true)}
                                className="px-10 py-6 rounded-design-group shadow-design-raised shadow-primary/10"
                            >
                                <Plus className="w-4 h-4 mr-1" />
                                {t('addFirstResource')}
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            {/* Upload Modal */}
            <Dialog
                open={showUploadModal}
                onOpenChange={setShowUploadModal}
                size="lg"
            >
                <DialogHeader title={t('addBandResource')} />
                <DialogContent>
                    <div className="space-y-8">
                        {/* Resource Type */}
                        <div className="space-y-4">
                            <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('resourceType')}</label>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                {(['pdf', 'audio', 'video', 'image', 'link', 'other'] as ResourceType[]).map(type => (
                                    <button
                                        key={type}
                                        onClick={() => setUploadForm(prev => ({ ...prev, resource_type: type }))}
                                        className={`p-5 rounded-design-group border-2 transition-all group flex flex-col items-center gap-3 ${
                                            uploadForm.resource_type === type
                                                ? 'border-primary bg-primary/[0.03] text-primary-text'
                                                : 'border-border bg-muted/30 hover:bg-accent hover:border-border'
                                        }`}
                                    >
                                        <div className="w-10 h-10 bg-card rounded-design-control shadow-design flex items-center justify-center group-hover:scale-110 transition-transform">
                                            {getIcon(type, 'w-5 h-5')}
                                        </div>
                                        <span className="text-design-10 font-black uppercase tracking-widest">{type}</span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* File/Link Upload */}
                        {uploadForm.resource_type === 'link' ? (
                            <div className="space-y-2">
                                <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('externalURL')}</label>
                                <div className="relative">
                                    <LinkIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                                    <input
                                        type="url"
                                        value={uploadForm.external_url}
                                        onChange={(e) => setUploadForm(prev => ({ ...prev, external_url: e.target.value }))}
                                        placeholder="https://example.com/resource"
                                        className="w-full pl-12 pr-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-foreground transition-all placeholder:text-muted-foreground"
                                    />
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-2">
                                <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('fileUpload')}</label>
                                <div
                                    onDragOver={handleDragOver}
                                    onDragLeave={handleDragLeave}
                                    onDrop={handleDrop}
                                    onClick={() => !uploadForm.file && fileInputRef.current?.click()}
                                    className={`border-2 border-dashed rounded-design-panel p-12 text-center transition-all cursor-pointer group ${
                                        isDragging ? 'border-primary bg-primary/[0.02]' : 'border-border bg-muted/30 hover:border-border hover:bg-accent'
                                    }`}
                                >
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        onChange={(e) => e.target.files?.[0] && handleFileSelect(e.target.files[0])}
                                        className="hidden"
                                    />
                                    {uploadForm.file ? (
                                        <div className="flex items-center justify-center gap-6 animate-in zoom-in-95">
                                            <div className="w-16 h-16 bg-card rounded-design-group shadow-design-raised flex items-center justify-center group-hover:rotate-6 transition-transform">
                                                {getIcon(uploadForm.resource_type, 'w-8 h-8')}
                                            </div>
                                            <div className="text-left space-y-1">
                                                <p className="text-sm font-black text-foreground uppercase tracking-tighter line-clamp-1">{uploadForm.file.name}</p>
                                                <p className="text-design-10 font-black text-primary-text uppercase tracking-widest">
                                                    {(uploadForm.file.size / 1024 / 1024).toFixed(2)} MB
                                                </p>
                                            </div>
                                            <Button
                                                variant="ghost"
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    setUploadForm(prev => ({ ...prev, file: null }))
                                                }}
                                                className="p-3 hover:bg-error-soft hover:text-error rounded-design-control"
                                            >
                                                <X className="w-5 h-5" />
                                            </Button>
                                        </div>
                                    ) : (
                                        <div className="space-y-4">
                                            <div className="w-16 h-16 bg-card rounded-design-group shadow-design flex items-center justify-center mx-auto group-hover:-translate-y-2 transition-transform">
                                                <Upload className="w-6 h-6 text-muted-foreground group-hover:text-primary-text transition-colors" />
                                            </div>
                                            <div className="space-y-1">
                                                <p className="text-xs font-black text-foreground uppercase tracking-widest">{t('dropFileHere')}</p>
                                                <p className="text-design-10 font-bold text-muted-foreground uppercase tracking-widest">{t('orClickToBrowse')}</p>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Metadata */}
                        <div className="grid grid-cols-1 gap-6">
                            <div className="space-y-2">
                                <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('title')}</label>
                                <input
                                    type="text"
                                    required
                                    value={uploadForm.title}
                                    onChange={(e) => setUploadForm(prev => ({ ...prev, title: e.target.value }))}
                                    placeholder={t('enterResourceTitle')}
                                    className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-foreground transition-all"
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('description')}</label>
                                <textarea
                                    value={uploadForm.description}
                                    onChange={(e) => setUploadForm(prev => ({ ...prev, description: e.target.value }))}
                                    placeholder={t('addDescription')}
                                    rows={3}
                                    className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-foreground transition-all resize-none"
                                />
                            </div>
                        </div>
                    </div>
                </DialogContent>
                <DialogFooter>
                    <Button
                        variant="ghost"
                        onClick={() => setShowUploadModal(false)}
                        className="flex-1"
                    >
                        {t('cancel')}
                    </Button>
                    <Button
                        onClick={handleUpload}
                        disabled={uploading}
                        className="flex-[2] gap-2 active:scale-95 transition-transform"
                    >
                        {uploading ? (
                            <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                {t('uploading')}
                            </>
                        ) : (
                            <>
                                <Sparkles className="w-4 h-4" />
                                {t('addResource')}
                            </>
                        )}
                    </Button>
                </DialogFooter>
            </Dialog>
        </div>
    )
}
