'use client'

import PrivateImage from '@/components/PrivateImage'
import { useEffect, useState, type FormEvent, type ChangeEvent } from 'react'
import { useTranslations } from 'next-intl'
import { useDashboardSubsection } from '@/contexts/DashboardLocationContext'
import { UserRound, Camera, KeyRound } from 'lucide-react'
import { BackButton } from '@/components/ui/back-navigation'
import StudentSelfOverview, { type SelfStudent } from '@/components/StudentSelfOverview'
import { toast } from 'react-hot-toast'
import { useUser, type User } from '@/contexts/UserContext'
import api from '@/services/api'
import ImageCropper from '@/components/ImageCropper'
import { proxyFileUrl } from '@/lib/utils'
import StudentPersonalFields, { emptyStudentPersonal, type StudentPersonalData } from '@/components/StudentPersonalFields'
import TeachingContractCard from '@/components/TeachingContractCard'
import StudentAccountTabs, { type AccountSection } from '@/components/StudentAccountTabs'
import StudentLessonAccountCard from '@/components/StudentLessonAccountCard'
import StudentSelfBillingCard from '@/components/StudentSelfBillingCard'

type Personal = StudentPersonalData

function userFields(user: User | null): Personal {
    return {
        ...emptyStudentPersonal,
        first_name: user?.first_name || '',
        last_name: user?.last_name || '',
        email: user?.email || '',
        phone: user?.phone || '',
    }
}

