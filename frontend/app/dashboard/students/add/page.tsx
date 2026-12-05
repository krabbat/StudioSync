'use client'

import { useTranslations } from 'next-intl'
import { useState, useEffect, useEffectEvent } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, User, Mail, Phone, Music, Users, Info, Plus, Camera, X } from 'lucide-react'
import { toast } from 'react-hot-toast'
import api from '@/services/api'
import { INTERNATIONAL_EMAIL_PATTERN } from '@/lib/internationalEmail'
import { formatPhoneNumber } from '@/lib/utils'
import ImageCropper from '@/components/ImageCropper'
import { useTeachers } from '@/hooks/useDashboardData'
import { useUser } from '@/contexts/UserContext'
import StudentProspects from '@/components/StudentProspects'
import AdditionalGuardians, { type GuardianContact } from '@/components/AdditionalGuardians'

/** Returns the age in whole years given an ISO date string, or null if blank. */
function calcAge(birthDate: string): number | null {
    if (!birthDate) return null
    const today = new Date()
    const dob = new Date(birthDate)
    let age = today.getFullYear() - dob.getFullYear()
    const m = today.getMonth() - dob.getMonth()
    if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--
    return age
}

export default function AddStudentPage() {
    const tr = useTranslations('StudentAdd')
    const pt = useTranslations('Prospects')
    const [mode, setMode] = useState<'student'|'inquiry'|'trial'>('student')
    const common = useTranslations('Common')
    const notifyFamilyLoadError = useEffectEvent(() => {
        toast.error(tr('familyLoadFailed'))
    })
    const router = useRouter()
    const { currentUser } = useUser()
    const { teachers } = useTeachers()
    const [families, setFamilies] = useState<{id:string;display_name:string;address_line1:string;postal_code:string;city:string;contacts:{name:string;first_name?:string;last_name?:string;email:string;phone:string}[]}[]>([])
    const [familyId, setFamilyId] = useState('')
    const [personIndex, setPersonIndex] = useState('')
    const [accessMode, setAccessMode] = useState<'none'|'own'>('none')
    const [loginEmail, setLoginEmail] = useState('')
    useEffect(() => {
        if (currentUser?.role !== 'admin') return
        api.get('/students/families/').then(({data}) => {
            const rows = data.results || data
            setFamilies(rows)
            const requested = new URLSearchParams(window.location.search).get('family')
            if (requested && rows.some((f: any) => f.id === requested)) setFamilyId(requested)
        }).catch(() => notifyFamilyLoadError())
    }, [currentUser?.role])
    const [primaryTeacherId, setPrimaryTeacherId] = useState('')
    const [teacherChoiceTouched, setTeacherChoiceTouched] = useState(false)
    const [loading, setLoading] = useState(false)
    const [isHydrated, setIsHydrated] = useState(false)
    const [password, setPassword] = useState('')
    const [confirmPassword, setConfirmPassword] = useState('')

    useEffect(() => {
        setIsHydrated(true)
    }, [])
    const [cropImage, setCropImage] = useState<string | null>(null)
    const [avatar, setAvatar] = useState<Blob | null>(null)
    const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
    const [formData, setFormData] = useState({
        first_name: '',
        last_name: '',
        email: '',
        phone: '',
        address_line1: '',
        postal_code: '',
        city: '',
        instrument: '',
        instruments: [] as string[],
        birth_date: '',
        emergency_contact_first_name: '',
        emergency_contact_last_name: '',
        emergency_contact_phone: '',
        additional_guardians: [] as GuardianContact[],
    })

    // Preselect a sole teacher, or the owner in individual-teaching mode.
    // An explicit choice (including "unassigned") is never overwritten.
    useEffect(() => {
        if (teacherChoiceTouched) return
        const activeTeachers = teachers.filter((teacher: any) => teacher.is_active)
        const owner = currentUser?.studio?.settings?.solo_teacher_mode
            ? activeTeachers.find((teacher: any) => teacher.user_id === currentUser?.id)
            : null
        const suggested = owner || (activeTeachers.length === 1 ? activeTeachers[0] : null)
        setPrimaryTeacherId(suggested?.id || '')
    }, [teachers, teacherChoiceTouched, currentUser?.id, currentUser?.studio?.settings?.solo_teacher_mode])

    const age = calcAge(formData.birth_date)
    const isMinor = age !== null && age < 18
    const ageUnknown = age === null
    const showParentSection = isMinor || ageUnknown

    const handlePhotoSelection = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
            toast.error(tr('invalidPhoto'))
            return
        }
        if (file.size > 5 * 1024 * 1024) {
            toast.error(tr('photoTooLarge'))
            return
        }
        const reader = new FileReader()
        reader.onload = () => setCropImage(reader.result as string)
        reader.readAsDataURL(file)
    }

    const handlePhotoCrop = (croppedPhoto: Blob) => {
        setAvatar(croppedPhoto)
        setCropImage(null)
        const reader = new FileReader()
        reader.onload = () => setAvatarPreview(reader.result as string)
        reader.readAsDataURL(croppedPhoto)
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (accessMode==='own' && password !== confirmPassword) {
            toast.error(tr('passwordMismatch'))
            return
        }
        setLoading(true)
        try {
            // Student creation returns the linked user ID, so photo upload works
            // independently of the student detail endpoint.
            const { data: createdStudent } = await api.post('/students/', {
                ...formData,
                ...(familyId ? { family: familyId } : {}),
                birth_date: formData.birth_date || null,
                instrument: formData.instruments[0] || formData.instrument.trim(),
                access_mode: accessMode,
                ...(accessMode==='own' ? { login_email: loginEmail || formData.email, password, confirm_password: confirmPassword } : {}),
                ...(teacherChoiceTouched || primaryTeacherId
                    ? { primary_teacher: primaryTeacherId || null }
                    : {})
            })

            if (avatar) {
                try {
                    if (!createdStudent?.user) throw new Error('Missing linked user ID in student creation response')
                    const uploadData = new FormData()
                    uploadData.append('avatar', avatar, 'student-avatar.jpg')
                    await api.patch(`/core/users/${createdStudent.user}/`, uploadData)
                } catch (uploadError) {
                    // Student creation succeeded; avoid any duplicate submission.
                    console.error('Student saved but avatar upload failed', uploadError)
                    toast.error(tr('studentCreatedPhotoFailed'))
                    router.push('/dashboard/students')
                    return
                }
            }
            toast.success(tr('studentCreated'))
            router.push('/dashboard/students')
        } catch (error: any) {
            // Do not log the Axios error object: its request config can contain
            // the password submitted for the student's login.
            console.error('Student creation failed (HTTP status):', error?.response?.status ?? 'network error')
            const details = error.response?.data
            const fieldMessage = details && Object.values(details).find(value =>
                typeof value === 'string' || (Array.isArray(value) && typeof value[0] === 'string')
            ) as string | string[] | undefined
            const errorMsg = (Array.isArray(fieldMessage) ? fieldMessage[0] : fieldMessage) || tr('createFailed')
            toast.error(errorMsg)
        } finally {
            setLoading(false)
        }
    }

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        let value = e.target.value
        if (e.target.type === 'tel') {
            value = formatPhoneNumber(value)
        }
        setFormData(prev => ({ ...prev, [e.target.name]: value }))
    }

    const family = families.find(f=>f.id===familyId)
    const person = family?.contacts?.[Number(personIndex)]
    const personNames = (p:NonNullable<typeof person>) => ({first_name:p.first_name??(p.name.includes(' ')?p.name.split(' ')[0]:''),last_name:p.last_name??(p.name.includes(' ')?p.name.substring(p.name.indexOf(' ')+1):p.name)})
    const inputClass = 'w-full px-3 py-2 border border-input bg-card text-card-foreground rounded-design-control focus:ring-2 focus:ring-ring focus:border-transparent outline-none transition'

    return (
        <div className="min-h-screen p-6">
            <div className="max-w-3xl mx-auto">
                {/* Header */}
                <div className="mb-6">
                    <button
                        onClick={() => router.back()}
                        className="flex items-center gap-2 text-secondary-foreground hover:text-foreground mb-4"
                    >
                        <ArrowLeft className="w-4 h-4" />
                        {tr('backToStudents')}
                    </button>
                    <h1 className="workspace-title">{tr('welcomeANewStudent')}</h1>
                    <p className="text-muted-foreground mt-1">{tr('startANewChapterWithAFreshStudentProfile')}</p>
                </div>

                {currentUser?.role === 'admin' && <div className="flex gap-2 mb-4 rounded-design-group bg-muted p-1">{(['student','inquiry','trial'] as const).map(key => <button key={key} type="button" onClick={() => setMode(key)} className={'rounded-design-control px-4 py-2 text-sm font-bold '+(mode===key?'bg-card shadow-design':'text-muted-foreground')}>{pt(key)}</button>)}</div>}
                {mode !== 'student' && currentUser?.role === 'admin' ? <StudentProspects key={mode} initial={mode}/> : <div className="bg-card rounded-design-control shadow-design border border-border p-8">
                    <form method="post" onSubmit={handleSubmit} className="space-y-8">

                        <div className="rounded-design-control border border-border bg-muted p-6 space-y-8">
                            {/* ── Optional profile photo ── */}
                            <section>
                                <h2 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                                    <Camera className="w-5 h-5 text-primary-text" />
                                    {tr('profilePhoto')}
                                </h2>
                                <div className="flex flex-wrap items-center gap-4">
                                    <div className="h-20 w-20 overflow-hidden rounded-full border border-border bg-muted flex items-center justify-center">
                                        {avatarPreview ? (
                                            <img src={avatarPreview} alt={tr('photoPreview')} className="w-full h-full object-cover" />
                                        ) : (
                                            <User className="w-8 h-8 text-muted-foreground" />
                                        )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-3">
                                        <label htmlFor="student-avatar" className="inline-flex cursor-pointer items-center gap-2 rounded-design-control border border-input px-4 py-2.5 text-sm font-medium text-secondary-foreground hover:bg-accent">
                                            <Camera className="w-4 h-4" /> {tr('choosePhoto')}
                                        </label>
                                        <input id="student-avatar" type="file" accept="image/png,image/jpeg,image/webp" onChange={handlePhotoSelection} className="hidden" />
                                        {avatar && (
                                            <button type="button" onClick={() => { setAvatar(null); setAvatarPreview(null) }} className="inline-flex items-center gap-1 text-sm text-error hover:underline">
                                                <X className="w-4 h-4" /> {tr('removePhoto')}
                                            </button>
                                        )}
                                        <p className="w-full text-xs text-muted-foreground">{tr('photoInfo')}</p>
                                    </div>
                                </div>
                            </section>

                            {/* ── Personal Information ── */}
                            <section>
                                <h2 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                                    <User className="w-5 h-5 text-primary-text" />
                                    {tr('theBasics')}
                                </h2>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-medium text-secondary-foreground mb-1">
                                            {tr('firstName')} <span className="text-error">*</span>
                                        </label>
                                        <input type="text" name="first_name" required value={formData.first_name} onChange={handleChange} className={inputClass} placeholder={tr('john')} />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-secondary-foreground mb-1">
                                            {tr('lastName')} <span className="text-error">*</span>
                                        </label>
                                        <input type="text" name="last_name" required value={formData.last_name} onChange={handleChange} className={inputClass} placeholder={tr('doe')} />
                                    </div>
                                </div>
                            </section>
                        </div>

                        <div className="rounded-design-control border border-border bg-muted p-6 space-y-8">
                            {/* ── Home teaching address ── */}
                            <section className="space-y-4">
                                <h2 className="text-lg font-semibold text-foreground">{tr('teachingAddress')}</h2>
                                <div>
                                    <label htmlFor="student-street" className="block text-sm font-medium text-secondary-foreground mb-1">{tr('streetAddress')}</label>
                                    <input id="student-street" type="text" name="address_line1" value={formData.address_line1} onChange={handleChange} className={inputClass} autoComplete="street-address" />
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label htmlFor="student-postal" className="block text-sm font-medium text-secondary-foreground mb-1">{tr('postalCode')}</label>
                                        <input id="student-postal" type="text" name="postal_code" value={formData.postal_code} onChange={handleChange} className={inputClass} autoComplete="postal-code" />
                                    </div>
                                    <div>
                                        <label htmlFor="student-city" className="block text-sm font-medium text-secondary-foreground mb-1">{tr('city')}</label>
                                        <input id="student-city" type="text" name="city" value={formData.city} onChange={handleChange} className={inputClass} autoComplete="address-level2" />
                                    </div>
                                </div>
                            </section>

                            {/* ── Contact & Login ── */}
                            <section>
                                <h2 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                                    <Mail className="w-5 h-5 text-primary-text" />
                                    {tr('contactDetails')}
                                </h2>
                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-sm font-medium text-secondary-foreground mb-1">
                                            Kontakt-E-Mail
                                        </label>
                                        <input type="text" inputMode="email" autoComplete="email" name="email" pattern={INTERNATIONAL_EMAIL_PATTERN} title={common('internationalEmailHint')} value={formData.email} onChange={handleChange} className={inputClass} placeholder={tr('exampleEmail')} />
                                        <p className="text-xs text-muted-foreground mt-1">{tr('minorEmailHint')}</p>
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-sm font-medium text-secondary-foreground mb-1">
                                                {tr('studentPhoneNumber')}
                                            </label>
                                            <input type="tel" name="phone" value={formData.phone} onChange={handleChange} className={inputClass} placeholder={tr('examplePhone')} />
                                            <p className="text-xs text-muted-foreground mt-1">{tr('directLineForTheStudent')}</p>
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-secondary-foreground mb-1">
                                                {tr('birthDate')}
                                            </label>
                                            <input type="date" name="birth_date" value={formData.birth_date} onChange={handleChange} className={inputClass + ' min-w-0 max-w-[12rem] box-border'} />
                                            {age !== null && (
                                                <p className="text-xs mt-1 font-medium" style={{ color: isMinor ? 'hsl(var(--warning))' : 'hsl(var(--success))' }}>
                                                    {isMinor ? tr('minorAge', {age}) : tr('adultAge', {age})}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </section>
                        </div>

                        <div className="rounded-design-control border border-border bg-muted p-6 space-y-8">
                            {currentUser?.role === 'admin' && <section>
                                <label htmlFor="student-family" className="block text-sm font-medium mb-2">{tr('familyMembership')}</label>
                                <select id="student-family" className={inputClass} value={familyId} onChange={e=>{setFamilyId(e.target.value);setPersonIndex('')}}>
                                    <option value="">{tr('noFamily')}</option>
                                    {families.map(f=><option key={f.id} value={f.id}>{f.display_name}</option>)}
                                </select>
                                {family && <div className="space-y-3 mt-3">
                                    <button type="button" className="border rounded-design-control p-2" onClick={()=>setFormData(o=>({...o,address_line1:family.address_line1,postal_code:family.postal_code,city:family.city}))}>{tr('useFamilyAddress')}</button>
                                    <select className={inputClass} value={personIndex} onChange={e=>setPersonIndex(e.target.value)}><option value="">{tr('chooseFamilyPerson')}</option>{(family.contacts||[]).map((p,i)=><option key={i} value={i}>{p.name}</option>)}</select>
                                    {personIndex!=='' && person && <div className="flex flex-wrap gap-2">
                                        <button type="button" className="border rounded-design-control p-2" onClick={()=>setFormData(o=>({...o,...personNames(person),email:person.email,phone:person.phone,address_line1:family.address_line1,postal_code:family.postal_code,city:family.city}))}>{tr('useAsStudent')}</button>
                                        <button type="button" className="border rounded-design-control p-2" onClick={()=>{const n=personNames(person);setFormData(o=>({...o,emergency_contact_first_name:n.first_name,emergency_contact_last_name:n.last_name,emergency_contact_phone:person.phone,email:person.email||o.email}))}}>{tr('useAsContact')}</button>
                                    </div>}
                                </div>}
                            </section>}

                            {/* ── Musical Details ── */}
                            <section>
                                <h2 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                                    <Music className="w-5 h-5 text-primary-text" />
                                    {tr('learningFocus')}
                                </h2>
                                <div>
                                    <label className="block text-sm font-medium text-secondary-foreground mb-1">{tr('focusAreas')}</label>
                                    <div className="flex flex-wrap gap-2 mb-3">
                                        {formData.instruments.map(inst => (
                                            <div key={inst} className="flex items-center gap-2 px-3 py-1.5 bg-information-soft border border-information/30 rounded-design-control text-xs font-bold text-information cursor-pointer hover:bg-error-soft hover:text-error hover:border-error/30" onClick={() => {
                                                setFormData({ ...formData, instruments: formData.instruments.filter(i => i !== inst) })
                                            }}>
                                                {inst}
                                                <Plus className="w-3 h-3 rotate-45" />
                                            </div>
                                        ))}
                                    </div>
                                    <input
                                        type="text"
                                        name="instrument"
                                        value={formData.instrument}
                                        onChange={handleChange}
                                        onKeyDown={e => {
                                            if (e.key === 'Enter' && formData.instrument) {
                                                e.preventDefault()
                                                if (!formData.instruments.includes(formData.instrument)) {
                                                    setFormData({ ...formData, instruments: [...formData.instruments, formData.instrument], instrument: '' })
                                                }
                                            }
                                        }}
                                        className={inputClass}
                                        placeholder={tr('typeAnInstrumentAndPressEnter')}
                                    />
                                </div>
                            </section>

                            {/* ── Teacher assignment ── */}
                            <section>
                                <label htmlFor="new-student-teacher" className="block text-sm font-medium text-secondary-foreground mb-2">
                                    {tr('assignedTeacher')}
                                </label>
                                <select
                                    id="new-student-teacher"
                                    value={primaryTeacherId}
                                    onChange={(e) => {
                                        setPrimaryTeacherId(e.target.value)
                                        setTeacherChoiceTouched(true)
                                    }}
                                    className={inputClass}
                                >
                                    <option value="">{tr('noTeacher')}</option>
                                    {teachers.filter((teacher: any) => teacher.is_active).map((teacher: any) => (
                                        <option key={teacher.id} value={teacher.id}>
                                            {teacher.first_name} {teacher.last_name}
                                        </option>
                                    ))}
                                </select>
                                {currentUser?.studio?.settings?.solo_teacher_mode && (
                                    <p className="mt-2 text-xs text-muted-foreground">{tr('soloTeacherHint')}</p>
                                )}
                            </section>
                        </div>

                        <div className="rounded-design-control border border-border bg-muted p-6 space-y-8">
                            {/* ── Student login ── */}
                            <section className="space-y-4">
                                <h2 className="text-lg font-semibold text-foreground">{tr('studentLogin')}</h2>
                                <select className={inputClass} value={accessMode} onChange={e=>setAccessMode(e.target.value as 'none'|'own')}><option value="none">{tr('noPersonalLogin')}</option><option value="own">{tr('personalLogin')}</option></select>
                                {accessMode==='own' && <><label className="block text-sm">{tr('alternateLoginEmail')}<input type="text" inputMode="email" className={inputClass} value={loginEmail} onChange={e=>setLoginEmail(e.target.value)}/></label>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label htmlFor="new-student-password" className="block text-sm font-medium text-secondary-foreground mb-1">{tr('newPassword')}</label>
                                        <input id="new-student-password" type="password" autoComplete="new-password"
                                            required value={password} onChange={e => setPassword(e.target.value)}
                                            className={inputClass} />
                                    </div>
                                    <div>
                                        <label htmlFor="new-student-confirm-password" className="block text-sm font-medium text-secondary-foreground mb-1">{tr('confirmPassword')}</label>
                                        <input id="new-student-confirm-password" type="password" autoComplete="new-password"
                                            required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)}
                                            className={inputClass} />
                                    </div>
                                </div>
                                </>}
                            </section>
                        </div>

                        {/* ── Parent / Guardian — conditional ── */}
                        {showParentSection && (
                            <section className={`rounded-design-control border p-6 space-y-4 ${isMinor ? 'bg-warning-soft border-warning/30' : 'bg-muted border-border'}`}>
                                <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
                                    <Users className={`w-5 h-5 ${isMinor ? 'text-warning' : 'text-muted-foreground'}`} />
                                    {tr('guardianContact')}
                                    {isMinor && (
                                        <span className="ml-2 text-xs font-bold bg-warning-soft text-warning px-2 py-0.5 rounded-full border border-warning/30">
                                            {tr('requiredForMinors')}
                                        </span>
                                    )}
                                </h2>

                                {family && (family.contacts || []).length > 0 && (
                                    <div className="rounded-design-control border border-border bg-card p-3 space-y-2">
                                        <label htmlFor="guardian-family-source" className="block text-sm font-medium">{tr('copyFamilyContact')}</label>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <select id="guardian-family-source" className={inputClass+' flex-1'} value={personIndex} onChange={e=>setPersonIndex(e.target.value)}>
                                                <option value="">{tr('chooseContact')}</option>
                                                {(family.contacts||[]).map((p,i)=><option key={i} value={i}>{[p.first_name,p.last_name].filter(Boolean).join(' ')||p.name}{p.phone?' – '+p.phone:''}</option>)}
                                            </select>
                                            <button type="button" disabled={personIndex===''||!person} className="border rounded-design-control px-4 py-2 disabled:opacity-50" onClick={()=>{
                                                if(!person||personIndex==='')return
                                                const n=personNames(person)
                                                setFormData(o=>({...o,emergency_contact_first_name:n.first_name,emergency_contact_last_name:n.last_name,emergency_contact_phone:person.phone||''}))
                                            }}>{tr('copyContactDetails')}</button>
                                        </div>
                                    </div>
                                )}
                                {ageUnknown && (
                                    <div className="flex items-start gap-2 p-3 bg-information-soft border border-information/30 rounded-design-control text-xs text-information">
                                        <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />
                                        <span>{tr('enterABirthDateAboveToAutomaticallyShowOrHideThisSectionBasedOnTheStudentSA')}</span>
                                    </div>
                                )}

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <label className="block text-sm">{tr('contactFirstName')}<input className={inputClass} name="emergency_contact_first_name" value={formData.emergency_contact_first_name} onChange={handleChange} required={isMinor}/></label>
                                    <label className="block text-sm">{tr('contactLastName')}<input className={inputClass} name="emergency_contact_last_name" value={formData.emergency_contact_last_name} onChange={handleChange} required={isMinor}/></label>
                                    <div>
                                        <label className="block text-sm font-medium text-secondary-foreground mb-1">
                                            {tr('guardianPhone')}
                                            {isMinor && <span className="text-error ml-1">*</span>}
                                        </label>
                                        <input
                                            type="tel"
                                            name="emergency_contact_phone"
                                            required={isMinor}
                                            value={formData.emergency_contact_phone}
                                            onChange={handleChange}
                                            className={inputClass}
                                            placeholder={tr('examplePhone')}
                                        />
                                    </div>
                                </div>
                                <AdditionalGuardians value={formData.additional_guardians} onChange={additional_guardians => setFormData(prev => ({ ...prev, additional_guardians }))} canAdd={isMinor} />
                            </section>
                        )}

                        {/* ── Actions ── */}
                        <div className="flex gap-3 pt-4 border-t">
                            <button
                                type="button"
                                onClick={() => router.back()}
                                className="px-6 py-2.5 border border-input text-secondary-foreground rounded-design-control hover:bg-accent font-medium"
                            >
                                {tr('cancel')}
                            </button>
                            <button
                                type="submit"
                                disabled={!isHydrated || loading}
                                className="flex-1 px-6 py-2.5 bg-primary text-primary-foreground rounded-design-control hover:bg-primary-hover font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {loading ? tr('creating') : tr('submit')}
                            </button>
                        </div>
                    </form>
                </div>}
                {cropImage && (
                    <ImageCropper
                        imageSrc={cropImage}
                        onCropComplete={handlePhotoCrop}
                        onCancel={() => setCropImage(null)}
                    />
                )}
            </div>
        </div>
    )
}
