'use client'

import { useTranslations } from 'next-intl'
import { useState, useRef } from 'react'
import { useStudios } from '@/hooks/useDashboardData'
import {
    Loader2, Plus, Building2, MapPin, Globe, Phone, Mail, Settings,
    Sparkles, Clock, DollarSign, Calendar, Palette, Camera
} from 'lucide-react'
import api from '@/services/api'
import { toast } from 'react-hot-toast'
import { Button } from '@/components/ui/button'
import { Dialog, DialogHeader, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { useRouter } from 'next/navigation'
import { formatPhoneNumber } from '@/lib/utils'

export default function StudiosPage() {
  const t = useTranslations('Studios')
    const { studios, loading: studiosLoading, refetch } = useStudios()
    const router = useRouter()
    const fileInputRef = useRef<HTMLInputElement>(null)
    const logoInputRef = useRef<HTMLInputElement>(null)

    const [lastUpdated, setLastUpdated] = useState(Date.now())
    const activeStudio = studios && studios.length > 0 ? studios[0] : null

    // --- Creation Modal State ---
    const [isDialogOpen, setIsDialogOpen] = useState(false)
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [formData, setFormData] = useState({
        name: '',
        email: '',
        phone: '',
        website: '',
        address_line1: '',
        address_line2: '',
        city: '',
        state: '',
        postal_code: '',
        country: 'US',
        currency: 'USD',
        timezone: 'UTC',
        is_active: true
    })

    const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (!file || !activeStudio) return

        const uploadData = new FormData()
        uploadData.append('cover_image', file)

        const toastId = toast.loading(t('msgUploadingCoverImage'))

        try {
            await api.patch('/core/studios/current/', uploadData)
            toast.success(t('msgCoverImageUpdated'), { id: toastId })
            setLastUpdated(Date.now())
            refetch()
        } catch (error: any) {
            console.error('Upload failed:', error)
            toast.error(t('msgFailedToUploadCoverImage'), { id: toastId })
        }
    }

    const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (!file || !activeStudio) return

        const uploadData = new FormData()
        uploadData.append('logo', file)

        const toastId = toast.loading(t('msgUploadingLogo'))

        try {
            await api.patch('/core/studios/current/', uploadData)
            toast.success(t('msgStudioLogoUpdated'), { id: toastId })
            setLastUpdated(Date.now())
            refetch()
        } catch (error: any) {
            console.error('Logo upload failed:', error)
            toast.error(t('msgFailedToUploadLogo'), { id: toastId })
        }
    }

    // --- Modal Actions (Creation) ---

    const handleOpenCreate = () => {
        const userTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        setFormData({
            name: '',
            email: '',
            phone: '',
            website: '',
            address_line1: '',
            address_line2: '',
            city: '',
            state: '',
            postal_code: '',
            country: 'US',
            currency: 'USD',
            timezone: userTimezone,
            is_active: true
        })
        setIsDialogOpen(true)
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setIsSubmitting(true)
        try {
            await api.post('/core/studios/', formData)
            toast.success(t('msgStudioInitializedSuccessfully'))
            setIsDialogOpen(false)
            refetch()
        } catch (error: any) {
            console.error('Failed to create studio:', error)
            toast.error(error.response?.data?.detail || 'Initialization failed')
        } finally {
            setIsSubmitting(false)
        }
    }


    // --- Render Logic ---

    if (studiosLoading) {
        return (
            <div className="flex flex-col items-center justify-center py-20 animate-in fade-in duration-700">
                <Loader2 className="w-12 h-12 text-primary-text animate-spin mb-4" />
                <p className="text-[10px] font-black text-muted-foreground tracking-[0.3em] uppercase">{t('accessingInfrastructure')}</p>
            </div>
        )
    }

    // Case 1: No Studio Exists 
    if (!activeStudio) {
        return (
            <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-12 animate-in fade-in slide-in-from-bottom-6 duration-1000">
                <div className="bg-card rounded-[3rem] border border-border shadow-design-raised p-24 text-center relative overflow-hidden group">
                    <div className="absolute top-0 right-0 w-96 h-96 bg-primary/5 rounded-full -translate-y-1/2 translate-x-1/2 blur-3xl group-hover:scale-110 transition-transform duration-1000" />
                    <div className="absolute bottom-0 left-0 w-96 h-96 bg-purple-50 rounded-full translate-y-1/2 -translate-x-1/2 blur-3xl group-hover:scale-110 transition-transform duration-1000" />

                    <div className="flex flex-col items-center gap-8 relative z-10">
                        <div className="w-28 h-28 bg-card rounded-[2.5rem] flex items-center justify-center border-2 border-dashed border-border shadow-design">
                            <Building2 className="w-12 h-12 text-gray-300" />
                        </div>
                        <div className="space-y-3">
                            <h2 className="text-4xl font-black text-foreground tracking-tight">{t('setupYourMainHeadquarters')}</h2>
                            <p className="text-muted-foreground font-medium max-w-lg mx-auto leading-relaxed">
                                Initialize your primary studio environment to start orchestrating lesson plans, designing layouts, and managing your faculty roster.
                            </p>
                        </div>
                        <Button
                            onClick={handleOpenCreate}
                            className="px-10 py-8 text-sm font-black uppercase tracking-[0.1em] hover:scale-105 active:scale-95 transition-all shadow-design-raised shadow-primary/20"
                        >
                            <Plus className="w-5 h-5 mr-1" />
                            {t('initializeHeadquarters')}
                        </Button>
                    </div>
                </div>

                {/* Create Studio Dialog */}
                <Dialog
                    open={isDialogOpen}
                    onOpenChange={setIsDialogOpen}
                    size="xl"
                >
                    <DialogHeader title={t('studioInitialization')} />
                    <DialogContent>
                        <form id="studio-creation-form" onSubmit={handleSubmit} className="space-y-10">
                            {/* Basics */}
                            <div className="space-y-6">
                                <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-design-control bg-primary/10 flex items-center justify-center text-primary-text">
                                        <Sparkles className="w-4 h-4" />
                                    </div>
                                    <h3 className="text-xs font-black uppercase tracking-widest text-muted-foreground">{t('coreIdentity')}</h3>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('officialStudioName')}</label>
                                    <input
                                        type="text"
                                        required
                                        value={formData.name}
                                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                        className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-foreground transition-all placeholder:text-muted-foreground"
                                        placeholder={t('eGApexMusicConservatoire')}
                                    />
                                </div>
                            </div>

                            {/* Contact */}
                            <div className="space-y-6 pt-6 border-t border-border">
                                <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-design-control bg-information-soft flex items-center justify-center text-information">
                                        <Globe className="w-4 h-4" />
                                    </div>
                                    <h3 className="text-xs font-black uppercase tracking-widest text-muted-foreground">{t('globalCommunication')}</h3>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="space-y-2">
                                        <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('administrativeEmail')}</label>
                                        <input
                                            type="email"
                                            value={formData.email}
                                            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                            className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-foreground transition-all placeholder:text-muted-foreground"
                                            placeholder="hq@studio.com"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('primaryPhone')}</label>
                                        <input
                                            type="tel"
                                            value={formData.phone}
                                            onChange={(e) => setFormData({ ...formData, phone: formatPhoneNumber(e.target.value) })}
                                            className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-foreground transition-all placeholder:text-muted-foreground"
                                            placeholder="+1 (555) 000-0000"
                                        />
                                    </div>
                                    <div className="col-span-full space-y-2">
                                        <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('publicDomainWebsite')}</label>
                                        <input
                                            type="url"
                                            value={formData.website}
                                            onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                                            className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-foreground transition-all placeholder:text-muted-foreground"
                                            placeholder="https://apexmusic.com"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Location */}
                            <div className="space-y-6 pt-6 border-t border-border">
                                <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-design-control bg-success-soft flex items-center justify-center text-success">
                                        <MapPin className="w-4 h-4" />
                                    </div>
                                    <h3 className="text-xs font-black uppercase tracking-widest text-muted-foreground">{t('physicalLocation')}</h3>
                                </div>
                                <div className="space-y-4">
                                    <input
                                        type="text"
                                        value={formData.address_line1}
                                        onChange={(e) => setFormData({ ...formData, address_line1: e.target.value })}
                                        className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-foreground transition-all placeholder:text-muted-foreground"
                                        placeholder={t('streetAddress')}
                                    />
                                    <input
                                        type="text"
                                        value={formData.address_line2}
                                        onChange={(e) => setFormData({ ...formData, address_line2: e.target.value })}
                                        className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-foreground transition-all placeholder:text-muted-foreground"
                                        placeholder={t('suiteFloorUnitOptional')}
                                    />
                                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                        <input
                                            type="text"
                                            value={formData.city}
                                            onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                                            className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-sm text-foreground transition-all placeholder:text-muted-foreground"
                                            placeholder={t('city')}
                                        />
                                        <input
                                            type="text"
                                            value={formData.state}
                                            onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                                            className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-sm text-foreground transition-all placeholder:text-muted-foreground"
                                            placeholder={t('state')}
                                        />
                                        <input
                                            type="text"
                                            value={formData.postal_code}
                                            onChange={(e) => setFormData({ ...formData, postal_code: e.target.value })}
                                            className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-sm text-foreground transition-all placeholder:text-muted-foreground"
                                            placeholder={t('postalCode')}
                                        />
                                        <input
                                            type="text"
                                            value={formData.country}
                                            onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                                            className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-sm text-foreground transition-all placeholder:text-muted-foreground"
                                            placeholder={t('isoUS')}
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* System Settings */}
                            <div className="space-y-6 pt-6 border-t border-border">
                                <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-design-control bg-orange-50 flex items-center justify-center text-orange-500">
                                        <Clock className="w-4 h-4" />
                                    </div>
                                    <h3 className="text-xs font-black uppercase tracking-widest text-muted-foreground">{t('systemParameters')}</h3>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="space-y-2">
                                        <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                                            <DollarSign className="w-3 h-3 text-success" />
                                            {t('activeCurrency')}
                                        </label>
                                        <input
                                            type="text"
                                            value={formData.currency}
                                            onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                                            className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-foreground transition-all placeholder:text-muted-foreground"
                                            placeholder="USD"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('regionalTimezone')}</label>
                                        <input
                                            type="text"
                                            value={formData.timezone}
                                            onChange={(e) => setFormData({ ...formData, timezone: e.target.value })}
                                            className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-foreground transition-all placeholder:text-muted-foreground"
                                            placeholder="America/New_York"
                                        />
                                    </div>
                                </div>
                            </div>
                        </form>
                    </DialogContent>
                    <DialogFooter>
                        <Button
                            variant="ghost"
                            onClick={() => setIsDialogOpen(false)}
                            className="flex-1"
                        >
                            {t('abort')}
                        </Button>
                        <Button
                            type="submit"
                            form="studio-creation-form"
                            disabled={isSubmitting}
                        >
                            {isSubmitting ? (
                                <>
                                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                    {t('initializing')}
                                </>
                            ) : (
                                <>
                                    <Sparkles className="w-4 h-4 mr-2" />
                                    {t('initializeHeadquarters')}
                                </>
                            )}
                        </Button>
                    </DialogFooter>
                </Dialog>
            </div>
        )
    }

    // Case 2: Studio Exists -> Simple Details View
    return (
        <div className="max-w-[1600px] mx-auto px-6 py-8 animate-in fade-in slide-in-from-bottom-4 duration-700 space-y-8">
            {/* Hero Section */}
            <div className="relative w-full h-64 md:h-80 rounded-[2.5rem] overflow-hidden group shadow-design-raised">
                {/* File Inputs */}
                <input
                    type="file"
                    ref={fileInputRef}
                    className="hidden"
                    accept="image/*"
                    onChange={handleCoverUpload}
                />
                <input
                    type="file"
                    ref={logoInputRef}
                    className="hidden"
                    accept="image/*"
                    onChange={handleLogoUpload}
                />

                {/* Upload Button */}
                <button
                    onClick={() => fileInputRef.current?.click()}
                    className="absolute top-6 right-6 z-20 bg-black/30 hover:bg-black/50 text-white p-3 rounded-full backdrop-blur-md transition-all"
                    title={t('changeCoverImage')}
                >
                    <Camera className="w-5 h-5" />
                </button>

                {/* Background Image / Gradient */}
                <div
                    className="absolute inset-0 bg-cover bg-center transition-transform duration-1000 group-hover:scale-105"
                    style={{
                        backgroundImage: (activeStudio.cover_image || activeStudio.settings?.cover_image)
                            ? `url(${activeStudio.cover_image || activeStudio.settings.cover_image}${(activeStudio.cover_image || activeStudio.settings.cover_image).includes('?') ? '&' : '?'}t=${lastUpdated})`
                            : 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)',
                        backgroundColor: (activeStudio.cover_image || activeStudio.settings?.cover_image)
                            ? undefined
                            : '#6366f1'
                    }}
                />
                <div className="absolute inset-0 bg-black/30 group-hover:bg-black/20 transition-colors duration-500" />

                <div className="absolute bottom-0 left-0 p-8 md:p-12 w-full flex flex-col md:flex-row items-end justify-between gap-6">
                    <div className="flex items-end gap-6 flex-1">
                        {/* Logo — click to upload */}
                        <div
                            className="relative w-24 h-24 md:w-32 md:h-32 bg-card rounded-design-panel shadow-design-raised flex items-center justify-center overflow-hidden border-4 border-white transform translate-y-4 md:translate-y-0 group-hover:-translate-y-2 transition-transform duration-500 cursor-pointer"
                            onClick={() => logoInputRef.current?.click()}
                            title={t('clickToUploadStudioLogo')}
                        >
                            {(activeStudio.logo || activeStudio.settings?.logo_url) ? (
                                <img
                                    src={`${activeStudio.logo || activeStudio.settings.logo_url}${(activeStudio.logo || activeStudio.settings.logo_url).includes('?') ? '&' : '?'}t=${lastUpdated}`}
                                    alt="Logo"
                                    className="w-full h-full object-cover"
                                />
                            ) : (
                                <Building2 className="w-10 h-10 md:w-12 md:h-12 text-gray-300" />
                            )}
                            {/* Hover overlay */}
                            <div className="absolute inset-0 bg-black/0 hover:bg-black/40 transition-colors flex items-center justify-center">
                                <Camera className="w-6 h-6 text-white touch-visible opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity" />
                            </div>
                        </div>

                        <div className="mb-2 text-white shadow-design flex-1">
                            <h1 className="workspace-title">{activeStudio.name}</h1>
                            <div className="flex flex-col gap-1">
                                <p className="font-medium text-white/90 flex items-center gap-2 text-sm md:text-base drop-shadow">
                                    <MapPin className="w-4 h-4" />
                                    {[activeStudio.city, activeStudio.state, activeStudio.country].filter(Boolean).join(', ')}
                                </p>
                                {activeStudio.settings?.studio_description && (
                                    <p className="text-white/80 text-xs md:text-sm line-clamp-2 max-w-2xl drop-shadow">
                                        {activeStudio.settings.studio_description}
                                    </p>
                                )}
                            </div>
                        </div>
                    </div>

                    <Button
                        onClick={() => router.push('/dashboard/settings')}
                        className="bg-card/20 hover:bg-accent/30 text-white border border-white/40 backdrop-blur-md gap-2 px-6 py-6 rounded-design-group transition-all font-bold mb-2 shadow-design-raised whitespace-nowrap"
                    >
                        <Settings className="w-5 h-5" />
                        {t('configureStudio')}
                    </Button>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Info Card */}
                <div className="lg:col-span-2 space-y-8">
                    {/* Operational Details */}
                    <div className="bg-card rounded-design-panel border border-border p-8 shadow-design hover:shadow-design transition-shadow duration-300">
                        <div className="flex items-center gap-4 border-b border-border pb-6 mb-8">
                            <div className="w-12 h-12 bg-information-soft rounded-design-group flex items-center justify-center text-information">
                                <Globe className="w-6 h-6" />
                            </div>
                            <div>
                                <h3 className="text-xl font-black text-foreground">{t('operationalDetails')}</h3>
                                <p className="text-xs text-muted-foreground font-bold uppercase tracking-wider">{t('contactLocation')}</p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-y-10 gap-x-12">
                            <div className="space-y-4">
                                <div className="space-y-2">
                                    <span className="flex items-center gap-2 text-[10px] font-black text-muted-foreground uppercase tracking-widest">
                                        <MapPin className="w-3 h-3" /> {t('physicalAddress')}
                                    </span>
                                    <div className="group/address relative">
                                        <p className="font-medium text-foreground leading-relaxed text-lg">
                                            {activeStudio.address_line1 || <span className="text-gray-300 italic">{t('noAddressSet')}</span>}<br />
                                            {activeStudio.address_line2 && <>{activeStudio.address_line2}<br /></>}
                                            <span className="text-muted-foreground">
                                                {[activeStudio.city, activeStudio.state, activeStudio.postal_code].filter(Boolean).join(', ')}
                                            </span>
                                        </p>
                                        {(activeStudio.address_line1 || activeStudio.city) && (
                                            <button
                                                onClick={() => {
                                                    const addr = `${activeStudio.address_line1} ${activeStudio.city} ${activeStudio.state} ${activeStudio.postal_code}`
                                                    window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}`, '_blank')
                                                }}
                                                className="mt-3 flex items-center gap-2 text-xs font-bold text-primary-text hover:text-primary-hover transition-colors"
                                            >
                                                <Globe className="w-3 h-3" />
                                                {t('viewOnGoogleMaps')}
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="pt-4 border-t border-border grid grid-cols-2 gap-4">
                                    <div className="space-y-1">
                                        <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('timezone')}</span>
                                        <p className="text-sm font-bold text-secondary-foreground">{activeStudio.timezone}</p>
                                    </div>
                                    <div className="space-y-1">
                                        <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('currency')}</span>
                                        <p className="text-sm font-bold text-secondary-foreground">{activeStudio.currency}</p>
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-4">
                                <div className="space-y-2">
                                    <span className="flex items-center gap-2 text-[10px] font-black text-muted-foreground uppercase tracking-widest">
                                        <Phone className="w-3 h-3" /> {t('contactMethods')}
                                    </span>
                                    <div className="space-y-3 mt-1">
                                        <div className="flex items-center gap-3 text-secondary-foreground bg-muted/50 p-3 rounded-design-control border border-border">
                                            <Mail className="w-4 h-4 text-muted-foreground" />
                                            <span className="font-medium">{activeStudio.email || <span className="text-gray-300 italic">{t('noEmailSet')}</span>}</span>
                                        </div>
                                        {activeStudio.phone && (
                                            <div className="flex items-center gap-3 text-secondary-foreground bg-muted/50 p-3 rounded-design-control border border-border">
                                                <Phone className="w-4 h-4 text-muted-foreground" />
                                                <span className="font-medium">{activeStudio.phone}</span>
                                            </div>
                                        )}
                                        {activeStudio.website && (
                                            <div className="flex items-center gap-3 text-information bg-information-soft/50 p-3 rounded-design-control border border-information/30 hover:bg-information-soft transition-colors cursor-pointer" onClick={() => window.open(activeStudio.website, '_blank')}>
                                                <Globe className="w-4 h-4" />
                                                <span className="font-bold">{activeStudio.website.replace(/^https?:\/\//, '')}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="pt-4 border-t border-border grid grid-cols-2 gap-4">
                                    <div className="space-y-1">
                                        <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('lessonDefault')}</span>
                                        <p className="text-sm font-bold text-secondary-foreground">{activeStudio.settings?.default_lesson_duration || 60} min</p>
                                    </div>
                                    <div className="space-y-1">
                                        <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('noticePeriod')}</span>
                                        <p className="text-sm font-bold text-secondary-foreground">{activeStudio.settings?.cancellation_notice_period || 24} hrs</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Sidebar: Quick Actions & Branding */}
                <div className="space-y-6">
                    {/* Quick Actions */}
                    <div className="bg-gray-900 text-white rounded-design-panel p-8 shadow-design-raised relative overflow-hidden group">
                        <div className="absolute top-0 right-0 w-48 h-48 bg-indigo-500 rounded-full -translate-y-1/2 translate-x-1/2 blur-3xl opacity-30 group-hover:opacity-50 transition-opacity duration-700" />
                        <div className="absolute bottom-0 left-0 w-32 h-32 bg-purple-500 rounded-full translate-y-1/2 -translate-x-1/2 blur-3xl opacity-20 group-hover:opacity-40 transition-opacity duration-700" />

                        <h3 className="text-xl font-black mb-2 relative z-10">{t('studioCommand')}</h3>
                        <p className="text-muted-foreground text-sm mb-8 relative z-10">{t('manageYourDailyOperations')}</p>

                        <div className="space-y-3 relative z-10">
                            <Button
                                className="w-full justify-start text-foreground bg-card hover:bg-accent font-bold h-auto py-4 px-6 rounded-design-control"
                                onClick={() => router.push('/dashboard/schedule')}
                            >
                                <Calendar className="w-5 h-5 mr-3 text-information" />
                                {t('masterSchedule')}
                            </Button>
                            <Button
                                variant="ghost"
                                className="w-full justify-start text-white bg-card/5 hover:bg-accent/10 font-bold h-auto py-4 px-6 rounded-design-control border border-white/20"
                                onClick={() => router.push('/dashboard/students')}
                            >
                                <Sparkles className="w-5 h-5 mr-3 text-warning" />
                                {t('studentRoster')}
                            </Button>
                        </div>
                    </div>

                    {/* Branding Preview Mini-Card */}
                    <div className="bg-primary rounded-design-panel p-8 text-primary-foreground relative overflow-hidden">
                        <div className="relative z-10">
                            <div className="flex items-center gap-3 mb-4">
                                <Palette className="w-5 h-5 text-white/80" />
                                <h4 className="font-bold text-lg">{t('identityTheme')}</h4>
                            </div>
                            <p className="text-white/80 text-sm mb-6 leading-relaxed">
                                {t('customizeYourStudioSDigitalPresenceYourBrandColorCommunicatesYourVibe')}
                            </p>
                            <Button
                                onClick={() => router.push('/dashboard/settings?tab=appearance')}
                                className="w-full bg-card text-information hover:bg-accent font-bold border-none shadow-design-raised py-6 rounded-design-control"
                            >
                                {t('openVisualEditor')}
                            </Button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}