export default function MyAccountPage() {
    const t = useTranslations('MyAccount')
    const { currentUser, setCurrentUser } = useUser()
    const [section, setSection] = useState<AccountSection>('personal')
    const [editing, setEditing] = useState(false)
    const [student, setStudent] = useState<SelfStudent | null>(null)
    const [refresh, setRefresh] = useState(0)
    useDashboardSubsection(editing ? t(section === 'security' ? 'securityTab' : section === 'communication' ? 'title' : section) : '')
    const [personal, setPersonal] = useState<Personal>(() => userFields(currentUser))
    const [studentId, setStudentId] = useState('')
    const [ready, setReady] = useState(false)
    const [fetchError, setFetchError] = useState(false)
    const [busy, setBusy] = useState(false)
    const [photoBusy, setPhotoBusy] = useState(false)
    const [passwordBusy, setPasswordBusy] = useState(false)
    const [cropImage, setCropImage] = useState<string | null>(null)
    useEffect(() => {
        if (currentUser?.role !== 'student' || !currentUser.id) return
        let alive = true
        setReady(false)
        setFetchError(false)
        // auth/me omits student_profile; fetch the complete account first.
        api.get('/core/users/me/').then(async response => {
            const me = response.data
            const id = me.student_profile?.id
            if (!id) throw new Error('Student profile missing')
            const result = await api.get('/students/' + encodeURIComponent(id) + '/')
            if (!alive) return
            const student = result.data
            setStudentId(id)
            setStudent(student)
            setCurrentUser(me)
            setPersonal({
                ...userFields(me),
                birth_date: student.birth_date || '',
                address_line1: student.address_line1 || '',
                postal_code: student.postal_code || '',
                city: student.city || '',
                email: student.email || '',
                emergency_contact_name: student.emergency_contact_name || '',
                emergency_contact_first_name: student.emergency_contact_first_name || '',
                emergency_contact_last_name: student.emergency_contact_last_name || '',
                emergency_contact_phone: student.emergency_contact_phone || '',
            })
            setReady(true)
        }).catch(() => { if (alive) setFetchError(true) })
        return () => { alive = false }
    }, [currentUser?.id, currentUser?.role, setCurrentUser, refresh])

    async function savePersonal(e: FormEvent<HTMLFormElement>) {
        e.preventDefault()
        if (!studentId) return
        setBusy(true)
        try {
            await api.patch('/students/' + encodeURIComponent(studentId) + '/', {
                first_name: personal.first_name,
                last_name: personal.last_name,
                email: personal.email,
                phone: personal.phone,
                birth_date: personal.birth_date || null,
                address_line1: personal.address_line1,
                postal_code: personal.postal_code,
                city: personal.city,
                emergency_contact_first_name: personal.emergency_contact_first_name,
                emergency_contact_last_name: personal.emergency_contact_last_name,
                emergency_contact_phone: personal.emergency_contact_phone,
            })
            toast.success(t('saved'))
            closeEditor()
        } catch (error: any) {
            const message = error.response?.data?.email?.[0] || error.response?.data?.detail || t('saveFailed')
            toast.error(String(message))
        } finally {
            setBusy(false)
        }
    }

    function choosePhoto(e: ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
            toast.error(t('invalidPhoto'))
            return
        }
        const reader = new FileReader()
        reader.onload = () => setCropImage(reader.result as string)
        reader.readAsDataURL(file)
    }

    async function savePhoto(blob: Blob) {
        setCropImage(null)
        setPhotoBusy(true)
        try {
            const data = new FormData()
            data.append('avatar', blob, 'avatar.jpg')
            const r = await api.patch('/core/users/me/', data)
            if (r.data.avatar) r.data.avatar += (r.data.avatar.includes('?') ? '&' : '?') + 't=' + Date.now()
            setCurrentUser(r.data)
            toast.success(t('photoSaved'))
        } catch { toast.error(t('photoFailed')) }
        finally { setPhotoBusy(false) }
    }

    async function removePhoto() {
        setPhotoBusy(true)
        try {
            await api.post('/core/users/remove_avatar/')
            const r = await api.get('/core/users/me/')
            setCurrentUser(r.data)
            toast.success(t('photoRemoved'))
        } catch { toast.error(t('photoFailed')) }
        finally { setPhotoBusy(false) }
    }

    async function savePassword(e: FormEvent<HTMLFormElement>) {
        e.preventDefault()
        const form = e.currentTarget
        const data = new FormData(form)
        const current_password = String(data.get('current_password') || '')
        const new_password = String(data.get('new_password') || '')
        if (new_password !== data.get('confirm_password')) { toast.error(t('passwordMismatch')); return }
        setPasswordBusy(true)
        try {
            await api.post('/core/users/change_password/', { current_password, new_password })
            form.reset()
            toast.success(t('passwordSaved'))
        } catch { toast.error(t('passwordFailed')) }
        finally { setPasswordBusy(false) }
    }

    function closeEditor() {
        setReady(false)
        setEditing(false)
        setRefresh(n => n + 1)
    }
    function openEditor(next: AccountSection = 'personal') {
        setSection(next)
        setEditing(true)
    }
    if (!currentUser || currentUser.role !== 'student') return <p className="p-6">{t('studentOnly')}</p>
    if (fetchError) return <p className="p-6 text-error" role="alert">{t('detailError')}</p>
    if (!ready || !student || !studentId) return <p className="p-6 text-muted-foreground" role="status">{t('loading')}</p>
    if (!editing) return <StudentSelfOverview student={student} account={currentUser} onEdit={() => openEditor()} onSecurity={() => openEditor('security')} />
    const photo = proxyFileUrl(currentUser.avatar || null)
    const inputClass = 'block w-full min-w-0 px-4 py-3 bg-card border border-input rounded-design-control text-card-foreground outline-none focus:border-primary'
    const instruments = student.instruments?.length ? student.instruments : student.instrument ? [student.instrument] : []
    return (
        <div className="min-h-full p-3 sm:p-6">
            <div className="w-full min-w-0 max-w-6xl mx-auto space-y-8">
                <header className="space-y-2">
                    <BackButton className="mb-4" onClick={closeEditor} disabled={busy || photoBusy || passwordBusy} />
                    <h1 className="workspace-title">{t('editTitle')}</h1>
                    <p className="text-muted-foreground font-medium">{t('description')}</p>
                </header>
                <StudentAccountTabs singleRow section={section} onChange={setSection} allowed={['personal','contract','lessons','billing','security']} />
                {section === 'personal' ? (
                    <div className="bg-card text-card-foreground rounded-design-control shadow-design border border-border p-3 sm:p-8">
                        <form onSubmit={savePersonal} className="space-y-8">
                            <StudentPersonalFields referenceForm value={personal} onChange={patch => setPersonal(prev => ({ ...prev, ...patch }))} profilePhoto={
                                <div className="flex flex-wrap items-center gap-5">
                                    <div className="h-20 w-20 overflow-hidden rounded-design-group border border-border bg-muted flex items-center justify-center">
                                        {photo ? <PrivateImage src={photo} alt={t('photo')} className="w-full h-full object-cover" /> : <UserRound className="h-9 w-9 text-muted-foreground" />}
                                    </div>
                                    <div className="space-y-2">
                                        <label htmlFor="account-photo" className="inline-flex cursor-pointer items-center gap-2 rounded-design-control border border-input px-4 py-2 font-medium text-secondary-foreground"><Camera className="w-4 h-4" />{t('changePhoto')}</label>
                                        <input id="account-photo" type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={photoBusy} onChange={choosePhoto} />
                                        {photo && <button type="button" disabled={photoBusy} onClick={removePhoto} className="block text-sm text-muted-foreground underline">{t('removePhoto')}</button>}
                                    </div>
                                </div>
                            } />
                            <section className="rounded-design-control border border-border bg-muted p-6 space-y-4">
                                <h2 className="text-lg font-bold text-foreground">{t('instruments')}</h2>
                                <div className="flex flex-wrap gap-2">{instruments.length ? instruments.map(inst => <span key={inst} className="rounded-design-control border border-border bg-card px-3 py-2">{inst}</span>) : <span className="text-muted-foreground">–</span>}</div>
                            </section>
                            <button type="submit" disabled={busy || photoBusy} className="rounded-design-control bg-primary px-5 py-3 font-bold text-primary-foreground disabled:opacity-50">{busy ? t('saving') : t('save')}</button>
                        </form>
                    </div>
                ) : section === 'contract' ? (
                    <TeachingContractCard referenceForm studentId={studentId} readOnly />
                ) : section === 'lessons' ? (
                    <StudentLessonAccountCard referenceForm studentId={studentId} readOnly />
                ) : section === 'billing' ? (
                    <StudentSelfBillingCard studentId={studentId} address={personal} />
                ) : section === 'security' ? (
                    <section className="bg-card text-card-foreground rounded-design-control shadow-design border border-border p-3 sm:p-8">
                        <div className="rounded-design-control border border-border bg-muted p-6 space-y-4">
                            <h2 className="text-lg font-bold flex items-center gap-2"><KeyRound className="w-5 h-5" />{t('security')}</h2>
                            <p className="text-sm font-medium">{t('email')}</p>
                            <p className="break-all font-semibold">{student.login_email || '–'}</p>
                            <form onSubmit={savePassword} className="max-w-md space-y-4">
                                {(['current_password', 'new_password', 'confirm_password'] as const).map(key =>
                                    <label key={key} className="block space-y-1 text-sm font-medium">{t(key)}
                                        <input type="password" name={key} required minLength={key === 'current_password' ? undefined : 8}
                                            autoComplete={key === 'current_password' ? 'current-password' : 'new-password'} className={inputClass} />
                                    </label>
                                )}
                                <button type="submit" disabled={passwordBusy} className="rounded-design-control bg-primary px-5 py-3 font-bold text-primary-foreground disabled:opacity-50">{passwordBusy ? t('saving') : t('changePassword')}</button>
                            </form>
                        </div>
                    </section>
                ) : null}
                {cropImage && <ImageCropper imageSrc={cropImage} onCropComplete={savePhoto} onCancel={() => setCropImage(null)} />}
            </div>
        </div>
    )
}
