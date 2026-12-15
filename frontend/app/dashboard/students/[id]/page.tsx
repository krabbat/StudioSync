'use client'

import { BackButton } from '@/components/ui/back-navigation'
import PrivateImage from '@/components/PrivateImage'
import { useTranslations, useLocale } from 'next-intl'
import { useDashboardSubsection } from '@/contexts/DashboardLocationContext'
import { useEffect, useState, use } from 'react'
import { useRouter } from 'next/navigation'
import { Dialog, DialogPanel, DialogTitle, DialogBackdrop } from '@headlessui/react'
import {
    User, Mail, Phone, Music,
    Calendar, Edit, Trash2, Clock, GraduationCap,
    CheckCircle2, AlertCircle, MapPin, Save, X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import api from '@/services/api'
import { toast } from 'react-hot-toast'
import { formatPhoneNumber, proxyFileUrl } from '@/lib/utils'
import { useUser } from '@/contexts/UserContext'
import StudentCommunicationPanel from '@/components/StudentCommunicationPanel'
import FamilyAssignment from '@/components/FamilyAssignment'

export default function StudentProfilePage({ params: paramsPromise }: { params: Promise<{ id: string }> }) {
    const tr = useTranslations('StudentProfile')
    const locale = useLocale()
    const { currentUser } = useUser()
    const params = use(paramsPromise)
    const studentId = params.id
    const router = useRouter()
    const [student, setStudent] = useState<any>(null)
    const [loading, setLoading] = useState(true)
    const [photoOpen, setPhotoOpen] = useState(false)
    const alumniT = useTranslations('AlumniImport')
    const [editingTotal, setEditingTotal] = useState(false)
    const [totalDraft, setTotalDraft] = useState('')
    const [savingTotal, setSavingTotal] = useState(false)
    const [newPassword, setNewPassword] = useState('')
    const [loginEmail,setLoginEmail]=useState('')
    const [manualLoginEmail, setManualLoginEmail] = useState(false)
    const accessT=useTranslations('FamilyAccess')
    const guardianT = useTranslations('StudentAdd')
    const [confirmNewPassword, setConfirmNewPassword] = useState('')
    const [passwordSaving, setPasswordSaving] = useState(false)
    const [editingLogin, setEditingLogin] = useState<'password' | 'email' | null>(null)
    const [profileTab, setProfileTab] = useState<'profile' | 'communication' | 'family'>('profile')
    useDashboardSubsection(profileTab === 'communication' ? tr('communicationTab') : profileTab === 'family' ? accessT('family') : tr('profileAccess'))

    useEffect(() => {
        const fetchStudent = async () => {
            try {
                const response = await api.get(`/students/${studentId}/`)
                setStudent(response.data)
                const choices: {email: string; available: boolean}[] = response.data.login_email_choices || []
                const available = choices.filter(choice => choice.available)
                setLoginEmail(response.data.login_email || available[0]?.email || "")
                setManualLoginEmail(!available.length || (!!response.data.login_email && !available.some(choice => choice.email === response.data.login_email)))
            } catch (error) {
                console.error('Failed to load student:', error)
                toast.error(tr('loadFailed'))
                router.push('/dashboard/students')
            } finally {
                setLoading(false)
            }
        }
        if (studentId) fetchStudent()
    }, [studentId, router])

    const saveLessonTotal = async () => {
        const total = Number(totalDraft)
        if (!totalDraft.trim() || !Number.isInteger(total) || total < 0 || total > 999999) {
            toast.error(tr('invalidLessonTotal'))
            return
        }
        setSavingTotal(true)
        try {
            const { data } = await api.post(`/students/${studentId}/lesson-history/`, { shared_lessons_total: total })
            setStudent((previous: any) => previous ? { ...previous, ...data } : previous)
            setEditingTotal(false)
            toast.success(tr('lessonTotalSaved'))
        } catch {
            toast.error(tr('lessonTotalSaveFailed'))
        } finally {
            setSavingTotal(false)
        }
    }

    const resetLoginDraft = () => {
        const choices: {email: string; available: boolean}[] = student?.login_email_choices || []
        const available = choices.filter(choice => choice.available)
        const current = student?.login_email || available[0]?.email || ''
        setLoginEmail(current)
        setManualLoginEmail(!available.some(choice => choice.email === current))
        setNewPassword('')
        setConfirmNewPassword('')
    }

    const saveLoginEmail = async () => {
        if (!loginEmail.trim() || passwordSaving) return
        setPasswordSaving(true)
        try {
            const {data} = await api.post(`/students/${studentId}/set-login-email/`, {login_email: loginEmail})
            setStudent(data)
            setLoginEmail(data.login_email)
            setEditingLogin(null)
            toast.success(tr('loginEmailSaved'))
        } catch (error: any) {
            toast.error(error?.response?.data?.code === 'email_unavailable'
                ? accessT('loginEmailInUse') : tr('loginEmailSaveFailed'))
        } finally {
            setPasswordSaving(false)
        }
    }

    const saveLoginPassword = async () => {
        if (!newPassword || newPassword !== confirmNewPassword) {
            toast.error(tr('passwordMismatch'))
            return
        }
        setPasswordSaving(true)
        try {
            await api.post(`/students/${studentId}/set-password/`, {
                login_email: loginEmail,
                password: newPassword,
                confirm_password: confirmNewPassword
            })
            setNewPassword('')
            setConfirmNewPassword('')
            setEditingLogin(null)
            setStudent((previous: any) => previous ? { ...previous, login_enabled: true, login_email:loginEmail,
                login_email_choices: [
                    ...(previous.login_email_choices || []).filter((choice: {email: string}) => choice.email.toLowerCase() !== loginEmail.toLowerCase()),
                    {email: loginEmail, available: true},
                ],
            } : previous)
            toast.success(tr('passwordSaved'))
        } catch (error: any) {
            const message = (error?.response?.data?.code === 'email_unavailable' ? accessT('loginEmailInUse') : '') || error?.response?.data?.password?.[0] ||
                error?.response?.data?.confirm_password?.[0] ||
                error?.response?.data?.detail || tr('passwordSaveFailed')
            toast.error(message)
        } finally {
            setPasswordSaving(false)
        }
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-muted/30">
                <div className="flex flex-col items-center gap-6">
                    <div className="relative">
                        <div className="w-16 h-16 border-4 border-primary/10 border-t-primary rounded-full animate-spin" />
                        <div className="absolute inset-0 flex items-center justify-center">
                            <User className="w-6 h-6 text-primary-text animate-pulse" />
                        </div>
                    </div>
                    <div className="space-y-1 text-center">
                        <p className="text-design-10 font-black text-muted-foreground uppercase tracking-[0.3em]">{tr('profileAccess')}</p>
                        <p className="text-sm font-bold text-foreground">{tr('gatheringTheStudentDetails')}</p>
                    </div>
                </div>
            </div>
        )
    }

    if (!student) return null

    const firstName = student.first_name || student.user?.first_name || (student.name ? student.name.split(' ')[0] : tr('member'))
    const lastName = student.last_name || student.user?.last_name || (student.name ? student.name.split(' ').slice(1).join(' ') : '')
    const email = student.email || student.user?.email || tr('notProvided')
    const phone = student.phone || student.user?.phone || ''
    const fullName = `${firstName} ${lastName}`.trim()
    const instruments = student.instruments || (student.instrument ? [student.instrument] : [])
    const nextLesson = student.next_lesson ? new Date(student.next_lesson) : null
    const photoUrl = proxyFileUrl(student.avatar || student.user?.avatar)


    return (
        <div className="min-h-full p-design-4 md:p-design-6">
            <Dialog open={photoOpen && Boolean(photoUrl)} onClose={setPhotoOpen} className="relative z-[100]">
                <DialogBackdrop transition className="fixed inset-0 bg-black/85 backdrop-blur-md duration-200 ease-out data-closed:opacity-0" />
                <div className="fixed inset-0 flex items-center justify-center p-3 sm:p-5">
                    <DialogPanel transition className="workspace-popup flex max-h-[calc(100dvh-1.5rem)] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-design-group bg-media-stage text-media-stage-text shadow-design-raised ring-1 ring-media-border/30 duration-200 ease-out data-closed:scale-95 data-closed:opacity-0 sm:max-h-[calc(100dvh-2.5rem)] sm:max-w-[calc(100vw-2.5rem)]">
                        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-media-border/30 px-4 py-2">
                            <DialogTitle className="min-w-0 truncate text-sm font-semibold">{fullName}</DialogTitle>
                            <button type="button" data-autofocus onClick={() => setPhotoOpen(false)} aria-label={tr('closePhoto')} title={tr('closePhoto')}
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-media-control text-media-control-text hover:bg-media-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-media-control-text">
                                <X className="h-6 w-6" />
                            </button>
                        </div>
                        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-2 sm:p-3">
                            {photoUrl && <PrivateImage src={photoUrl} alt={tr('studentPhoto', { name: fullName })}
                                className="block h-auto w-auto max-h-[calc(100dvh-7rem)] max-w-full object-contain" />}
                        </div>
                    </DialogPanel>
                </div>
            </Dialog>
            <div className="max-w-5xl mx-auto space-y-design-6">
                {/* Navigation & Actions */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                    <BackButton onClick={() => router.push('/dashboard/students')}>{tr('returnToStudentRoster')}</BackButton>
                    <div className="flex items-center gap-4">
                        <Button
                            variant="outline"
                            onClick={() => router.push(`/dashboard/students/${studentId}/edit`)}
                            className="h-12 rounded-design-group gap-3 font-bold px-8 border-border hover:border-primary hover:text-primary-text transition-all shadow-design"
                        >
                            <Edit className="w-4 h-4" />
                            {tr('updateProfile')}
                        </Button>
                    </div>
                </div>

                {/* Profile Header Card */}
                <div className="bg-card rounded-design-panel border border-border shadow-design-raised overflow-hidden group">
                    <div className="h-64 bg-muted relative overflow-hidden">

                        <div className="absolute bottom-6 left-10 md:left-12 p-2 bg-card rounded-design-panel shadow-design-raised transition-transform duration-500 group-hover:scale-105">
                            <div className="w-36 h-36 rounded-design-panel bg-muted flex items-center justify-center border-4 border-card overflow-hidden shadow-design-inset">
                                {student.avatar || student.user?.avatar ? (
                                    <button type="button" onClick={() => { if (photoUrl) setPhotoOpen(true) }} aria-haspopup="dialog" title={tr('openPhoto')} aria-label={tr('openPhoto')} className="w-full h-full cursor-zoom-in">
                                        <PrivateImage src={photoUrl || undefined} alt={tr('studentPhoto', { name: fullName })} className="w-full h-full object-cover" />
                                    </button>
                                ) : (
                                    <span className="text-4xl font-black text-muted-foreground uppercase tracking-tighter">
                                        {firstName[0]}{lastName[0]}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="p-design-6 sm:p-design-8 space-y-design-6">
                        <div className="flex flex-col md:flex-row md:items-end justify-between gap-design-6">
                            <div className="space-y-4">
                                <div className="flex items-center gap-4 flex-wrap">
                                    <h1 className="workspace-title">
                                        {fullName}
                                    </h1>
                                    {student.is_active ? (
                                        <div className="flex items-center gap-1.5 px-4 py-1.5 bg-success-soft text-success text-design-10 font-black uppercase tracking-widest rounded-full border border-success/30 shadow-design ">
                                            <div className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                                            {tr('activeMember')}
                                        </div>
                                    ) : (
                                        <span className="px-4 py-1.5 bg-muted text-muted-foreground text-design-10 font-black uppercase tracking-widest rounded-full border border-border">
                                            {tr('currentlyAway')}
                                        </span>
                                    )}
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    {instruments.length > 0 ? (
                                        instruments.map((inst: string, idx: number) => (
                                            <div key={idx} className="flex items-center gap-2 px-4 py-2 bg-information-soft text-information rounded-design-control border border-information/30 shadow-design">
                                                <Music className="w-4 h-4 text-information" />
                                                <span className="text-sm font-bold uppercase tracking-wider">{inst}</span>
                                            </div>
                                        ))
                                    ) : (
                                        <div className="flex items-center gap-2 px-4 py-2 bg-muted text-muted-foreground rounded-design-control border border-border">
                                            <Music className="w-4 h-4 text-muted-foreground" />
                                            <span className="text-sm font-bold uppercase tracking-wider">{tr('foundationScholar')}</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {currentUser?.role === 'admin' && (
                    <nav aria-label={tr('profileSections')} className="flex flex-wrap gap-2">
                        <button type="button" aria-pressed={profileTab === 'profile'}
                            className={profileTab === 'profile'
                                ? 'rounded-design-control bg-primary text-primary-foreground px-5 py-3 font-bold'
                                : 'rounded-design-control bg-card border border-border px-5 py-3 font-bold'}
                            onClick={() => setProfileTab('profile')}>{tr('profileTab')}</button>
                        <button type="button" aria-pressed={profileTab === 'communication'}
                            className={profileTab === 'communication'
                                ? 'rounded-design-control bg-primary text-primary-foreground px-5 py-3 font-bold'
                                : 'rounded-design-control bg-card border border-border px-5 py-3 font-bold'}
                            onClick={() => setProfileTab('communication')}>
                            <Mail className="w-4 h-4 inline mr-2" /> {tr('communicationTab')}
                        </button>
                        <button type="button" aria-pressed={profileTab === 'family'}
                            className={profileTab === 'family'
                                ? 'rounded-design-control bg-primary text-primary-foreground px-5 py-3 font-bold'
                                : 'rounded-design-control bg-card border border-border px-5 py-3 font-bold'}
                            onClick={() => setProfileTab('family')}>{accessT('family')}</button>
                    </nav>
                )}

                {profileTab === 'communication' && currentUser?.role === 'admin' ? (
                    <StudentCommunicationPanel studentId={studentId} />
                ) : profileTab === 'family' && currentUser?.role === 'admin' ? (
                    <FamilyAssignment studentId={studentId} familyId={student.family || null} onSaved={(family, family_name) => setStudent((old: any) => ({...old, family, family_name}))}/>
                ) : (
                <>
                {/* Detailed Info Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-design-6">
                    {/* Contact & Identity */}
                    <div className="lg:col-span-2 space-y-8">
                        <section className="workspace-panel p-design-6 sm:p-design-8 space-y-design-6">
                            <h2 className="text-xs font-black text-muted-foreground uppercase tracking-[0.3em] flex items-center gap-4">
                                <span className="w-10 h-10 bg-information-soft/50 rounded-design-group flex items-center justify-center text-information shadow-design">
                                    <User className="w-5 h-5" />
                                </span>
                                {tr('theEssentials')}
                            </h2>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-10">
                                <div className="space-y-2 group">
                                    <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest group-hover:text-primary-text transition-colors">{tr('reachOutAt')}</p>
                                    <div className="font-bold text-lg text-foreground flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center group-hover:bg-information-soft transition-colors">
                                            <Mail className="w-4 h-4 text-muted-foreground group-hover:text-information" />
                                        </div>
                                        {email}
                                    </div>
                                </div>
                                <div className="space-y-2 group">
                                    <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest group-hover:text-primary-text transition-colors">{tr('callOrText')}</p>
                                    <div className="font-bold text-lg text-foreground flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center group-hover:bg-information-soft transition-colors">
                                            <Phone className="w-4 h-4 text-muted-foreground group-hover:text-information" />
                                        </div>
                                        {formatPhoneNumber(phone) || tr('notProvided')}
                                    </div>
                                </div>
                                <div className="space-y-2 group">
                                    <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest group-hover:text-primary-text transition-colors">{tr('celebrationDay')}</p>
                                    <div className="font-bold text-lg text-foreground flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center group-hover:bg-information-soft transition-colors">
                                            <Calendar className="w-4 h-4 text-muted-foreground group-hover:text-information" />
                                        </div>
                                        {student.birth_date ? new Date(`${student.birth_date}T00:00:00`).toLocaleDateString(locale, locale.startsWith('de') ? { day: '2-digit', month: '2-digit', year: 'numeric' } : { year: 'numeric', month: 'long', day: 'numeric' }) : tr('notProvided')}
                                    </div>
                                </div>
                                <div className="space-y-2 group">
                                    <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('assignedTeacher')}</p>
                                    <div className="font-bold text-lg text-foreground flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center">
                                            <GraduationCap className="w-4 h-4 text-muted-foreground" />
                                        </div>
                                        {student.teacher?.name || tr('notProvided')}
                                    </div>
                                </div>
                            </div>
                        </section>

                        {student.alumni_history && <section className="workspace-panel p-design-6 space-y-3">
                            <h2 className="text-sm font-bold text-foreground">{alumniT('history')}</h2>
                            <div className="grid grid-cols-3 gap-3 text-sm">
                                <div><p className="text-muted-foreground">{alumniT('first')}</p><strong>{new Date(student.alumni_history.first_date+'T00:00:00').toLocaleDateString(locale)}</strong></div>
                                <div><p className="text-muted-foreground">{alumniT('last')}</p><strong>{new Date(student.alumni_history.last_date+'T00:00:00').toLocaleDateString(locale)}</strong></div>
                                <div><p className="text-muted-foreground">{alumniT('count')}</p><strong>{student.alumni_history.lesson_count}</strong></div>
                            </div>
                            {student.has_teaching_contract && <p className="text-xs text-muted-foreground">{alumniT('separateHistory')}</p>}
                        </section>}
                        {/* Student address / home-lesson destination */}
                        <section className="workspace-panel p-design-6 space-y-design-4">
                            <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground">{tr('teachingAddress')}</h2>
                            <p className="text-lg font-bold text-foreground">
                                {student.address_line1 || tr('notProvided')}
                            </p>
                            <p className="text-secondary-foreground">{[student.postal_code, student.city].filter(Boolean).join(' ') || tr('notProvided')}</p>
                        </section>

                        {currentUser?.role === 'admin' && (
                            <section className="workspace-panel p-design-6 space-y-design-4">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground">{tr('studentLogin')}</h2>
                                        <p className="text-sm text-secondary-foreground">
                                            {student.login_enabled ? tr('loginReady') : tr('loginNotReady')}
                                        </p>
                                        {student.login_enabled && student.login_email && <p className="text-sm break-all">{student.login_email}</p>}
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        {student.login_enabled && <Button type="button" variant="outline" disabled={passwordSaving} onClick={() => {
                                            resetLoginDraft()
                                            setEditingLogin(editingLogin === 'email' ? null : 'email')
                                        }}>{tr('changeLoginEmail')}</Button>}
                                        <Button type="button" variant="outline" disabled={passwordSaving} onClick={() => {
                                            resetLoginDraft()
                                            setEditingLogin(editingLogin === 'password' ? null : 'password')
                                        }}>
                                            {tr('setPassword')}
                                        </Button>
                                    </div>
                                </div>
                                {editingLogin && (
                                    <div className="space-y-3">
                                        {editingLogin === 'password' && <p className="text-xs text-muted-foreground">{tr('loginPasswordInfo')}</p>}
                                        <label className="block text-sm">{accessT('loginEmail')}
                                            {!!student.login_email_choices?.length && <select className="w-full px-4 py-3 border rounded-design-control bg-background text-foreground"
                                                value={manualLoginEmail ? '__manual__' : loginEmail}
                                                onChange={e => {
                                                    const manual = e.target.value === '__manual__'
                                                    setManualLoginEmail(manual)
                                                    setLoginEmail(manual ? '' : e.target.value)
                                                }}>
                                                {(student.login_email_choices as {email: string; available: boolean}[]).map(choice =>
                                                    <option key={choice.email} value={choice.email} disabled={!choice.available}>{choice.email}{!choice.available ? ' · ' + accessT('loginEmailInUse') : ''}</option>)}
                                                <option value="__manual__">{accessT('otherLoginEmail')}</option>
                                            </select>}
                                            {(manualLoginEmail || !student.login_email_choices?.length) && <input type="text" inputMode="email" aria-label={accessT('loginEmail')} className="w-full px-4 py-3 border rounded-design-control" value={loginEmail} onChange={e=>setLoginEmail(e.target.value)}/>}
                                        </label>
                                        {editingLogin === 'password' && <>
                                        <input type="password" autoComplete="new-password"
                                            aria-label={tr('newPassword')} placeholder={tr('newPassword')}
                                            value={newPassword} onChange={e => setNewPassword(e.target.value)}
                                            className="w-full px-4 py-3 border rounded-design-control" />
                                        <input type="password" autoComplete="new-password"
                                            aria-label={tr('confirmPassword')} placeholder={tr('confirmPassword')}
                                            value={confirmNewPassword} onChange={e => setConfirmNewPassword(e.target.value)}
                                            className="w-full px-4 py-3 border rounded-design-control" />
                                        <Button type="button" disabled={passwordSaving || !loginEmail.trim()} onClick={saveLoginPassword}>
                                            {passwordSaving ? tr('passwordSaving') : tr('savePassword')}
                                        </Button>
                                        </>}
                                        {editingLogin === 'email' && <Button type="button"
                                            disabled={passwordSaving || !loginEmail.trim() || loginEmail === student.login_email}
                                            onClick={saveLoginEmail}>
                                            {passwordSaving ? tr('passwordSaving') : tr('saveLoginEmail')}
                                        </Button>}
                                    </div>
                                )}
                            </section>
                        )}

                        {/* Emergency Contact */}
                        {(student.emergency_contact_name || student.emergency_contact_phone || student.additional_guardians?.length > 0) && (
                            <section className="workspace-panel p-design-6 sm:p-design-8 space-y-design-6">
                                <div className="flex items-center justify-between">
                                    <h2 className="text-xs font-black text-warning uppercase tracking-[0.3em] flex items-center gap-4">
                                        <span className="w-10 h-10 bg-card rounded-design-group flex items-center justify-center text-warning shadow-design">
                                            <AlertCircle className="w-5 h-5" />
                                        </span>
                                        {tr('familySafety')}
                                    </h2>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
                                    <div className="space-y-2">
                                        <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('primaryGuardian')}</p>
                                        <p className="text-xl font-black text-foreground">{student.emergency_contact_name || tr('notProvided')}</p>
                                    </div>
                                    <div className="space-y-2">
                                        <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('emergencyLine')}</p>
                                        <p className="text-xl font-black text-foreground">{formatPhoneNumber(student.emergency_contact_phone) || tr('notProvided')}</p>
                                    </div>
                                </div>
                                {(student.additional_guardians || []).map((guardian: {first_name: string; last_name: string; phone: string; email?: string}, i: number) => (
                                    <div key={i} className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-warning/30 pt-4">
                                        <div><p className="text-sm text-warning">{guardianT('contactNumber', { number: i + 2 })}</p><p className="font-semibold">{guardian.first_name} {guardian.last_name}</p></div>
                                        <div><p>{formatPhoneNumber(guardian.phone)}</p>{guardian.email && <p className="break-all">{guardian.email}</p>}</div>
                                    </div>
                                ))}
                            </section>
                        )}
                    </div>

                    {/* Sidebar / Stats */}
                    <div className="space-y-8">
                        <section className="workspace-panel p-design-6 sm:p-design-8 space-y-design-6 overflow-hidden relative">

                            <h2 className="text-design-10 font-black text-muted-foreground uppercase tracking-[0.3em] relative z-10">{tr('studioJourney')}</h2>
                            <div className="space-y-8 relative z-10">
                                <div className="space-y-2">
                                    <span className="text-muted-foreground text-design-10 font-black uppercase tracking-widest">{tr('partOfTheFamilySince')}</span>
                                    <p className="text-xl font-black">{student.contract_start_date
                                        ? new Date(`${student.contract_start_date}T00:00:00`).toLocaleDateString(locale, locale.startsWith('de') ? { day: '2-digit', month: '2-digit', year: 'numeric' } : { year: 'numeric', month: 'long', day: 'numeric' })
                                        : tr('notProvided')}</p>
                                </div>
                                <div className="space-y-2">
                                    <div className="flex items-center gap-3">
                                        <span className="text-muted-foreground text-design-10 font-black uppercase tracking-widest">{tr('lessonTotal')}</span>
                                        {currentUser?.role === 'admin' && student.has_teaching_contract && !editingTotal && (
                                            <button type="button" onClick={() => { setTotalDraft(String(student.shared_lessons_total ?? 0)); setEditingTotal(true) }}
                                                aria-label={tr('editLessonTotal')} title={tr('editLessonTotal')} className="text-muted-foreground hover:text-foreground">
                                                <Edit className="w-4 h-4" />
                                            </button>
                                        )}
                                    </div>
                                    {editingTotal ? (
                                        <div className="flex flex-wrap items-center gap-2">
                                            <input type="number" min={0} max={999999} step={1} inputMode="numeric" value={totalDraft}
                                                onChange={e => setTotalDraft(e.target.value)} aria-label={tr('lessonTotal')}
                                                className="workspace-control w-24 flex-1" />
                                            <button type="button" onClick={saveLessonTotal} disabled={savingTotal} aria-label={tr('saveLessonTotal')} title={tr('saveLessonTotal')} className="p-2 rounded-lg bg-primary text-primary-foreground disabled:opacity-60"><Save className="w-5 h-5" /></button>
                                            <button type="button" onClick={() => setEditingTotal(false)} disabled={savingTotal} aria-label={tr('cancelEnrollment')} title={tr('cancelEnrollment')} className="p-2 rounded-design-control bg-muted text-muted-foreground disabled:opacity-60"><X className="w-5 h-5" /></button>
                                        </div>
                                    ) : (
                                        <div className="flex items-baseline gap-2">
                                            <span className="text-4xl font-black text-primary-text">{student.shared_lessons_total ?? '–'}</span>
                                        </div>
                                    )}
                                </div>
                                <div className="pt-design-6 border-t border-border space-y-design-4">
                                    <div className="flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-design-control bg-primary/20 flex items-center justify-center text-primary-text">
                                            <Clock className="w-4 h-4" />
                                        </div>
                                        <span className="text-design-10 font-black text-muted-foreground uppercase tracking-[0.2em]">{tr('upcomingLesson')}</span>
                                    </div>
                                    <div className="bg-muted p-design-4 rounded-design-group border border-border">
                                        {nextLesson ? (
                                            <>
                                                <p className="font-semibold text-sm text-muted-foreground">{nextLesson.toLocaleDateString(locale, {weekday:'long', timeZone:'Europe/Berlin'})}</p>
                                                <p className="font-black text-lg whitespace-nowrap tabular-nums">{nextLesson.toLocaleDateString(locale, {day:'2-digit', month:'2-digit', year:'numeric', timeZone:'Europe/Berlin'})}</p>
                                                <p className="text-primary-text text-sm font-bold">{tr('lessonTime', {time: nextLesson.toLocaleTimeString(locale, {hour:'2-digit', minute:'2-digit', timeZone:'Europe/Berlin'})})}</p>
                                            </>
                                        ) : <p className="font-black text-lg">{tr('noUpcomingLesson')}</p>}
                                    </div>
                                </div>
                            </div>
                        </section>
                    </div>
                </div>
                </>
                )}
            </div>
        </div>
    )
}
