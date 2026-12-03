'use client'

import { StatTile } from '@/components/ui/workspace'
import PrivateImage from '@/components/PrivateImage'
import { useTranslations } from 'next-intl'
import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useUser } from '@/contexts/UserContext'
import { useUsers, useTeachers, useStudentStats } from '@/hooks/useDashboardData'
import api from '@/services/api'
import { toast } from 'react-hot-toast'
import {
    X, Loader2, UserPlus, Music, Link as LinkIcon, Edit, UserCog, Trash2,
    Search, ChevronLeft, ChevronRight, Users as UsersIcon, Mail, Shield,
    User, CheckCircle2, AlertCircle, Sparkles, Filter, Camera, Eye
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogHeader, DialogContent, DialogFooter } from '@/components/ui/dialog'
import ImageCropper from '@/components/ImageCropper'

export default function UsersPage() {
  const t = useTranslations('Users')
    const { currentUser } = useUser()
    const { teachers } = useTeachers()
    const { stats: studentStats } = useStudentStats()
    const [bands, setBands] = useState<any[]>([])
    const router = useRouter()

    // Modal state
    const [isUserModalOpen, setIsUserModalOpen] = useState(false)
    const [selectedUser, setSelectedUser] = useState<any>(null)
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [cropImage, setCropImage] = useState<string | null>(null)
    const [avatarFile, setAvatarFile] = useState<Blob | null>(null)
    const [avatarPreview, setAvatarPreview] = useState<string | null>(null)

    const [formData, setFormData] = useState({
        email: '',
        first_name: '',
        last_name: '',
        role: 'teacher',
        is_active: true,
        band_ids: [] as string[],
        family_id: '',
        specialties: [] as string[],
        instrument: ''
    })

    const [newSpecialty, setNewSpecialty] = useState('')

    // Filter state
    const [filterRole, setFilterRole] = useState('all')
    const [searchQuery, setSearchQuery] = useState('')
    const [page, setPage] = useState(1)

    // Reset page on filter change
    useEffect(() => {
        setPage(1)
    }, [filterRole, searchQuery])

    // Derived: all unique specialties from all teachers
    const allInstruments = Array.from(new Set(
        teachers.flatMap((t: any) => t.specialties || [])
    )).sort()

    useEffect(() => {
        const fetchBands = async () => {
            try {
                const res = await api.get('/core/bands/')
                setBands(res.data.results || (Array.isArray(res.data) ? res.data : []))
            } catch (err) {
                console.error(err)
            }
        }
        fetchBands()
    }, [])

    // Main Users Data (Paginated)
    const { users, meta, loading, refresh } = useUsers({
        page,
        role: filterRole !== 'all' ? filterRole : undefined,
        search: searchQuery
    })

    // Fetch Parents separate for Dropdown
    const { users: parentOptions } = useUsers({ role: 'parent' })

    const handleOpenModal = (user: any = null) => {
        setCropImage(null)
        setAvatarFile(null)
        setAvatarPreview(null)
        if (user) {
            setSelectedUser(user)
            setFormData({
                email: user.email,
                first_name: user.first_name || '',
                last_name: user.last_name || '',
                role: user.role,
                is_active: user.is_active,
                band_ids: user.student_profile?.bands?.map((b: any) => b.id) || [],
                family_id: user.student_profile?.family_id || '',
                specialties: user.teacher_profile?.specialties || [],
                instrument: user.student_profile?.instrument || ''
            })
        } else {
            setSelectedUser(null)
            setFormData({
                email: '',
                first_name: '',
                last_name: '',
                role: 'teacher',
                is_active: true,
                band_ids: [],
                family_id: '',
                specialties: [],
                instrument: ''
            })
        }
        setIsUserModalOpen(true)
    }

    const handlePhotoSelection = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
            toast.error(t('invalidPhoto'))
            return
        }
        if (file.size > 5 * 1024 * 1024) {
            toast.error(t('photoTooLarge'))
            return
        }
        const reader = new FileReader()
        reader.onload = () => setCropImage(reader.result as string)
        reader.readAsDataURL(file)
    }

    const handlePhotoCrop = (blob: Blob) => {
        setCropImage(null)
        setAvatarFile(blob)
        const reader = new FileReader()
        reader.onload = () => setAvatarPreview(reader.result as string)
        reader.readAsDataURL(blob)
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setIsSubmitting(true)
        try {
            let updatedAccountId: string | null = null
            if (selectedUser) {
                const { data: updatedUser } = await api.patch(`/core/users/${selectedUser.id}/`, {
                    first_name: formData.first_name,
                    last_name: formData.last_name,
                    role: formData.role,
                    is_active: formData.is_active
                })
                updatedAccountId = updatedUser.id

                if (formData.role === 'student' || updatedUser.role === 'student') {
                    const originalBandIds = selectedUser.student_profile?.bands?.map((b: any) => b.id) || []
                    const currentBandIds = formData.band_ids || []

                    const toAdd = currentBandIds.filter(id => !originalBandIds.includes(id))
                    const toRemove = originalBandIds.filter((id: string) => !currentBandIds.includes(id))

                    for (const bId of toAdd) {
                        await api.post(`/core/users/${updatedUser.id}/assign_to_band/`, { band_id: bId })
                    }
                    for (const bId of toRemove) {
                        await api.post(`/core/users/${updatedUser.id}/remove_from_band/`, { band_id: bId })
                    }

                    if (formData.family_id) {
                        await api.post(`/core/users/${updatedUser.id}/link_family/`, { parent_id: formData.family_id })
                    }

                    if (formData.instrument && updatedUser.student_profile?.id) {
                        await api.patch(`/core/students/${updatedUser.student_profile.id}/`, {
                            instrument: formData.instrument
                        })
                    }
                }

                if (formData.role === 'teacher' && updatedUser.teacher_profile?.id) {
                    await api.patch(`/core/teachers/${updatedUser.teacher_profile.id}/`, {
                        specialties: formData.specialties
                    })
                }

            } else {
                const { data: createdUser } = await api.post('/core/users/', formData)
                updatedAccountId = createdUser.id
            }
            if (avatarFile) {
                try {
                    if (!updatedAccountId) throw new Error('Missing created account ID')
                    const form = new FormData()
                    form.append('avatar', avatarFile, 'profile-avatar.jpg')
                    await api.patch(`/core/users/${updatedAccountId}/`, form)
                } catch (photoError) {
                    // The account already exists; do not prompt for a second creation.
                    console.error('User saved but photo upload failed', photoError)
                    toast.error(t('userSavedPhotoFailed'))
                    setIsUserModalOpen(false)
                    if (refresh) refresh()
                    return
                }
            }
            toast.success(selectedUser ? t('msgUserUpdatedSuccessfully') : t('msgUserCreatedSuccessfully'))
            setIsUserModalOpen(false)
            if (refresh) refresh()
        } catch (error: any) {
            console.error('Failed to save user:', error)
            toast.error(error.response?.data?.detail || t('saveUserFailed'))
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleDeleteUser = async (userId: string, userName: string) => {
        if (userId === currentUser?.id) {
            toast.error(t('msgYouCannotDeleteYourOwnAccount'))
            return
        }

        if (!confirm(t('confirmDeleteUser', {name: userName}))) {
            return
        }

        try {
            await api.delete(`/core/users/${userId}/`)
            toast.success(t('userDeleted', {name: userName}))
            if (refresh) refresh()
        } catch (error: any) {
            console.error('Failed to delete user:', error)
            toast.error(error.response?.data?.detail || t('deleteUserFailed'))
        }
    }

    const roleLabels: Record<string, string> = {
        admin: t('administrator'), teacher: t('instructor'),
        student: t('student'), parent: t('parent')
    }
    const getRoleBadge = (role: string) => {
        const styles: Record<string, string> = {
            admin: 'bg-purple-50 text-purple-600 border-purple-100',
            teacher: 'bg-information-soft text-information border-information/30',
            student: 'bg-success-soft text-success border-success/30',
            parent: 'bg-orange-50 text-orange-600 border-orange-100',
        }
        return (
            <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border ${styles[role] || 'bg-muted text-muted-foreground border-border'}`}>
                {roleLabels[role] || role}
            </span>
        )
    }

    const PAGE_SIZE = 20
    const totalPages = Math.ceil((meta?.count || 0) / PAGE_SIZE)
    const hasNext = !!meta?.next
    const hasPrevious = !!meta?.previous

    if (loading && users.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4 animate-in fade-in duration-500">
                <Loader2 className="w-10 h-10 text-primary-text animate-spin" />
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">{t('accessingDirectory')}</p>
            </div>
        )
    }

    return (
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pb-12 space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
            {/* Header */}
            <header className="flex flex-col md:flex-row md:items-end justify-between gap-6 pt-4">
                <div className="space-y-2">
                    <h1 className="workspace-title flex items-center gap-3">
                        {t('users')}
                        <div className="bg-primary/10 px-3 py-1 rounded-full text-xs font-black text-primary-text uppercase tracking-widest">
                            {t('totalCount', {count: meta?.count || 0})}
                        </div>
                    </h1>
                    <p className="text-muted-foreground font-medium max-w-lg">{t('manageTheStudioCommunityVerifyCredentialsAndOrchestrateRoles')}</p>
                </div>
                <Button
                    onClick={() => handleOpenModal()}
                    className="gap-2 hover:scale-105 shadow-design-raised shadow-gray-200"
                >
                    <UserPlus className="w-4 h-4" />
                    {t('onboardUser')}
                </Button>
            </header>

            {/* Quick Stats */}
            <div className="grid grid-cols-4 gap-2">
                {[
                    { label: t('totalAccounts'), value: meta?.count || 0, icon: UsersIcon },
                    { label: t('activeStudents'), value: studentStats?.active_students || 0, icon: UserCog },
                    { label: t('filterFaculty'), value: teachers.length, icon: Music },
                    { label: t('systemHealth'), value: '100%', icon: Shield }
                ].map(stat => (
                    <StatTile key={stat.label} label={stat.label} value={stat.value} icon={<stat.icon className="h-4 w-4" aria-hidden="true" />} />
                ))}
            </div>

            {/* Filters */}
            <div className="flex flex-col md:flex-row gap-4 items-center justify-between bg-card p-4 rounded-design-panel border border-border shadow-design-raised">
                <div className="relative w-full md:w-96">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <input
                        type="text"
                        placeholder={t('searchDirectory')}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-12 pr-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-sm text-secondary-foreground outline-none transition-all"
                    />
                </div>
                <div className="flex p-1 bg-muted rounded-design-group border border-border overflow-x-auto w-full md:w-auto no-scrollbar">
                    {[
                        { value: 'all', label: t('filterAll') },
                        { value: 'student', label: t('filterStudents') },
                        { value: 'teacher', label: t('filterFaculty') },
                        { value: 'parent', label: t('filterParents') },
                        { value: 'admin', label: t('filterAdmins') }
                    ].map(({ value, label }) => (
                        <button
                            key={value}
                            onClick={() => setFilterRole(value)}
                            className={`px-6 py-2 rounded-design-control text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${filterRole === value
                                    ? 'bg-card text-primary-text shadow-design'
                                    : 'text-muted-foreground hover:text-secondary-foreground'
                                }`}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Grid/Table View */}
            <div className="bg-card rounded-design-panel border border-border shadow-design-raised overflow-hidden">
                <div className="overflow-x-auto custom-scrollbar">
                    <table className="w-full border-separate border-spacing-0">
                        <thead>
                            <tr className="bg-muted/50">
                                <th className="px-6 py-5 text-left text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('identity')}</th>
                                <th className="px-6 py-5 text-left text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('classification')}</th>
                                <th className="px-6 py-5 text-left text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('profileInsight')}</th>
                                <th className="px-6 py-5 text-center text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('systemAccess')}</th>
                                <th className="px-6 py-5 text-right text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('actions')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {users.map((user: any) => (
                                <tr key={user.id} className="group hover:bg-accent/30 transition-all">
                                    <td className="px-6 py-6">
                                        <div className="flex items-center gap-4">
                                            <div className="w-12 h-12 bg-muted rounded-design-group flex items-center justify-center text-foreground font-black text-sm border-2 border-white shadow-design overflow-hidden group-hover:scale-105 transition-transform">
                                                {user.avatar ? (
                                                    <PrivateImage src={user.avatar} alt={user.full_name} className="w-full h-full object-cover" />
                                                ) : (
                                                    (user.first_name || user.email)[0].toUpperCase()
                                                )}
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="font-black text-foreground uppercase tracking-tighter leading-tight">
                                                    {user.full_name || `${user.first_name} ${user.last_name}`}
                                                </span>
                                                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">{user.email}</span>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-6">
                                        {getRoleBadge(user.role)}
                                    </td>
                                    <td className="px-6 py-6">
                                        {user.role === 'student' && user.student_profile?.bands?.length > 0 ? (
                                            <div className="flex flex-wrap gap-1.5">
                                                {user.student_profile.bands.slice(0, 2).map((b: any) => (
                                                    <span key={b.id} className="inline-flex items-center px-2 py-0.5 rounded-design-control text-[10px] font-black uppercase tracking-widest bg-primary/5 text-primary-text border border-primary/10">
                                                        <Music className="w-3 h-3 mr-1" />
                                                        {b.name}
                                                    </span>
                                                ))}
                                                {user.student_profile.bands.length > 2 && (
                                                    <span className="text-[10px] font-black text-muted-foreground">+{user.student_profile.bands.length - 2}</span>
                                                )}
                                            </div>
                                        ) : user.role === 'teacher' && user.teacher_profile?.specialties?.length > 0 ? (
                                            <div className="flex flex-wrap gap-1.5">
                                                {user.teacher_profile.specialties.slice(0, 2).map((s: string) => (
                                                    <span key={s} className="inline-flex items-center px-2 py-0.5 rounded-design-control text-[10px] font-black uppercase tracking-widest bg-purple-50 text-purple-600 border border-purple-100">
                                                        <Sparkles className="w-3 h-3 mr-1" />
                                                        {s}
                                                    </span>
                                                ))}
                                            </div>
                                        ) : (
                                            <span className="text-[10px] font-black text-gray-300 uppercase tracking-widest">{t('member')}</span>
                                        )}
                                    </td>
                                    <td className="px-6 py-6 text-center">
                                        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border ${user.is_active ? 'bg-success-soft text-success border-success/30' : 'bg-error-soft text-error border-error/30'
                                            }`}>
                                            <div className={`w-1.5 h-1.5 rounded-full ${user.is_active ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.4)]' : 'bg-red-500'}`} />
                                            {user.is_active ? t('authorized') : t('suspended')}
                                        </span>
                                    </td>
                                    <td className="px-6 py-6 text-right">
                                        <div className="flex items-center justify-end gap-2 ">
                                            {user.role === 'student' && user.student_profile?.id && (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => router.push(`/dashboard/students/${user.student_profile.id}`)}
                                                    className="text-muted-foreground hover:text-primary-text rounded-design-control"
                                                    aria-label="Schülerprofil ansehen"
                                                >
                                                    <Eye className="w-4 h-4" />
                                                </Button>
                                            )}
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => {
                                                    if (user.role === 'student') {
                                                        if (!user.student_profile?.id) {
                                                            toast.error('Für diesen Benutzer ist kein Schülerprofil vorhanden.')
                                                            return
                                                        }
                                                        router.push(`/dashboard/students/${user.student_profile.id}/edit`)
                                                        return
                                                    }
                                                    handleOpenModal(user)
                                                }}
                                                className="text-muted-foreground hover:text-primary-text rounded-design-control"
                                                aria-label="Eintrag bearbeiten"
                                            >
                                                <Edit className="w-4 h-4" />
                                            </Button>
                                            {user.id !== currentUser?.id && (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => handleDeleteUser(user.id, user.full_name || `${user.first_name} ${user.last_name}`)}
                                                    className="text-muted-foreground hover:text-error rounded-design-control"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </Button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* Pagination */}
                <div className="p-6 bg-muted/30 flex flex-col sm:flex-row items-center justify-between gap-6 border-t border-border">
                    <div className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">
                        {t('exhibiting')} <span className="text-foreground">{users.length}</span> {t('of')} <span className="text-foreground">{meta?.count || 0}</span> {t('studioMembers')}
                    </div>
                    <div className="flex items-center gap-3">
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setPage(p => Math.max(1, p - 1))}
                            disabled={!hasPrevious}
                            className="rounded-design-control"
                        >
                            <ChevronLeft className="w-5 h-5" />
                        </Button>
                        <div className="px-6 py-2 bg-card border border-border rounded-design-group text-xs font-black text-secondary-foreground shadow-design">
                            {page} / {totalPages}
                        </div>
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setPage(p => p + 1)}
                            disabled={!hasNext}
                            className="rounded-design-control"
                        >
                            <ChevronRight className="w-5 h-5" />
                        </Button>
                    </div>
                </div>
            </div>

            {/* User Modal */}
            <Dialog
                open={isUserModalOpen}
                onOpenChange={setIsUserModalOpen}
                size="lg"
            >
                <DialogHeader title={selectedUser ? t('editMember') : t('newMember')} />
                <DialogContent>
                    <form id="user-onboarding-form" onSubmit={handleSubmit} className="space-y-8">
                        <div className="flex flex-wrap items-center gap-4">
                            <div className="w-20 h-20 rounded-full overflow-hidden border border-border bg-muted flex items-center justify-center">
                                {avatarPreview || selectedUser?.avatar ? (
                                    <PrivateImage src={avatarPreview || selectedUser.avatar} alt={t('photoPreview')} className="w-full h-full object-cover" />
                                ) : (
                                    <User className="w-8 h-8 text-muted-foreground" />
                                )}
                            </div>
                            <div className="flex-1 space-y-2">
                                <label className="block text-sm font-semibold text-foreground">{t('profilePhoto')}</label>
                                <div className="flex flex-wrap items-center gap-3">
                                    <label htmlFor="member-avatar" className="inline-flex cursor-pointer items-center gap-2 border border-input rounded-design-control px-4 py-2 text-sm font-medium text-secondary-foreground hover:bg-accent">
                                        <Camera className="w-4 h-4" /> {t('choosePhoto')}
                                    </label>
                                    <input id="member-avatar" type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoSelection} className="hidden" />
                                    {avatarFile && (
                                        <button type="button" onClick={() => { setAvatarFile(null); setAvatarPreview(null) }} className="text-sm text-error hover:underline">{t('discardNewPhoto')}</button>
                                    )}
                                </div>
                                <p className="text-xs text-muted-foreground">{t('photoInfo')}</p>
                            </div>
                        </div>
                        {/* Basic Info */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('legalFirstName')}</label>
                                <input
                                    type="text"
                                    required
                                    value={formData.first_name}
                                    onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                                    className="w-full px-5 py-3.5 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-secondary-foreground outline-none transition-all"
                                    placeholder={t('jane')}
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('legalLastName')}</label>
                                <input
                                    type="text"
                                    required
                                    value={formData.last_name}
                                    onChange={(e) => setFormData({ ...formData, last_name: e.target.value })}
                                    className="w-full px-5 py-3.5 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-secondary-foreground outline-none transition-all"
                                    placeholder={t('smith')}
                                />
                            </div>
                        </div>

                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('officialEmailAddress')}</label>
                            <input
                                type="email"
                                required
                                disabled={!!selectedUser}
                                value={formData.email}
                                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                className="w-full px-5 py-3.5 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-secondary-foreground outline-none transition-all disabled:opacity-50"
                                placeholder="jane.smith@example.com"
                            />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('systemRole')}</label>
                                <select
                                    value={formData.role}
                                    onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                                    className="w-full px-5 py-3.5 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-secondary-foreground outline-none transition-all appearance-none"
                                >
                                    {selectedUser && <option value="student">{t('student')}</option>}
                                    <option value="teacher">{t('instructor')}</option>
                                    <option value="parent">{t('parent')}</option>
                                    <option value="admin">{t('administrator')}</option>
                                </select>
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('accountStatus')}</label>
                                <div
                                    onClick={() => setFormData({ ...formData, is_active: !formData.is_active })}
                                    className={`flex items-center justify-between px-5 py-3.5 rounded-design-group border-2 transition-all cursor-pointer ${formData.is_active ? 'bg-success-soft border-success/30' : 'bg-error-soft border-error/30'
                                        }`}
                                >
                                    <span className={`text-sm font-black uppercase tracking-widest ${formData.is_active ? 'text-success' : 'text-error'}`}>
                                        {formData.is_active ? t('authorized') : t('suspended')}
                                    </span>
                                    <div className={`w-10 h-6 rounded-full p-1 transition-colors ${formData.is_active ? 'bg-green-500' : 'bg-red-400'}`}>
                                        <div className={`w-4 h-4 bg-card rounded-full transition-transform ${formData.is_active ? 'translate-x-4' : 'translate-x-0'}`} />
                                    </div>
                                </div>
                            </div>
                        </div>

                        {!selectedUser && (
                            <p className="text-sm text-muted-foreground">{t('studentAccountsFromRoster')}</p>
                        )}

                        {/* Student Fields */}
                        {formData.role === 'student' && (
                            <div className="p-8 bg-success-soft/50 rounded-design-panel border border-success/30 space-y-6 animate-in slide-in-from-top-2">
                                <h3 className="text-xs font-black text-success uppercase tracking-[0.2em] flex items-center gap-2">
                                    <UserCog className="w-4 h-4" />
                                    {t('studentConfiguration')}
                                </h3>

                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('primaryInstrument')}</label>
                                    <select
                                        value={formData.instrument}
                                        onChange={(e) => setFormData({ ...formData, instrument: e.target.value })}
                                        className="w-full px-5 py-3.5 bg-card border-transparent focus:border-green-400 border-2 rounded-design-group font-bold text-secondary-foreground outline-none transition-all appearance-none"
                                    >
                                        <option value="">{t('selectInstrument')}</option>
                                        {allInstruments.map(inst => (
                                            <option key={inst} value={inst}>{inst}</option>
                                        ))}
                                    </select>
                                </div>

                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('bandAffiliations')}</label>
                                    <div className="w-full bg-card border-border focus-within:border-green-400 border-2 rounded-design-group overflow-hidden min-h-[120px] max-h-[200px] overflow-y-auto custom-scrollbar transition-all">
                                        {bands.length > 0 ? (
                                            bands.map(b => {
                                                const isSelected = formData.band_ids.includes(b.id)
                                                return (
                                                    <div
                                                        key={b.id}
                                                        onClick={() => {
                                                            const newIds = isSelected
                                                                ? formData.band_ids.filter(id => id !== b.id)
                                                                : [...formData.band_ids, b.id]
                                                            setFormData({ ...formData, band_ids: newIds })
                                                        }}
                                                        className={`px-5 py-3 text-sm font-bold cursor-pointer transition-all border-b border-border last:border-0 flex items-center justify-between group ${isSelected ? 'bg-primary/5 text-primary-text' : 'text-secondary-foreground hover:bg-accent'
                                                            }`}
                                                    >
                                                        <span>{b.name}</span>
                                                        <div className={`w-5 h-5 rounded-design-control border-2 flex items-center justify-center transition-all ${isSelected
                                                                ? 'bg-primary border-primary scale-110'
                                                                : 'border-border group-hover:border-primary/30'
                                                            }`}>
                                                            {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-white" />}
                                                        </div>
                                                    </div>
                                                )
                                            })
                                        ) : (
                                            <div className="px-5 py-8 text-center text-muted-foreground text-xs font-medium italic">
                                                {t('noBandsAvailableInTheStudioSystem')}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">{t('legalGuardianParent')}</label>
                                    <select
                                        value={formData.family_id}
                                        onChange={(e) => setFormData({ ...formData, family_id: e.target.value })}
                                        className="w-full px-5 py-3.5 bg-card border-transparent focus:border-green-400 border-2 rounded-design-group font-bold text-secondary-foreground outline-none transition-all appearance-none"
                                    >
                                        <option value="">{t('noLinkedGuardian')}</option>
                                        {parentOptions.map((p: any) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
                                    </select>
                                </div>
                            </div>
                        )}

                        {/* Teacher Fields */}
                        {formData.role === 'teacher' && (
                            <div className="p-8 bg-information-soft/50 rounded-design-panel border border-information/30 space-y-6 animate-in slide-in-from-top-2">
                                <h3 className="text-xs font-black text-information uppercase tracking-[0.2em] flex items-center gap-2">
                                    <Sparkles className="w-4 h-4" />
                                    {t('instructorCredentials')}
                                </h3>

                                <div className="flex flex-wrap gap-2">
                                    {formData.specialties.map(spec => (
                                        <span key={spec} className="px-4 py-2 bg-card border border-information/30 shadow-design text-information rounded-design-control text-[10px] font-black uppercase tracking-widest flex items-center gap-2 hover:bg-information-soft transition-colors">
                                            {spec}
                                            <button
                                                type="button"
                                                onClick={() => setFormData({ ...formData, specialties: formData.specialties.filter(s => s !== spec) })}
                                                className="hover:text-error transition-colors"
                                            >
                                                <X className="w-3.5 h-3.5" />
                                            </button>
                                        </span>
                                    ))}
                                </div>

                                <div className="flex gap-3">
                                    <input
                                        type="text"
                                        value={newSpecialty}
                                        onChange={(e) => setNewSpecialty(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault()
                                                const trimmed = newSpecialty.trim()
                                                if (!trimmed) return
                                                const formatted = trimmed.replace(/\w\S*/g, txt => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase())
                                                if (!formData.specialties.includes(formatted)) {
                                                    setFormData({ ...formData, specialties: [...formData.specialties, formatted] })
                                                    setNewSpecialty('')
                                                }
                                            }
                                        }}
                                        placeholder={t('addExpertiseEGNeoSoulRhythm')}
                                        className="flex-1 px-5 py-3.5 bg-card border-transparent focus:border-blue-400 border-2 rounded-design-group font-bold text-sm text-secondary-foreground outline-none transition-all shadow-design"
                                    />
                                    <Button
                                        type="button"
                                        onClick={() => {
                                            const trimmed = newSpecialty.trim()
                                            if (!trimmed) return
                                            const formatted = trimmed.replace(/\w\S*/g, txt => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase())
                                            if (!formData.specialties.includes(formatted)) {
                                                setFormData({ ...formData, specialties: [...formData.specialties, formatted] })
                                                setNewSpecialty('')
                                            }
                                        }}
                                    >
                                        {t('add')}
                                    </Button>
                                </div>
                            </div>
                        )}

                    </form>
                </DialogContent>
                <DialogFooter>
                    <Button
                        variant="ghost"
                        onClick={() => setIsUserModalOpen(false)}
                        className="flex-1"
                    >
                        {t('cancel')}
                    </Button>
                    <Button
                        type="submit"
                        form="user-onboarding-form"
                        disabled={isSubmitting}
                        className="flex-[2] gap-2 active:scale-95 transition-transform"
                    >
                        {isSubmitting ? (
                            <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                {t('synchronizing')}
                            </>
                        ) : (
                            selectedUser ? t('saveMember') : t('createMember')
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
