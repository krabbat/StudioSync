'use client'

import { ClearableSearchInput } from '@/components/ui/search-input'
import { StatTile, WorkspaceTable, PageHeading, PageAction } from '@/components/ui/workspace'
import PrivateImage from '@/components/PrivateImage'
import { useState, useEffect } from 'react'
import FamilyManagement from '@/components/FamilyManagement'
import StudentProspects from '@/components/StudentProspects'
import TeachingGroupManagement from '@/components/TeachingGroupManagement'
import { useRouter } from 'next/navigation'
import { useUser } from '@/contexts/UserContext'
import { useStudents, useTeachers, useStudentStats, useInstruments } from '@/hooks/useDashboardData'
import api from '@/services/api'
import { proxyFileUrl } from '@/lib/utils'
import { toast } from 'react-hot-toast'
import {
    Loader2, UserPlus, Music,
    Link as LinkIcon, Edit, UserCog,
    Search, Filter, ChevronRight, Eye,
    GraduationCap, User, Calendar,
    MoreHorizontal, Mail, Phone,
    CheckCircle2, XCircle, AlertCircle,
    Plus, Trophy, Target, Star,
    BookOpen, ChevronLeft
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from 'next-intl'

// --- Types ---
interface TeacherProfile {
    id: string
    first_name: string
    last_name: string
    email?: string
}

interface StudentData {
    id: string
    name: string
    email: string
    instrument: string | null
    instruments: string[]
    teacher_name: string | null
    primary_teacher?: TeacherProfile | string | null
    next_lesson: string | null
    next_lesson_date?: string | null
    status: string
    is_active: boolean
    first_name?: string
    last_name?: string
    avatar?: string | null
    enrollment_date?: string | null
    address_line1?: string
    postal_code?: string
    city?: string
}

// --- Helper Functions ---
const getTeacherName = (student: StudentData, teachers: any[], fallback: string): string => {
    if (student.teacher_name) return student.teacher_name
    if (student.primary_teacher && typeof student.primary_teacher === 'object') {
        const t = student.primary_teacher as TeacherProfile
        if (t.first_name || t.last_name) {
            return `${t.first_name || ''} ${t.last_name || ''}`.trim()
        }
    }
    if (typeof student.primary_teacher === 'string') {
        const teacher = teachers.find((t: any) => t.id === student.primary_teacher)
        if (teacher) {
            return `${teacher.first_name} ${teacher.last_name}`
        }
    }
    return fallback
}

const getNextLessonDate = (student: StudentData): Date | null => {
    const d = student.next_lesson_date || student.next_lesson
    return d ? new Date(d) : null
}

const formatDate = (date: Date | null, locale: string, fallback: string): string => {
    if (!date) return fallback
    return date.toLocaleDateString(locale, locale.startsWith('de') ? { day: '2-digit', month: '2-digit', year: 'numeric' } : { month: 'short', day: 'numeric', year: '2-digit' })
}

export default function StudentsPage() {
    const t = useTranslations('Students')
    const pt = useTranslations('Prospects')
    const groupT = useTranslations('TeachingGroups')
    const locale = useLocale()
    const router = useRouter()
    const { currentUser, setCurrentUser } = useUser()
    const [rosterTab, setRosterTab] = useState<'students' | 'families' | 'groups' | 'prospects'>('students')
    const { teachers } = useTeachers()

    // --- State ---
    const [assignTeacherId, setAssignTeacherId] = useState('')
    const [assigningStudentId, setAssigningStudentId] = useState<string | null>(null)

    useEffect(() => {
        const teacherId = new URLSearchParams(window.location.search).get('assign')
        setAssignTeacherId(teacherId || '')
    }, [])
    // Filter state
    const [searchQuery, setSearchQuery] = useState('')
    const [filterInstrument, setFilterInstrument] = useState('all')
    const [showAllStudents, setShowAllStudents] = useState(false)
    const [pendingActiveFilter,setPendingActiveFilter]=useState<boolean|null>(null)
    const activeOnly=pendingActiveFilter??(currentUser?.preferences?.students_active_only!==false)
    const [page, setPage] = useState(1)
    async function changeActiveFilter(value:boolean){
        if(!currentUser||pendingActiveFilter!==null)return
        setPendingActiveFilter(value);setPage(1)
        try{
            const {data}=await api.patch('/core/users/me/',{preferences:{students_active_only:value}})
            if(data.id===currentUser.id)setCurrentUser(data)
        }catch{toast.error(t('activeFilterSaveFailed'))}
        finally{setPendingActiveFilter(null)}
    }

    // Data Fetching
    const { students, meta, loading, refresh } = useStudents({
        page,
        include_inactive: !activeOnly,
        search: searchQuery,
        instrument: filterInstrument !== 'all' ? filterInstrument : undefined,
        teacher_id: (currentUser?.role === 'teacher' && !showAllStudents && (currentUser as any).teacher_profile?.id)
            ? (currentUser as any).teacher_profile.id
            : undefined
    })

    const { stats: studentStats, loading: statsLoading, refresh: refreshStats } = useStudentStats()
    const { instruments: allInstruments } = useInstruments()


    // --- Event Handlers ---
    // Legacy ?edit=<student-id> URLs should open the same editor as the lists.
    useEffect(() => {
        const editId = new URLSearchParams(window.location.search).get('edit')
        if (editId) router.replace(`/dashboard/students/${encodeURIComponent(editId)}/edit`)
    }, [router])

    const assignmentTeacher = teachers.find((teacher: any) => teacher.id === assignTeacherId)

    const assignStudent = async (student: StudentData) => {
        if (!assignmentTeacher) return
        const currentId = typeof student.primary_teacher === 'object'
            ? student.primary_teacher?.id
            : student.primary_teacher
        const nextId = currentId === assignmentTeacher.id ? null : assignmentTeacher.id
        setAssigningStudentId(student.id)
        try {
            await api.patch(`/students/${student.id}/`, { primary_teacher: nextId })
            toast.success(nextId ? t('assignmentSaved') : t('assignmentRemoved'))
            refresh()
        } catch (error: any) {
            console.error('Teacher assignment failed:', error)
            toast.error(error.response?.data?.detail || t('assignmentFailed'))
        } finally {
            setAssigningStudentId(null)
        }
    }

    const renderStatusBadge = (isActive: boolean) => {
        return isActive ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-design-10 font-black uppercase tracking-widest bg-success-soft text-success border border-success/30">
                <div className="w-1.5 h-1.5 rounded-full bg-success" />
                {t('active')}
            </span>
        ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-design-10 font-black uppercase tracking-widest bg-muted text-muted-foreground border border-border">
                <div className="w-1.5 h-1.5 rounded-full bg-accent" />
                {t('inactive')}
            </span>
        )
    }

    const rosterTabs = currentUser?.role === 'admin' ? (
        <nav className="flex gap-4 border-b border-border" aria-label={t('rosterTitle')}>
            {(['students','families','groups','prospects'] as const).map(tab => <button key={tab} onClick={() => { setRosterTab(tab); if (tab === 'students') { refresh(); refreshStats() } }} className={'px-4 py-3 font-semibold border-b-2 '+(rosterTab===tab?'border-primary text-primary-text':'border-transparent text-muted-foreground')}>{tab === 'prospects' ? pt('title') : groupT(tab==='students'?'students':tab==='families'?'families':'title')}</button>)}
        </nav>
    ) : null
    if (rosterTab === 'prospects' && currentUser?.role === 'admin') return <div className="w-full px-4 sm:px-6 lg:px-8 pb-12 space-y-6 pt-4">{rosterTabs}<StudentProspects/></div>
    if (rosterTab === 'groups' && currentUser?.role === 'admin') return (<div className="w-full px-4 sm:px-6 lg:px-8 pb-12 space-y-6 pt-4">{rosterTabs}<TeachingGroupManagement/></div>)
    if (rosterTab === 'families' && currentUser?.role === 'admin') return (
        <div className="w-full px-4 sm:px-6 lg:px-8 pb-12 space-y-6 pt-4">
            {rosterTabs}<FamilyManagement/>
        </div>
    )
    if (loading && students.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4 animate-in fade-in duration-500">
                <Loader2 className="w-10 h-10 text-primary-text animate-spin" />
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">{t('loading')}</p>
            </div>
        )
    }

    return (
        <div className="w-full px-4 sm:px-6 lg:px-8 pb-12 space-y-6 pt-4">
            {rosterTabs}
            {/* Header */}
            <PageHeading title={t('rosterTitle')} actions={<PageAction onClick={() => router.push('/dashboard/students/add')}><Plus className="w-4 h-4" />{t('addStudent')}</PageAction>} />

            {/* Teacher-centered assignment, opened from the faculty list. */}
            {assignTeacherId && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-design-group border border-primary/20 bg-primary/5 p-5">
                    <div>
                        <h2 className="font-bold text-foreground">{t('assigningToTeacher')}</h2>
                        <p className="text-sm text-secondary-foreground">
                            {assignmentTeacher
                                ? `${assignmentTeacher.first_name} ${assignmentTeacher.last_name} – ${t('assignTeacherHint')}`
                                : t('teacherNotFound')}
                        </p>
                    </div>
                    <Button
                        variant="ghost"
                        onClick={() => {
                            setAssignTeacherId('')
                            router.replace('/dashboard/students')
                        }}
                    >
                        {t('closeAssignment')}
                    </Button>
                </div>
            )}

            {/* Stats */}
            <div className={`grid gap-2 ${currentUser?.role === 'admin' ? 'grid-cols-6' : 'grid-cols-4'}`}>
                {[
                    { label: t('totalStudents'), value: statsLoading ? '-' : (studentStats?.total_students || 0), icon: GraduationCap },
                    { label: t('activeStudents'), value: statsLoading ? '-' : (studentStats?.active_students || 0), icon: Target },
                    { label: t('engagementRate'), value: statsLoading ? '-' : (studentStats?.total_students ? Math.round((studentStats.active_students / studentStats.total_students) * 100) + '%' : '0%'), icon: Star },
                    { label: t('unassigned'), value: statsLoading ? '-' : (studentStats?.unassigned_students || 0), icon: UserCog }
                    ,...(currentUser?.role === 'admin' ? [
                        {label: pt('inquiries'), value: statsLoading ? '-' : studentStats?.inquiries || 0, icon: Mail},
                        {label: pt('trials'), value: statsLoading ? '-' : studentStats?.trial_students || 0, icon: Calendar},
                    ] : [])
                ].map(stat => (
                    <StatTile key={stat.label} label={stat.label} value={stat.value} icon={<stat.icon className="h-4 w-4" aria-hidden="true" />} />
                ))}
            </div>

            {/* Filters */}
            <div className="flex flex-col md:flex-row gap-4 items-center justify-between bg-card p-4 rounded-design-panel border border-border shadow-design-raised">
                <div className="flex items-center gap-3 overflow-x-auto w-full md:w-auto no-scrollbar">
                    <select
                        value={filterInstrument}
                        onChange={(e) => setFilterInstrument(e.target.value)}
                        className="px-4 py-3 bg-card border-2 border-transparent focus:border-primary/20 focus:ring-2 focus:ring-primary/20 focus:ring-inset rounded-design-group text-design-10 font-black uppercase tracking-widest text-secondary-foreground outline-none transition-all shadow-design appearance-none min-w-[140px] text-center"
                    >
                        <option value="all">{t('allInstruments')}</option>
                        {allInstruments.map(inst => <option key={inst} value={inst}>{inst}</option>)}
                    </select>

                    <label className="flex shrink-0 items-center gap-2 text-sm font-medium text-foreground"><input type="checkbox" className="size-4 accent-primary" checked={activeOnly} disabled={!currentUser||pendingActiveFilter!==null} onChange={e => void changeActiveFilter(e.target.checked)} />{t('activeOnly')}</label>
                    {currentUser?.role === 'teacher' && (
                        <div className="flex p-1 bg-muted rounded-design-group border border-border">
                            <Button
                                variant={!showAllStudents ? 'secondary' : 'ghost'}
                                size="sm"
                                onClick={() => setShowAllStudents(false)}
                                className={`px-6 rounded-design-control text-design-10 font-black uppercase tracking-widest ${!showAllStudents ? 'bg-card shadow-design' : 'text-muted-foreground'}`}
                            >
                                {t('myStudents')}
                            </Button>
                            <Button
                                variant={showAllStudents ? 'secondary' : 'ghost'}
                                size="sm"
                                onClick={() => setShowAllStudents(true)}
                                className={`px-6 rounded-design-control text-design-10 font-black uppercase tracking-widest ${showAllStudents ? 'bg-card shadow-design' : 'text-muted-foreground'}`}
                            >
                                {t('allStudio')}
                            </Button>
                        </div>
                    )}
                </div>

                <div className="relative flex-1 w-full max-w-xl">
                    <Search className="z-10 pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <ClearableSearchInput
                        type="text"
                        placeholder={t('searchPlaceholder')}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-12 pr-4 py-3.5 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-sm text-secondary-foreground outline-none transition-all shadow-design"
                     onClear={()=>setSearchQuery('')}/>
                </div>
            </div>

            {/* List */}
            <div className="bg-card rounded-design-panel border border-border shadow-design-raised overflow-hidden">
                <div className="overflow-x-auto custom-scrollbar">
                    <WorkspaceTable className="w-full border-separate border-spacing-0">
                        <thead className="bg-muted/50">
                            <tr>
                                <th className="px-8 py-5 text-left text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('studentColumn')}</th>
                                <th className="px-8 py-5 text-center text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('statusColumn')}</th>
                                <th className="px-8 py-5 text-left text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('focusColumn')}</th>
                                <th className="px-8 py-5 text-left text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('teacherColumn')}</th>
                                <th className="px-8 py-5 text-right text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('nextColumn')}</th>
                                <th className="px-8 py-5 text-right text-design-10 font-black text-muted-foreground uppercase tracking-widest">{t('actionsColumn')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {students.length > 0 ? students.map((student: any) => (
                                <tr key={student.id} className="group hover:bg-accent/30 transition-all">
                                    <td className="px-8 py-6">
                                        <div className="flex items-center gap-4">
                                            <div className="w-12 h-12 rounded-design-group bg-muted flex items-center justify-center border-2 border-card shadow-design overflow-hidden group-hover:scale-105 transition-all">
                                                {student.avatar || student.user?.avatar ? (
                                                    <PrivateImage
                                                        src={proxyFileUrl(student.avatar || student.user?.avatar) || undefined}
                                                        alt={t('studentPhoto', { name: student.name || '' })}
                                                        className="w-full h-full object-cover"
                                                    />
                                                ) : (
                                                    <div className="w-full h-full bg-muted flex items-center justify-center text-muted-foreground font-black text-xs uppercase">
                                                        {student.name?.trim().split(/\s+/).slice(0, 2).map((part: string) => part[0]).join('') || '?'}
                                                    </div>
                                                )}
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="font-black text-foreground tracking-tighter leading-tight">{student.name}</span>
                                                <span className="text-design-10 font-bold text-muted-foreground tracking-widest">{student.email}</span>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-8 py-6 text-center">
                                        {renderStatusBadge(student.is_active)}
                                    </td>
                                    <td className="px-8 py-6">
                                        <div className="flex flex-wrap items-center gap-2">
                                            {(student.instruments?.length > 0 ? student.instruments : [student.instrument || t('foundation')]).map((inst: string) => (
                                                <div key={inst} className="flex items-center gap-1.5 px-2.5 py-1 rounded-design-control bg-information-soft text-information border border-information/30">
                                                    <Music className="w-3 h-3" />
                                                    <span className="text-design-9 font-black uppercase tracking-wider">{inst}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </td>
                                    <td className="px-8 py-6">
                                        <div className="flex items-center gap-3">
                                            <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center border border-border">
                                                <User className="w-4 h-4 text-muted-foreground" />
                                            </div>
                                            <span className="text-sm font-bold text-secondary-foreground">
                                                {getTeacherName(student, teachers, t('unassigned'))}
                                            </span>
                                        </div>
                                    </td>
                                    <td className="px-8 py-6 text-right">
                                        <div className="flex flex-col items-end">
                                            <span className={`text-design-10 font-black uppercase tracking-widest ${getNextLessonDate(student) ? 'text-primary-text' : 'text-muted-foreground'}`}>
                                                {formatDate(getNextLessonDate(student), locale, t('datePending'))}
                                            </span>
                                            {getNextLessonDate(student) && (
                                                <span className="text-design-9 font-bold text-muted-foreground uppercase">{t('confirmed')}</span>
                                            )}
                                        </div>
                                    </td>
                                    <td className="px-8 py-6 text-right">
                                        <div className="flex items-center justify-end gap-2 opacity-100">
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => router.push(`/dashboard/students/${student.id}`)}
                                                className="text-muted-foreground hover:text-primary-text rounded-design-control"
                                                aria-label={t('viewProfile')}
                                                title={t('viewProfile')}
                                            >
                                                <Eye className="w-5 h-5" />
                                            </Button>
                                            {assignmentTeacher && currentUser?.role === 'admin' && (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => assignStudent(student)}
                                                    disabled={assigningStudentId === student.id}
                                                    className="text-xs whitespace-nowrap"
                                                >
                                                    {assigningStudentId === student.id
                                                        ? t('assigning')
                                                        : (typeof student.primary_teacher === 'object'
                                                            ? student.primary_teacher?.id
                                                            : student.primary_teacher) === assignmentTeacher.id
                                                            ? t('removeAssignment')
                                                            : t('assignNow')}
                                                </Button>
                                            )}
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => router.push(`/dashboard/students/${student.id}/edit`)}
                                                className="text-muted-foreground hover:text-primary-text rounded-design-control"
                                            >
                                                <Edit className="w-4 h-4" />
                                            </Button>
                                        </div>
                                    </td>
                                </tr>
                            )) : (
                                <tr>
                                    <td colSpan={6} className="px-8 py-24 text-center">
                                        <div className="flex flex-col items-center gap-4">
                                            <div className="w-20 h-20 bg-muted rounded-design-panel flex items-center justify-center border-2 border-dashed border-border">
                                                <BookOpen className="w-10 h-10 text-muted-foreground" />
                                            </div>
                                            <p className="text-design-10 font-black text-muted-foreground uppercase tracking-[0.2em]">{t('emptyRoster')}</p>
                                        </div>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </WorkspaceTable>
                </div>

                {/* Pagination */}
                <div className="p-6 bg-muted/30 border-t border-border flex items-center justify-between">
                    <div className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">
                        {t('pagination', {page, total: Math.max(1, Math.ceil((meta?.count || 0) / 20))})}
                    </div>
                    <div className="flex items-center gap-3">
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setPage(p => Math.max(1, p - 1))}
                            disabled={!meta?.previous}
                            className="rounded-design-control"
                        >
                            <ChevronLeft className="w-5 h-5" />
                        </Button>
                        <div className="px-6 py-2 bg-card border border-border rounded-design-group text-xs font-black text-secondary-foreground shadow-design">
                            {page} / {Math.max(1, Math.ceil((meta?.count || 0) / 20))}
                        </div>
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setPage(p => p + 1)}
                            disabled={!meta?.next}
                            className="rounded-design-control"
                        >
                            <ChevronRight className="w-5 h-5" />
                        </Button>
                    </div>
                </div>
            </div>

        </div>
    )
}
