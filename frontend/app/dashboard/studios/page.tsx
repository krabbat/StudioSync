'use client'

import { useTranslations } from 'next-intl'
import { useState, useRef, useCallback, useEffect } from 'react'
import { useStudios } from '@/hooks/useDashboardData'
import { useUser } from '@/contexts/UserContext'
import {
    Loader2, Plus, Building2, MapPin, Globe, Phone, Mail, Settings,
    Sparkles, Clock, DollarSign, Camera
} from 'lucide-react'
import api from '@/services/api'
import { toast } from 'react-hot-toast'
import { Button } from '@/components/ui/button'
import { Dialog, DialogHeader, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { useRouter } from 'next/navigation'
import { formatPhoneNumber, proxyFileUrl } from '@/lib/utils'
import PrivateImage from '@/components/PrivateImage'
import { chooseLogoVariant, logoSourceRect, recolorNeutralInk, CUSTOM_DARK_INK, CUSTOM_LIGHT_INK } from '@/lib/studioLogoContrast.mjs'

export default function StudiosPage() {
  const t = useTranslations('Studios')
    const { studios, loading: studiosLoading, refetch } = useStudios()
    const router = useRouter()
    const { currentUser, setCurrentUser } = useUser()
    const personalCoverAccount = currentUser?.role === 'student' || currentUser?.role === 'parent'
    const personalCover = personalCoverAccount ? currentUser?.personal_studio_cover : null
    const canChangeCover = personalCoverAccount || currentUser?.role === 'admin'
    const [coverUploading, setCoverUploading] = useState(false)
    const canChangeLogo = currentUser?.role === 'admin'
    const [logoUploading, setLogoUploading] = useState(false)
    const fileInputRef = useRef<HTMLInputElement>(null)
    const logoInputRef = useRef<HTMLInputElement>(null)

    const [lastUpdated, setLastUpdated] = useState(Date.now())
    const activeStudio = studios && studios.length > 0 ? studios[0] : null
    const isMusart = /^musart\b/i.test(activeStudio?.name || '')
    const autoLogo = isMusart
    const customLogo = proxyFileUrl(activeStudio?.settings?.hero_logo_url || null)
    const [customVariants, setCustomVariants] = useState<{ source: string; normal: string; inverted: string } | null>(null)
    const variants = customVariants?.source === customLogo ? customVariants : null
    const [logoVariant, setLogoVariant] = useState<'normal' | 'inverted'>('inverted')
    const heroRef = useRef<HTMLDivElement>(null)
    const heroLogoRef = useRef<HTMLImageElement>(null)
    const sharedCover = activeStudio?.cover_image || activeStudio?.settings?.cover_image
    const sharedCoverUrl = sharedCover ? `${sharedCover}${sharedCover.includes('?') ? '&' : '?'}t=${lastUpdated}` : null
    const heroLogo = customLogo
        ? (autoLogo && variants ? variants[logoVariant] : customLogo)
        : (isMusart
            ? (logoVariant === 'normal' ? '/branding/musart-logo.svg' : '/branding/musart-logo-dark.svg')
            : activeStudio?.logo || activeStudio?.settings?.logo_url)

    useEffect(() => {
        if (!autoLogo || !customLogo) return
        // The original upload remains untouched. Derive two native-resolution
        // PNG variants only from our own public studio logo, not arbitrary URLs.
        if (!customLogo.startsWith('/media/studio_logos/')) return
        let active = true
        const urls: string[] = []
        const image = new Image()
        const build = async () => {
            try {
                if (!active || !image.naturalWidth || !image.naturalHeight) return
                // Avoid excessive canvas allocation; the existing artwork stays
                // visible when a browser cannot process it at native resolution.
                if (image.naturalWidth * image.naturalHeight > 12_000_000) return
                const canvas = document.createElement('canvas')
                canvas.width = image.naturalWidth
                canvas.height = image.naturalHeight
                const context = canvas.getContext('2d', { willReadFrequently: true })
                if (!context) return
                context.drawImage(image, 0, 0)
                const original = context.getImageData(0, 0, canvas.width, canvas.height)
                const make = async (target: number) => {
                    const pixels = recolorNeutralInk(original.data, target)
                    if (!pixels || !active) return null
                    const data = context.createImageData(canvas.width, canvas.height)
                    data.data.set(pixels)
                    context.putImageData(data, 0, 0)
                    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
                    if (!blob || !active) return null
                    const url = URL.createObjectURL(blob)
                    urls.push(url)
                    return url
                }
                const normal = await make(CUSTOM_DARK_INK)
                const inverted = await make(CUSTOM_LIGHT_INK)
                if (active && normal && inverted) setCustomVariants({ source: customLogo, normal, inverted })
            } catch {
                // Preserve the uploaded artwork on decode or canvas failure.
            }
        }
        image.onload = () => { void build() }
        image.src = customLogo
        return () => {
            active = false
            image.onload = null
            urls.forEach(url => URL.revokeObjectURL(url))
            setCustomVariants(previous => previous?.source === customLogo ? null : previous)
        }
    }, [autoLogo, customLogo])

    const updateLogoContrast = useCallback(() => {
        if (!autoLogo) return
        const hero = heroRef.current
        const logo = heroLogoRef.current
        if (!hero || !logo) return
        const images = Array.from(hero.querySelectorAll<HTMLImageElement>('img[data-hero-cover]'))
        // A decoded private cover takes precedence over the shared fallback.
        const image = images.reverse().find(img => img.complete && img.naturalWidth > 0)
        if (!image) {
            // The no-photo background is also resolved from the active template.
            const fallback = hero.querySelector<HTMLElement>('[data-hero-fallback]')
            if (!fallback) return
            try {
                const sample = document.createElement('canvas')
                sample.width = sample.height = 1
                const ctx = sample.getContext('2d')
                if (!ctx) return
                ctx.fillStyle = getComputedStyle(fallback).backgroundColor
                ctx.fillRect(0, 0, 1, 1)
                const pixels = ctx.getImageData(0, 0, 1, 1).data
                setLogoVariant(variants
                    ? chooseLogoVariant(pixels, 0, CUSTOM_DARK_INK, CUSTOM_LIGHT_INK)
                    : chooseLogoVariant(pixels, 0))
            } catch {
                setLogoVariant('inverted')
            }
            return
        }
        const heroBox = hero.getBoundingClientRect()
        const logoBox = logo.getBoundingClientRect()
        const source = logoSourceRect(image.naturalWidth, image.naturalHeight, heroBox, {
            x: logoBox.left - heroBox.left, y: logoBox.top - heroBox.top,
            width: logoBox.width, height: logoBox.height,
        })
        if (!source) return
        try {
            // Only already displayed pixels; no additional fetch, upload or token URL.
            const canvas = document.createElement('canvas')
            canvas.width = 48
            canvas.height = 20
            const context = canvas.getContext('2d', { willReadFrequently: true })
            if (!context) return
            context.fillStyle = getComputedStyle(hero.querySelector<HTMLElement>('[data-hero-fallback]') || hero).backgroundColor
            context.fillRect(0, 0, canvas.width, canvas.height)
            context.drawImage(image, source.x, source.y, source.width, source.height, 0, 0, canvas.width, canvas.height)
            const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
            setLogoVariant(variants
                ? chooseLogoVariant(pixels, 0.3, CUSTOM_DARK_INK, CUSTOM_LIGHT_INK)
                : chooseLogoVariant(pixels))
        } catch {
            // External images without CORS or canvas restrictions: retain safe default.
            setLogoVariant('inverted')
        }
    }, [autoLogo, variants])

    useEffect(() => {
        if (!autoLogo || studiosLoading || !heroRef.current) return
        updateLogoContrast()
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateLogoContrast)
        observer?.observe(heroRef.current)
        if (heroLogoRef.current) observer?.observe(heroLogoRef.current)
        if (!observer) window.addEventListener('resize', updateLogoContrast)
        // The cover fallback is a template surface, not a stored photograph.
        const themeObserver = new MutationObserver(updateLogoContrast)
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
        return () => {
            observer?.disconnect()
            themeObserver.disconnect()
            if (!observer) window.removeEventListener('resize', updateLogoContrast)
        }
    }, [autoLogo, studiosLoading, personalCover, sharedCoverUrl, updateLogoContrast])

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
        e.target.value = ''
        if (!file || !activeStudio || !canChangeCover || coverUploading) return
        setCoverUploading(true)
        const uploadData = new FormData()
        uploadData.append('cover_image', file)
        const toastId = toast.loading(t('msgUploadingCoverImage'))

        try {
            if (personalCoverAccount) {
                const { data } = await api.patch('/core/users/personal-studio-cover/', uploadData)
                setCurrentUser(data)
            } else {
                await api.patch('/core/studios/current/', uploadData)
                await refetch()
            }
            setLastUpdated(Date.now())
            toast.success(t('msgCoverImageUpdated'), { id: toastId })
        } catch (error: any) {
            console.error('Upload failed:', error)
            toast.error(personalCoverAccount && error.response?.status === 400
                ? t('msgInvalidPersonalCover') : t('msgFailedToUploadCoverImage'), { id: toastId })
        } finally {
            setCoverUploading(false)
        }
    }

    // SVG is decoded as an image, never inserted into the page DOM or served as active XML.
    const prepareHeroLogo = async (file: File): Promise<File> => {
        if (file.size > 5 * 1024 * 1024) throw new Error('Logo too large')
        if (file.type !== 'image/svg+xml' && !/\.svg$/i.test(file.name)) return file
        const url = URL.createObjectURL(file)
        try {
            const image = new Image()
            await new Promise<void>((resolve, reject) => {
                image.onload = () => resolve()
                image.onerror = () => reject(new Error('Invalid SVG'))
                image.src = url
            })
            if (!image.naturalWidth || !image.naturalHeight) throw new Error('Invalid logo dimensions')
            const scale = 2000 / Math.max(image.naturalWidth, image.naturalHeight)
            const canvas = document.createElement('canvas')
            canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
            canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
            const context = canvas.getContext('2d')
            if (!context) throw new Error('Canvas unavailable')
            context.drawImage(image, 0, 0, canvas.width, canvas.height)
            const blob = await new Promise<Blob>((resolve, reject) =>
                canvas.toBlob(value => value ? resolve(value) : reject(new Error('Invalid logo')), 'image/png'))
            return new File([blob], 'header-logo.png', { type: 'image/png' })
        } finally {
            URL.revokeObjectURL(url)
        }
    }

    const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file || !activeStudio || !canChangeLogo || logoUploading) return
        setLogoUploading(true)
        const toastId = toast.loading(t('msgUploadingLogo'))
        try {
            const uploadData = new FormData()
            uploadData.append('hero_logo', await prepareHeroLogo(file))
            await api.patch('/core/studios/current/', uploadData)
            setLastUpdated(Date.now())
            await refetch()
            toast.success(t('msgStudioLogoUpdated'), { id: toastId })
        } catch (error) {
            console.error('Header logo upload failed:', error)
            toast.error(t('msgFailedToUploadLogo'), { id: toastId })
        } finally {
            setLogoUploading(false)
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
                <p className="text-design-10 font-black text-muted-foreground tracking-[0.3em] uppercase">{t('accessingInfrastructure')}</p>
            </div>
        )
    }

    // Case 1: No Studio Exists 
    if (!activeStudio) {
        return (
            <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-12 animate-in fade-in slide-in-from-bottom-6 duration-1000">
                <div className="bg-card rounded-design-panel border border-border shadow-design-raised p-24 text-center relative overflow-hidden group">
                    <div className="absolute top-0 right-0 w-96 h-96 bg-primary/5 rounded-full -translate-y-1/2 translate-x-1/2 blur-3xl group-hover:scale-110 transition-transform duration-1000" />
                    <div className="absolute bottom-0 left-0 w-96 h-96 bg-primary/10 rounded-full translate-y-1/2 -translate-x-1/2 blur-3xl group-hover:scale-110 transition-transform duration-1000" />

                    <div className="flex flex-col items-center gap-8 relative z-10">
                        <div className="w-28 h-28 bg-card rounded-design-panel flex items-center justify-center border-2 border-dashed border-border shadow-design">
                            <Building2 className="w-12 h-12 text-muted-foreground" />
                        </div>
                        <div className="space-y-3">
                            <h2 className="text-4xl font-black text-foreground tracking-tight">{t('setupYourMainHeadquarters')}</h2>
                            <p className="text-muted-foreground font-medium max-w-lg mx-auto leading-relaxed">
                                {t('setupDescription')}
                            </p>
                        </div>
                        <Button
                            onClick={handleOpenCreate}
                            className="px-10 py-8 text-sm font-black uppercase tracking-[0.1em] hover:scale-105 active:scale-95 transition-all shadow-design-raised "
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
                                    <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('officialStudioName')}</label>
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
                                        <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('administrativeEmail')}</label>
                                        <input
                                            type="email"
                                            value={formData.email}
                                            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                            className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-foreground transition-all placeholder:text-muted-foreground"
                                            placeholder="hq@studio.com"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('primaryPhone')}</label>
                                        <input
                                            type="tel"
                                            value={formData.phone}
                                            onChange={(e) => setFormData({ ...formData, phone: formatPhoneNumber(e.target.value) })}
                                            className="w-full px-6 py-4 bg-muted border-transparent border-2 focus:border-primary focus:bg-card rounded-design-group outline-none font-bold text-foreground transition-all placeholder:text-muted-foreground"
                                            placeholder="+1 (555) 000-0000"
                                        />
                                    </div>
                                    <div className="col-span-full space-y-2">
                                        <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('publicDomainWebsite')}</label>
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
                                    <div className="w-8 h-8 rounded-design-control bg-warning-soft flex items-center justify-center text-warning">
                                        <Clock className="w-4 h-4" />
                                    </div>
                                    <h3 className="text-xs font-black uppercase tracking-widest text-muted-foreground">{t('systemParameters')}</h3>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="space-y-2">
                                        <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest flex items-center gap-2">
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
                                        <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('regionalTimezone')}</label>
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
        <div className="max-w-[1600px] w-full min-h-full mx-auto flex flex-col gap-8 animate-in fade-in slide-in-from-bottom-4 duration-700" style={{ padding: '32px 24px' }}>
            {/* Hero Section */}
            <div ref={heroRef} className="relative w-full h-64 md:h-80 shrink-0 rounded-design-panel overflow-hidden group shadow-design-raised">
                {/* File Inputs */}
                <input
                    type="file"
                    ref={fileInputRef}
                    className="hidden"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={handleCoverUpload}
                />
                <input
                    type="file"
                    ref={logoInputRef}
                    className="hidden"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg"
                    onChange={handleLogoUpload}
                />

                {/* Shared cover remains the fallback while a private cover loads. */}
                <div data-hero-fallback className="absolute inset-0 bg-media-stage" />
                {sharedCoverUrl && (
                    <PrivateImage key={sharedCoverUrl} src={sharedCoverUrl} alt="" data-hero-cover="shared"
                        onLoad={updateLogoContrast} onError={updateLogoContrast}
                        className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-1000 group-hover:scale-105" />
                )}
                {personalCover && (
                    <PrivateImage key={personalCover} src={personalCover} alt="" data-hero-cover="personal"
                        onLoad={updateLogoContrast} onError={updateLogoContrast}
                        className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-1000 group-hover:scale-105" />
                )}
                {(sharedCoverUrl || personalCover) && <div className="absolute inset-0 bg-black/30 group-hover:bg-black/20 transition-colors duration-500" />}

                {/* A single 24px inset defines all four corner alignments. */}
                <div className="absolute z-10 flex flex-col justify-between" style={{ inset: '24px' }}>
                    <div className="flex items-start justify-between gap-4">
                        <div className="w-48 sm:w-64 md:w-72 max-w-[65%]">
                            {heroLogo ? (
                                <img ref={heroLogoRef} onLoad={updateLogoContrast} src={(heroLogo.startsWith('/branding/') || heroLogo.startsWith('blob:')) ? heroLogo : `${heroLogo}${heroLogo.includes('?') ? '&' : '?'}t=${lastUpdated}`}
                                    alt={activeStudio.name} className="block max-w-full max-h-24 w-auto h-auto object-contain object-left" />
                            ) : <Building2 className="w-12 h-12 text-white" />}
                        </div>
                        {canChangeCover && <button type="button" onClick={() => fileInputRef.current?.click()} disabled={coverUploading}
                            className="shrink-0 bg-black/30 hover:bg-black/50 text-white p-3 rounded-full backdrop-blur-md transition-all disabled:opacity-50"
                            title={t(personalCoverAccount ? 'changePersonalCover' : 'changeCoverImage')}
                            aria-label={t(personalCoverAccount ? 'changePersonalCover' : 'changeCoverImage')}>
                            {coverUploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Camera className="w-5 h-5" />}
                        </button>}
                    </div>
                    <div className={`min-w-0 ${sharedCoverUrl || personalCover ? 'text-white' : 'text-media-stage-text'}`}>
                        <h1 className={`workspace-title break-words ${sharedCoverUrl || personalCover ? '!text-white' : '!text-media-stage-text'}`}>{activeStudio.name}</h1>
                        <div className="flex flex-col gap-1 mt-1">
                            <p className="font-medium opacity-90 flex items-center gap-2 text-sm md:text-base drop-shadow">
                                <MapPin className="w-4 h-4 shrink-0" />
                                {[activeStudio.city, activeStudio.state, activeStudio.country].filter(Boolean).join(', ')}
                            </p>
                            {activeStudio.settings?.studio_description && (
                                <p className="opacity-80 text-xs md:text-sm line-clamp-2 max-w-2xl drop-shadow">
                                    {activeStudio.settings.studio_description}
                                </p>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* Studio actions outside the hero, aligned with the organizational panel inset. */}
            <div className="flex flex-wrap items-center justify-end gap-2 -my-4 shrink-0" style={{ paddingInline: '24px' }}>
                {canChangeLogo && <Button type="button" variant="outline" onClick={() => logoInputRef.current?.click()} disabled={logoUploading}
                    className="gap-2">
                    {logoUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                    {t('changeHeroLogo')}
                </Button>}
                <Button type="button" variant="outline" onClick={() => router.push('/dashboard/settings')} className="gap-2">
                    <Settings className="w-4 h-4" />
                    {t('configureStudio')}
                </Button>
            </div>

            {/* All organizational information in one full-width, three-column panel. */}
            <section className="bg-card rounded-design-panel border border-border flex flex-1 flex-col shadow-design" style={{ padding: '24px' }}>
                <div className="flex items-center gap-3 border-b border-border pb-4 mb-5">
                    <div className="w-10 h-10 bg-information-soft rounded-design-group flex items-center justify-center text-information">
                        <Globe className="w-5 h-5" />
                    </div>
                    <div>
                        <h2 className="text-lg font-black text-foreground">{t('operationalDetails')}</h2>
                        <p className="text-xs text-muted-foreground font-bold uppercase tracking-wider">{t('contactLocation')}</p>
                    </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 flex-1 content-center">
                    <div className="min-w-0 md:pr-5 md:border-r border-border">
                        <div className="space-y-2">
                                    <span className="flex items-center gap-2 text-design-10 font-black text-muted-foreground uppercase tracking-widest">
                                        <MapPin className="w-3 h-3" /> {t('physicalAddress')}
                                    </span>
                                    <div className="group/address relative">
                                        <p className="font-medium text-foreground leading-relaxed text-lg">
                                            {activeStudio.address_line1 || <span className="text-muted-foreground italic">{t('noAddressSet')}</span>}<br />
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
                    </div>
                    <div className="min-w-0 md:pr-5 md:border-r border-border [&_span]:break-words [&_span]:min-w-0">
                        <div className="space-y-2">
                                    <span className="flex items-center gap-2 text-design-10 font-black text-muted-foreground uppercase tracking-widest">
                                        <Phone className="w-3 h-3" /> {t('contactMethods')}
                                    </span>
                                    <div className="space-y-3 mt-1">
                                        <div className="flex items-center gap-3 text-secondary-foreground bg-muted/50 p-3 rounded-design-control border border-border">
                                            <Mail className="w-4 h-4 text-muted-foreground" />
                                            <span className="font-medium">{activeStudio.email || <span className="text-muted-foreground italic">{t('noEmailSet')}</span>}</span>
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
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-4 content-start min-w-0">
                        <div className="min-w-0 space-y-1">
                            <dt className="text-design-10 font-black text-muted-foreground uppercase tracking-wide">{t('timezone')}</dt>
                            <dd className="text-sm font-bold text-secondary-foreground break-words">{activeStudio.timezone}</dd>
                        </div>
                        <div className="min-w-0 space-y-1">
                            <dt className="text-design-10 font-black text-muted-foreground uppercase tracking-wide">{t('currency')}</dt>
                            <dd className="text-sm font-bold text-secondary-foreground">{activeStudio.currency}</dd>
                        </div>
                        <div className="min-w-0 space-y-1">
                            <dt className="text-design-10 font-black text-muted-foreground uppercase tracking-wide">{t('lessonDefault')}</dt>
                            <dd className="text-sm font-bold text-secondary-foreground">{activeStudio.settings?.default_lesson_duration || 60} min</dd>
                        </div>
                        <div className="min-w-0 space-y-1">
                            <dt className="text-design-10 font-black text-muted-foreground uppercase tracking-wide">{t('noticePeriod')}</dt>
                            <dd className="text-sm font-bold text-secondary-foreground">{activeStudio.settings?.cancellation_notice_period || 24} hrs</dd>
                        </div>
                    </dl>
                </div>
            </section>
        </div>
    )
}
