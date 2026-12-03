'use client'

import { StatTile } from '@/components/ui/workspace'
import PrivateImage from '@/components/PrivateImage'
import { useTranslations } from 'next-intl'
import { useStudioFormatting } from '@/lib/useStudioFormatting'
import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import {
    UserPlus, Search, Edit, Mail, Phone,
    GraduationCap, Music, Users, Loader2, X,
    CheckCircle, Download, ChevronRight,
    DollarSign, Briefcase, Award, Zap, Camera
} from 'lucide-react'
import { useUser } from '@/contexts/UserContext'
import { useTeachers } from '@/hooks/useDashboardData'
import api from '@/services/api'
import { toast } from 'react-hot-toast'
import { Button } from '@/components/ui/button'
import { Dialog, DialogHeader, DialogContent, DialogFooter } from '@/components/ui/dialog'
import ImageCropper from '@/components/ImageCropper'

export default function InstructorsPage() {
    const tr = useTranslations('Teachers')
    const { money } = useStudioFormatting()
    const router = useRouter()
    const { currentUser, checkAuth } = useUser()
    const { teachers, loading, refresh } = useTeachers()

    const [searchQuery, setSearchQuery] = useState('')
    const [isEditModalOpen, setIsEditModalOpen] = useState(false)
    const [selectedTeacher, setSelectedTeacher] = useState<any>(null)
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [soloSaving, setSoloSaving] = useState(false)
    const [newInstrument, setNewInstrument] = useState('')
    const [cropImage, setCropImage] = useState<string | null>(null)
    const [avatarFile, setAvatarFile] = useState<Blob | null>(null)
    const [avatarPreview, setAvatarPreview] = useState<string | null>(null)

    const [formData, setFormData] = useState({
        first_name: '',
        last_name: '',
        email: '',
        phone: '',
        specialties: [] as string[],
        hourly_rate: '',
        is_active: true
    })

    const handleOpenEdit = (teacher: any) => {
        setSelectedTeacher(teacher)
        setCropImage(null)
        setAvatarFile(null)
        setAvatarPreview(null)
        setFormData({
            first_name: teacher.first_name || '',
            last_name: teacher.last_name || '',
            email: teacher.email || '',
            phone: teacher.phone || '',
            specialties: Array.isArray(teacher.specialties) ? teacher.specialties :
                (Array.isArray(teacher.instruments) ? teacher.instruments : []),
            hourly_rate: teacher.hourly_rate?.toString() || '',
            is_active: teacher.is_active ?? true
        })
        setIsEditModalOpen(true)
    }

    const handlePhotoSelection = (e: React.ChangeEvent<HTMLInputElement>) => {
        const photo = e.target.files?.[0]
        e.target.value = ''
        if (!photo) return
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type)) {
            toast.error(tr('invalidPhoto'))
            return
        }
        if (photo.size > 5 * 1024 * 1024) {
            toast.error(tr('photoTooLarge'))
            return
        }
        const reader = new FileReader()
        reader.onload = () => setCropImage(reader.result as string)
        reader.readAsDataURL(photo)
    }

    const handlePhotoCrop = (cropped: Blob) => {
        setAvatarFile(cropped)
        setCropImage(null)
        const reader = new FileReader()
        reader.onload = () => setAvatarPreview(reader.result as string)
        reader.readAsDataURL(cropped)
    }

    const soloMode = Boolean(currentUser?.studio?.settings?.solo_teacher_mode)
    const ownTeacher = teachers.find((teacher: any) => teacher.user_id === currentUser?.id)

    const handleToggleSoloMode = async () => {
        const enabled = !soloMode
        const payload: { enabled: boolean; teacher_id?: string } = { enabled }

        // If the owner already has a separate teacher login under the same
        // name, offer to keep its teacher record and existing student links.
        if (enabled && !ownTeacher) {
            const ownerName = `${currentUser?.first_name || ''} ${currentUser?.last_name || ''}`.trim().toLocaleLowerCase()
            const matching = teachers.find((teacher: any) =>
                ownerName &&
                `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim().toLocaleLowerCase() === ownerName
            )
            if (matching && matching.user_id !== currentUser?.id) {
                if (!window.confirm(tr('claimProfileConfirm', { email: matching.email }))) return
                payload.teacher_id = matching.id
            }
        }

        setSoloSaving(true)
        try {
            await api.post('/core/teachers/solo-mode/', payload)
            await checkAuth()
            await refresh()
            toast.success(enabled ? tr('soloEnabled') : tr('soloDisabled'))
        } catch (error: any) {
            console.error('Solo teaching mode could not be changed:', error)
            toast.error(error.response?.data?.detail || tr('soloFailed'))
        } finally {
            setSoloSaving(false)
        }
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setIsSubmitting(true)
        try {
            const userDetailsChanged = !!avatarFile ||
                formData.phone !== (selectedTeacher.phone || '') ||
                formData.first_name !== (selectedTeacher.first_name || '') ||
                formData.last_name !== (selectedTeacher.last_name || '')
            // The API returns the exact linked User ID, including for teachers
            // whose account role is admin. No fragile email/role lookup needed.
            const accountId = userDetailsChanged ? selectedTeacher.user_id : null
            if (userDetailsChanged && !accountId) {
                toast.error(tr('accountNotFound'))
                return
            }

            await api.patch(`/core/teachers/${selectedTeacher.id}/`, {
                specialties: formData.specialties,
                hourly_rate: formData.hourly_rate.trim() || null,
                is_active: formData.is_active
            })

            if (accountId) {
                const update = new FormData()
                if (formData.phone !== (selectedTeacher.phone || '')) update.append('phone', formData.phone)
                if (formData.first_name !== (selectedTeacher.first_name || '')) update.append('first_name', formData.first_name)
                if (formData.last_name !== (selectedTeacher.last_name || '')) update.append('last_name', formData.last_name)
                if (avatarFile) update.append('avatar', avatarFile, 'teacher-avatar.jpg')
                try {
                    await api.patch(`/core/users/${accountId}/`, update)
                } catch (avatarError) {
                    // Keep the dialog and cropped image available for a retry.
                    // Do not imply the photo was saved when this request failed.
                    console.error('Teacher saved but account/profile update failed', avatarError)
                    toast.error(tr('accountDetailsFailedAfterSave'))
                    if (refresh) refresh()
                    return
                }
            }

            toast.success(tr('updated'))
            setIsEditModalOpen(false)
            if (refresh) refresh()
        } catch (error: any) {
            console.error('Failed to update teacher:', error)
            toast.error(error.response?.data?.detail || tr('updateFailed'))
        } finally {
            setIsSubmitting(false)
        }
    }

    const filteredTeachers = teachers.filter((t: any) => {
        const fullName = `${t.first_name} ${t.last_name}`.toLowerCase()
        return fullName.includes(searchQuery.toLowerCase()) ||
            t.email.toLowerCase().includes(searchQuery.toLowerCase())
    })

    const handleExport = () => {
        const headers = ['First Name', 'Last Name', 'Specialties', 'Email', 'Phone', 'Students', 'Rate']
        const csvContent = [
            headers.join(','),
            ...teachers.map((t: any) => [
                t.first_name,
                t.last_name,
                `"${Array.isArray(t.specialties) ? t.specialties.join(', ') : (Array.isArray(t.instruments) ? t.instruments.join(', ') : '')}"`,
                t.email,
                t.phone,
                t.students_count || 0,
                t.hourly_rate
            ].join(','))
        ].join('\n')

        const blob = new Blob([csvContent], { type: 'text/csv' })
        const url = window.URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'instructors_export.csv'
        document.body.appendChild(a)
        a.click()
        window.URL.revokeObjectURL(url)
        document.body.removeChild(a)
        toast.success(tr('exported'))
    }

    // Calculate stats
    const activeInstructors = teachers.filter((t: any) => t.is_active).length
    const totalStudents = teachers.reduce((sum: number, t: any) => sum + (t.students_count || 0), 0)
    const avgRate = teachers.length > 0
        ? (teachers.reduce((sum: number, t: any) => sum + (parseFloat(t.hourly_rate) || 0), 0) / teachers.length).toFixed(2)
        : '0.00'

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4 animate-in fade-in duration-500">
                <Loader2 className="w-10 h-10 text-primary-text animate-spin" />
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">{tr('scanningFacultyRecords')}</p>
            </div>
        )
    }

    return (
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pb-12 space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
            {/* Header */}
            <header className="flex flex-col md:flex-row md:items-end justify-between gap-6 pt-4">
                <div className="space-y-2">
                    <h1 className="text-2xl md:text-4xl font-black text-foreground tracking-tight">{tr('facultyMentors')}</h1>
                    <p className="text-muted-foreground font-medium max-w-lg">{tr('overseePedagogicalImpactInstructionalQualityAndFacultyGrowth')}</p>
                </div>
                {currentUser?.role === 'admin' && (
                    <Button
                        onClick={() => router.push('/dashboard/users')}
                        className="gap-2 hover:scale-105 shadow-design-raised shadow-primary/20 transition-all font-black uppercase tracking-widest text-[10px] py-6 px-8"
                    >
                        <UserPlus className="w-4 h-4" />
                        {tr('onboardFaculty')}
                    </Button>
                )}
            </header>

            {currentUser?.role === 'admin' && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-design-group border border-border bg-card p-5">
                    <div>
                        <h2 className="font-semibold text-foreground">{tr('soloModeTitle')}</h2>
                        <p className="text-sm text-secondary-foreground">
                            {soloMode ? tr('soloModeActiveDescription') : tr('soloModeDescription')}
                        </p>
                    </div>
                    <Button
                        type="button"
                        variant={soloMode ? 'outline' : 'default'}
                        disabled={soloSaving}
                        onClick={handleToggleSoloMode}
                    >
                        {soloSaving ? tr('soloSaving') : soloMode ? tr('soloDisable') : tr('soloEnable')}
                    </Button>
                </div>
            )}

            {/* Stats Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                {[
                    { label: tr('totalFaculty'), value: teachers.length, icon: Users, color: 'purple' },
                    { label: tr('activeStatus'), value: activeInstructors, icon: CheckCircle, color: 'emerald' },
                    { label: tr('mentorshipCount'), value: totalStudents, icon: GraduationCap, color: 'blue' },
                    { label: tr('marketAverage'), value: money(avgRate), icon: Music, color: 'orange' }
                ].map(stat => (
                    <StatTile key={stat.label} label={stat.label} value={stat.value} icon={<stat.icon className="h-4 w-4" aria-hidden="true" />} />
                ))}
            </div>

            {/* Search & Export */}
            <div className="bg-card p-4 rounded-design-panel border border-border shadow-design-raised flex flex-col md:flex-row items-center justify-between gap-4">
                <div className="relative flex-1 w-full max-w-xl">
                    <Search className="absolute left-4 top-1/2 -track-y-1/2 w-4 h-4 text-muted-foreground" />
                    <input
                        type="text"
                        placeholder={tr('searchFacultyIdentityInstrumentOrExpertise')}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-12 pr-4 py-3.5 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-sm text-secondary-foreground outline-none transition-all"
                    />
                </div>
                <Button
                    variant="ghost"
                    onClick={handleExport}
                    className="gap-2 px-6 rounded-design-group text-[10px] font-black uppercase tracking-widest text-muted-foreground hover:text-primary-text transition-colors"
                >
                    <Download className="w-4 h-4" />
                    {tr('generateDirectoryReport')}
                </Button>
            </div>

            {/* Instructors List */}
            <div className="bg-card rounded-design-panel border border-border shadow-design-raised overflow-hidden">
                <div className="overflow-x-auto custom-scrollbar">
                    <table className="w-full border-separate border-spacing-0">
                        <thead className="bg-muted/50">
                            <tr>
                                <th className="px-8 py-5 text-left text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('instructorIdentity')}</th>
                                <th className="px-8 py-5 text-left text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('expertiseArea')}</th>
                                <th className="px-8 py-5 text-center text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('mentorships')}</th>
                                <th className="px-8 py-5 text-center text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('marketRate')}</th>
                                <th className="px-8 py-5 text-center text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('operations')}</th>
                                <th className="px-8 py-5 text-right text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('actions')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {filteredTeachers.map((teacher) => (
                                <tr key={teacher.id} className="group hover:bg-accent/30 transition-all">
                                    <td className="px-8 py-6">
                                        <div className="flex items-center gap-4">
                                            <div className="w-14 h-14 rounded-design-group bg-muted flex items-center justify-center text-foreground font-black text-lg border-2 border-white shadow-design overflow-hidden group-hover:scale-105 transition-all">
                                                {teacher.avatar ? (
                                                    <PrivateImage src={teacher.avatar} alt="" className="w-full h-full object-cover" />
                                                ) : (
                                                    teacher.first_name[0].toUpperCase()
                                                )}
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="font-black text-foreground uppercase tracking-tighter leading-tight">
                                                    {teacher.first_name} {teacher.last_name}
                                                </span>
                                                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">{teacher.email}</span>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-8 py-6">
                                        <div className="flex flex-wrap gap-1.5">
                                            {Array.from(new Set([
                                                ...(Array.isArray(teacher.specialties) ? teacher.specialties : []),
                                                ...(Array.isArray(teacher.instruments) ? teacher.instruments : [])
                                            ])).slice(0, 3).map((spec: string) => (
                                                <span key={spec} className="inline-flex items-center px-3 py-1 rounded-design-control text-[10px] font-black tracking-widest uppercase bg-primary/5 text-primary-text border border-primary/10">
                                                    {spec}
                                                </span>
                                            ))}
                                            {Array.from(new Set([
                                                ...(Array.isArray(teacher.specialties) ? teacher.specialties : []),
                                                ...(Array.isArray(teacher.instruments) ? teacher.instruments : [])
                                            ])).length > 3 && (
                                                <span className="inline-flex items-center px-2 py-1 rounded-design-control text-[10px] font-black text-muted-foreground uppercase">
                                                    +{Array.from(new Set([
                                                        ...(Array.isArray(teacher.specialties) ? teacher.specialties : []),
                                                        ...(Array.isArray(teacher.instruments) ? teacher.instruments : [])
                                                    ])).length - 3}
                                                </span>
                                            )}
                                        </div>
                                    </td>
                                    <td className="px-8 py-6 text-center">
                                        <span className="text-sm font-black text-foreground">{teacher.students_count || 0}</span>
                                    </td>
                                    <td className="px-8 py-6 text-center">
                                        <span className="text-sm font-black text-foreground">
                                            {teacher.hourly_rate ? money(teacher.hourly_rate) : '-'}
                                        </span>
                                    </td>
                                    <td className="px-8 py-6 text-center">
                                         <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border ${
                                            teacher.is_active ? 'bg-success-soft text-success border-success/30' : 'bg-muted text-muted-foreground border-border'
                                         }`}>
                                            <div className={`w-1.5 h-1.5 rounded-full ${teacher.is_active ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.4)]' : 'bg-accent'}`} />
                                            {teacher.is_active ? tr('statusActive') : tr('statusInactive')}
                                        </span>
                                    </td>
                                    <td className="px-8 py-6 text-right">
                                        <div className="flex items-center justify-end gap-2">
                                            {currentUser?.role === 'admin' && (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => router.push(`/dashboard/students?assign=${teacher.id}`)}
                                                    className="text-xs whitespace-nowrap"
                                                >
                                                    {tr('assignStudents')}
                                                </Button>
                                            )}
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            onClick={() => handleOpenEdit(teacher)}
                                            className="text-gray-300 hover:text-primary-text rounded-design-control touch-visible opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-all"
                                        >
                                            <Edit className="w-4 h-4" />
                                        </Button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Edit Modal */}
            <Dialog
                open={isEditModalOpen}
                onOpenChange={setIsEditModalOpen}
                closeOnEsc={!cropImage}
                size="lg"
            >
                <DialogHeader title={tr('facultyProfileEnhancement')} />
                <DialogContent>
                    <form id="edit-faculty-form" onSubmit={handleSubmit} className="space-y-8">
                        <div className="flex flex-wrap items-center gap-4">
                            <div className="w-20 h-20 rounded-full bg-muted border border-border overflow-hidden flex items-center justify-center">
                                {avatarPreview || selectedTeacher?.avatar ? (
                                    <PrivateImage src={avatarPreview || selectedTeacher?.avatar} alt={tr('photoPreview')} className="w-full h-full object-cover" />
                                ) : (
                                    <Camera className="w-8 h-8 text-muted-foreground" />
                                )}
                            </div>
                            <div className="flex-1 space-y-2">
                                <label className="block text-sm font-semibold text-foreground">{tr('profilePhoto')}</label>
                                <div className="flex flex-wrap items-center gap-3">
                                    <label htmlFor="teacher-avatar" className="inline-flex cursor-pointer items-center gap-2 px-4 py-2 bg-card rounded-design-control border border-input text-sm font-medium text-secondary-foreground hover:bg-accent">
                                        <Camera className="w-4 h-4" /> {tr('choosePhoto')}
                                    </label>
                                    <input id="teacher-avatar" type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoSelection} className="hidden" />
                                    {avatarFile && (
                                        <button type="button" onClick={() => { setAvatarFile(null); setAvatarPreview(null) }} className="text-sm text-error hover:underline">{tr('discardNewPhoto')}</button>
                                    )}
                                </div>
                                <p className="text-xs text-muted-foreground">{tr('photoInfo')}</p>
                            </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('publicFirstName')}</label>
                                <input
                                    type="text"
                                    required
                                    value={formData.first_name}
                                    onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                                    className="w-full px-5 py-3.5 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-secondary-foreground outline-none transition-all"
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('publicLastName')}</label>
                                <input
                                    type="text"
                                    required
                                    value={formData.last_name}
                                    onChange={(e) => setFormData({ ...formData, last_name: e.target.value })}
                                    className="w-full px-5 py-3.5 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-secondary-foreground outline-none transition-all"
                                />
                            </div>
                        </div>

                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('facultyEmailCommunication')}</label>
                            <input
                                type="text" inputMode="email"
                                required
                                value={formData.email}
                                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                className="w-full px-5 py-3.5 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-secondary-foreground outline-none transition-all"
                            />
                        </div>

                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('phoneNumber')}</label>
                            <input
                                type="tel"
                                value={formData.phone}
                                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                                placeholder={tr('phoneExample')}
                                className="w-full px-5 py-3.5 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-secondary-foreground outline-none transition-all"
                            />
                        </div>

                        <div className="space-y-4 p-8 bg-primary/5 rounded-design-panel border border-primary/10">
                            <div className="flex items-center justify-between mb-2">
                                <label className="text-[10px] font-black text-primary-text uppercase tracking-[0.2em] flex items-center gap-2">
                                    <Award className="w-4 h-4" />
                                    {tr('pedagogicalSpecializations')}
                                </label>
                                <span className="text-[10px] font-black text-muted-foreground">{tr('specialtyCount', {count: formData.specialties.length})}</span>
                            </div>
                            
                            <div className="flex flex-wrap gap-2">
                                {formData.specialties.map((spec) => (
                                    <span key={spec} className="inline-flex items-center gap-2 px-4 py-2 bg-card text-primary-text rounded-design-control text-[10px] font-black uppercase tracking-widest border border-primary/10 shadow-design hover:border-primary/30 transition-all">
                                        {spec}
                                        <button
                                            type="button"
                                            onClick={() => setFormData({
                                                ...formData,
                                                specialties: formData.specialties.filter(i => i !== spec)
                                            })}
                                            className="hover:text-error transition-colors"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    </span>
                                ))}
                                {formData.specialties.length === 0 && (
                                    <p className="text-[10px] font-black text-gray-300 uppercase tracking-widest py-2">{tr('noCredentialsListed')}</p>
                                )}
                            </div>
                            
                            <div className="flex gap-3">
                                <input
                                    type="text"
                                    value={newInstrument}
                                    onChange={(e) => setNewInstrument(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            const trimmed = newInstrument.trim();
                                            if (!trimmed) return;
                                            const formatted = trimmed.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());
                                            if (formData.specialties.some(s => s.toLowerCase() === formatted.toLowerCase())) {
                                                toast.error(tr('specialtyExists'));
                                                return;
                                            }
                                            setFormData({ ...formData, specialties: [...formData.specialties, formatted] });
                                            setNewInstrument('');
                                        }
                                    }}
                                    placeholder={tr('addSkillEGMasterclassPerformance')}
                                    className="flex-1 px-5 py-3.5 bg-card border-transparent focus:border-primary border-2 rounded-design-group font-bold text-sm text-secondary-foreground outline-none transition-all shadow-design"
                                />
                                <Button
                                    type="button"
                                    onClick={() => {
                                         const trimmed = newInstrument.trim();
                                         if (!trimmed) return;
                                         const formatted = trimmed.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());
                                         if (formData.specialties.some(s => s.toLowerCase() === formatted.toLowerCase())) {
                                             toast.error(tr('specialtyExists'));
                                             return;
                                         }
                                         setFormData({ ...formData, specialties: [...formData.specialties, formatted] });
                                         setNewInstrument('');
                                    }}
                                >
                                    {tr('add')}
                                </Button>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                                    <DollarSign className="w-3 h-3 text-success" />
                                    {tr('hourlyCompensation')}
                                </label>
                                <input
                                    type="number"
                                    step="0.01"
                                    value={formData.hourly_rate}
                                    onChange={(e) => setFormData({ ...formData, hourly_rate: e.target.value })}
                                    className="w-full px-5 py-3.5 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-secondary-foreground outline-none transition-all"
                                    placeholder="0.00"
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('teachingStatus')}</label>
                                <div 
                                    onClick={() => setFormData({ ...formData, is_active: !formData.is_active })}
                                    className={`flex items-center justify-between px-5 py-3.5 rounded-design-group border-2 transition-all cursor-pointer h-[54px] ${
                                        formData.is_active ? 'bg-success-soft border-success/30' : 'bg-muted border-border'
                                    }`}
                                >
                                    <span className={`text-[10px] font-black uppercase tracking-widest ${formData.is_active ? 'text-success' : 'text-muted-foreground'}`}>
                                        {formData.is_active ? tr('authorizedFaculty') : tr('statusInactive')}
                                    </span>
                                    <div className={`w-10 h-6 rounded-full p-1 transition-colors ${formData.is_active ? 'bg-emerald-500' : 'bg-gray-400'}`}>
                                        <div className={`w-4 h-4 bg-card rounded-full transition-transform ${formData.is_active ? 'translate-x-4' : 'translate-x-0'}`} />
                                    </div>
                                </div>
                            </div>
                        </div>
                    </form>
                </DialogContent>
                <DialogFooter>
                    <Button
                        variant="ghost"
                        onClick={() => setIsEditModalOpen(false)}
                        className="flex-1"
                    >
                        {tr('cancel')}
                    </Button>
                    <Button
                        type="submit"
                        form="edit-faculty-form"
                        disabled={isSubmitting}
                        className="flex-[2] gap-2 active:scale-95 transition-transform"
                    >
                        {isSubmitting ? (
                            <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                {tr('committing')}
                            </>
                        ) : (
                            tr('saveProfile')
                        )}
                    </Button>
                </DialogFooter>
            </Dialog>
            {cropImage && (
                <ImageCropper imageSrc={cropImage} onCropComplete={handlePhotoCrop} onCancel={() => setCropImage(null)} />
            )}
        </div>
    )
}
