'use client'

import { useTranslations, useLocale } from 'next-intl'
import { useState, type FormEvent } from 'react'
import { addMinutes, format, parseISO } from 'date-fns'
import { currentLessonWeek, type LessonDateRange } from '@/lib/lessonDateRange'
import { useLessonDateRange } from '@/hooks/useLessonDateRange'
import LessonRangePicker from '@/components/LessonRangePicker'
import LessonScopeControl, { type LessonScope } from '@/components/LessonScopeControl'
import { useUser } from '@/contexts/UserContext'
import { useStudents, useTeachers, useStudios, useBands, useLessonPlans, useResources } from '@/hooks/useDashboardData'
import ResourceSelector from '@/components/ResourceSelector'
import LessonDeleteDialog, { type LessonDeleteTarget, type LessonDeleteScope, type LessonCancellationKind } from '@/components/LessonDeleteDialog'
import LessonBookingDialog, { type LessonBookingData, type LessonBookingMode } from '@/components/LessonBookingDialog'
import api from '@/services/api'
import { toast } from 'react-hot-toast'
import type { LessonPlan, LessonPlanFormData } from '@/types/lessonPlan'
import {
    Search,
    Calendar,
    Filter,
    ChevronLeft,
    ChevronRight,
    MoreHorizontal,
    Plus,
    FileText,
    Users,
    User,
    Loader2,
    X,
    Clock,
    CheckCircle2,
    BookOpen,
    Target,
    Activity,
    Sparkles,
    Trash2,
    Edit,
    Package,
    Tag
} from 'lucide-react'
import { FilterGroup, WorkspaceInput, WorkspacePanel, WorkspaceTable } from '@/components/ui/workspace'
import { Button } from '@/components/ui/button'
import { Dialog, DialogHeader, DialogContent, DialogFooter } from '@/components/ui/dialog'

interface Lesson {
    id: string
    student?: string
    teacher?: string
    student_profile_id?: string
    band?: string
    teaching_family?:string
    teaching_group?:string
    group_name_snapshot?:string
    group_ha_zone?:string
    group_participants?:{id:string;name:string;first_name?:string;instrument?:string;status:string}[]
    room?: string
    duration_minutes?: number
    online_meeting_url?: string
    cancellation_reason?: string
    cancellation_kind?: "student_cancelled" | "teacher_cancelled" | ""
    student_name: string
    teacher_name: string
    student_instrument: string
    scheduled_start: string
    scheduled_end: string
    lesson_type: 'private' | 'group' | 'workshop' | 'recital' | 'makeup'
    status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled' | 'no_show'
    location: string
    student_address?: string
    is_online?: boolean
    is_paid: boolean
    is_recurring?: boolean
    guest_name?: string
    guest_address?: string
    summary?: string
}

export default function LessonsPage() {
  const tr = useTranslations('Lessons')
  const groupT=useTranslations('TeachingGroups')
  const actionsT = useTranslations('LessonActions')
  const common = useTranslations('Common')
  const locale = useLocale()
    const { currentUser } = useUser()
    const [dateRange, setDateRange] = useState<LessonDateRange>(() => currentLessonWeek())
    const { lessons, loading, error: rangeError, refetch: refetchLessons } = useLessonDateRange(dateRange)
    const typedLessons = lessons as Lesson[]
    const { students: studentProfiles } = useStudents({ page_size: 100 })
    const { teachers } = useTeachers()
    const { studios } = useStudios()
    const preferredTeacherId = teachers.find((item: any) => [item.first_name, item.last_name].filter(Boolean).join(' ').toLocaleLowerCase('de-DE') === 'peter sartori')?.id || teachers[0]?.id || ''

    const { bands } = useBands({ page_size: 100 })

    const [filterStatus, setFilterStatus] = useState('all')
    const [searchQuery, setSearchQuery] = useState('')
    const [viewMode, setViewMode] = useState<LessonScope>('all')
    const week = currentLessonWeek()
    const isCurrentWeek = dateRange.start === week.start && dateRange.end === week.end
    const currentTeacherId = currentUser?.teacher_profile?.id
    const currentTeacherName = (currentUser?.full_name || [currentUser?.first_name, currentUser?.last_name].filter(Boolean).join(' ')).trim().toLocaleLowerCase(locale)

    // Pagination
    const [currentPage, setCurrentPage] = useState(1)
    const itemsPerPage = 10

    // Lesson Plan State
    const { plans, loading: plansLoading, createPlan, updatePlan, deletePlan } = useLessonPlans()
    const [showPlanModal, setShowPlanModal] = useState(false)
    const [editingPlan, setEditingPlan] = useState<LessonPlan | null>(null)
    const [showResourceSelector, setShowResourceSelector] = useState(false)
    const [formData, setFormData] = useState<LessonPlanFormData>({
        title: '',
        description: '',
        content: '',
        estimated_duration_minutes: 60,
        tags: [],
        is_public: false,
        resource_ids: []
    })
    const [tagInput, setTagInput] = useState('')
    const [submitting, setSubmitting] = useState(false)

    // Both screens use the exact same booking form, including recurrence and
    // contract-based duration behaviour.
    const [showLessonModal, setShowLessonModal] = useState(false)
    const [editingLessonId, setEditingLessonId] = useState<string | null>(null)
    const [lessonSubmitting, setLessonSubmitting] = useState(false)
    const [bookingMode, setBookingMode] = useState<LessonBookingMode>('individual')
    const [deletingLessonId, setDeletingLessonId] = useState<string | null>(null)
    const [deleteTarget, setDeleteTarget] = useState<LessonDeleteTarget | null>(null)
    const blankLesson = (teacher = preferredTeacherId): LessonBookingData => ({
        student: '', teacher, band: '', room: '', date: '', time: '13:00',
        duration: 60, lesson_type: 'private', is_online: false,
        online_meeting_url: '', status: 'scheduled',
        cancellation_reason: '', cancellation_kind: '', summary: '', guest_name: '', guest_address: '',
        recurrence: 'none', recurrence_until: '',
    })
    const [newBooking, setNewBooking] = useState<LessonBookingData>(() => blankLesson(''))

    const openNewLesson = () => {
        setEditingLessonId(null)
        setBookingMode('individual')
        setNewBooking({
            ...blankLesson(), date: format(new Date(), 'yyyy-MM-dd'),
        })
        setShowLessonModal(true)
    }

    const openExistingLesson = (lesson: Lesson) => {
        const start = parseISO(lesson.scheduled_start)
        const isGuest = Boolean(lesson.guest_name)
        setEditingLessonId(lesson.id)
        setBookingMode(
            isGuest ? 'special' : (lesson.band || lesson.teaching_family || lesson.teaching_group) ? 'band'
            : (lesson.lesson_type === 'workshop' || lesson.lesson_type === 'recital') ? 'event' : 'individual'
        )
        setNewBooking({
            ...blankLesson(lesson.teacher || preferredTeacherId),
            student: lesson.student_profile_id || lesson.student || '',
            band: lesson.band || '',
            group_source:lesson.teaching_group?'group':'family',
            group_id:lesson.teaching_group||lesson.teaching_family||'',
            group_name:lesson.group_name_snapshot||'',
            group_ha_zone:lesson.group_ha_zone||'',
            participant_ids:(lesson.group_participants||[]).map(p=>p.id),
            participant_names:lesson.group_participants||[],
            participant_statuses:Object.fromEntries((lesson.group_participants||[]).map(p=>[p.id,p.status])),
            room: lesson.room || '',
            date: format(start, 'yyyy-MM-dd'),
            time: format(start, 'HH:mm'),
            duration: lesson.duration_minutes || Math.round(
                (parseISO(lesson.scheduled_end).getTime() - start.getTime()) / 60000
            ),
            lesson_type: lesson.lesson_type || 'private',
            status: lesson.status || 'scheduled',
            is_online: Boolean(lesson.is_online),
            online_meeting_url: lesson.online_meeting_url || '',
            cancellation_reason: lesson.cancellation_reason || '',
            cancellation_kind: lesson.cancellation_kind || '',
            guest_name: lesson.guest_name || '',
            guest_address: lesson.guest_address || '',
            summary: lesson.summary || '',
        })
        setShowLessonModal(true)
    }

    const saveLessonBooking = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        if (!newBooking.date || !newBooking.time ||
            (bookingMode === 'individual' && !newBooking.student) ||
            (bookingMode === 'band' && !newBooking.band && (!newBooking.group_id||(newBooking.participant_ids?.length||0)<2)) ||
            (bookingMode === 'special' && !newBooking.guest_name.trim())
        ) {
            toast.error(bookingMode==='band'?groupT('selectTwo'):tr('missingBookingDetails'))
            return
        }
        if (newBooking.status === 'cancelled' && (bookingMode === 'individual' || (bookingMode==='band'&&newBooking.group_id)) && !newBooking.cancellation_kind) {
            toast.error(tr('cancellationKindRequired'))
            return
        }
        if(bookingMode==='band'&&newBooking.group_source==='group'&&newBooking.group_id&&!newBooking.is_online&&!newBooking.group_ha_zone){toast.error(groupT('selectZone'));return}
        setLessonSubmitting(true)
        try {
            const start = new Date(`${newBooking.date}T${newBooking.time}`)
            const end = addMinutes(start, newBooking.duration)
            const payload: Record<string, any> = {
                studio: currentUser?.studio?.id || studios?.[0]?.id,
                teacher: newBooking.teacher || currentUser?.teacher_profile?.id || preferredTeacherId,
                scheduled_start: start.toISOString(),
                scheduled_end: end.toISOString(),
                lesson_type: newBooking.lesson_type,
                ...(!editingLessonId || newBooking.statusTouched ? { status: newBooking.status } : {}),
                summary: newBooking.summary,
                guest_name: bookingMode === 'special' ? newBooking.guest_name.trim() : '',
                guest_address: bookingMode === 'special' ? newBooking.guest_address.trim() : '',
                is_online: newBooking.is_online,
                online_meeting_url: newBooking.is_online ? newBooking.online_meeting_url : '',
            }
            if (newBooking.status === 'cancelled') {
                payload.cancellation_reason = newBooking.cancellation_reason
                payload.cancellation_kind = (bookingMode === 'individual' || (bookingMode==='band'&&newBooking.group_id)) ? newBooking.cancellation_kind : ''
            }
            if (bookingMode === 'special') {
                payload.student = null
                payload.band = null
                payload.room = null
            } else if (bookingMode === 'band' && newBooking.group_id) {
                payload.lesson_type='group';payload.student=null;payload.band=null
                payload.teaching_family=newBooking.group_source==='group'?null:newBooking.group_id
                payload.teaching_group=newBooking.group_source==='group'?newBooking.group_id:null
                payload.group_ha_zone=newBooking.group_source==="group"&&!newBooking.is_online?newBooking.group_ha_zone||"":""
                payload.participant_ids=newBooking.participant_ids
                payload.participant_statuses=Object.fromEntries(Object.entries(newBooking.participant_statuses||{}).filter(([id])=>newBooking.participant_ids?.includes(id)))
            } else if (bookingMode === 'band') {
                payload.band = newBooking.band
                payload.student = null
            } else if (bookingMode === 'individual') {
                payload.student = newBooking.student
                payload.band = null
            } else {
                payload.student = newBooking.student || null
                payload.band = newBooking.band || null
            }

            if (!editingLessonId && newBooking.recurrence !== 'none') {
                if ((bookingMode !== 'individual' && !(bookingMode==='band'&&newBooking.group_id)) || currentUser?.role !== 'admin') {
                    toast.error(actionsT('recurrenceNotAllowed'))
                    return
                }
                await api.post('/core/calendar/icloud/series/create/', {
                    ...payload, frequency: newBooking.recurrence,
                    until: newBooking.recurrence_until || null,
                })
                toast.success(actionsT('seriesCreated'))
            } else if (editingLessonId) {
                await api.patch(`/lessons/${editingLessonId}/`, payload)
                toast.success(tr('appointmentUpdated'))
            } else {
                await api.post('/lessons/', payload)
                toast.success(tr('appointmentCreated'))
            }
            setShowLessonModal(false)
            setEditingLessonId(null)
            await refetchLessons()
            if (currentUser?.role === 'admin' && currentUser?.preferences?.technical?.icloud_calendar_url) {
                void api.post('/core/calendar/icloud/sync/')
                    .then(() => refetchLessons())
                    .catch(() => toast.error(tr('icloudFollowUpFailed')))
            }
        } catch (error: any) {
            const detail = error?.response?.data?.detail || Object.values(error?.response?.data || {})[0]
            toast.error(typeof detail === 'string' ? detail : tr('appointmentSaveFailed'))
        } finally {
            setLessonSubmitting(false)
        }
    }

    const statusLabels: Record<string, string> = {
        all: tr('all'), scheduled: tr('statusScheduled'),
        in_progress: tr('statusInProgress'), completed: tr('statusCompleted'),
        cancelled: tr('statusCancelled'), no_show: tr('statusNoShow')
    }
    const typeLabels: Record<string, string> = {
        private: tr('typePrivate'), group: tr('typeGroup'),
        workshop: tr('typeWorkshop'), recital: tr('typeRecital'),
        makeup: tr('typeMakeup')
    }
    const getStatusBadge = (status: string) => {
        const styles = {
            scheduled: 'bg-information-soft text-information border-information/30',
            in_progress: 'bg-purple-50 text-purple-700 border-purple-200',
            completed: 'bg-success-soft text-success border-success/30',
            cancelled: 'bg-error-soft text-error border-error/30',
            no_show: 'bg-error-soft text-error border-error/30',
        }

        const key = status?.toLowerCase() || 'scheduled'
        const style = styles[key as keyof typeof styles] || styles.scheduled

        return (
            <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border ${style}`}>
                {status ? statusLabels[key] || status : tr('unknown')}
            </span>
        )
    }

    const getTypeBadge = (type: string) => {
        const styles = {
            private: 'bg-information-soft text-information border-information/30',
            group: 'bg-teal-50 text-teal-700 border-teal-200',
            workshop: 'bg-orange-50 text-orange-700 border-orange-200',
            recital: 'bg-pink-50 text-pink-700 border-pink-200',
            makeup: 'bg-warning-soft text-warning border-warning/30',
        }
        const key = type?.toLowerCase() || 'private'
        const style = styles[key as keyof typeof styles] || styles.private

        return (
            <span className={`px-2.5 py-1 rounded-design-control text-[10px] font-bold border uppercase tracking-tighter ${style}`}>
                {type ? typeLabels[key] || type : tr('unknown')}
            </span>
        )
    }

    // Filter Logic
    const filteredLessons = typedLessons.filter(lesson => {
        if (viewMode === 'my_lessons') {
            const matchesTeacher = currentTeacherId && lesson.teacher
                ? lesson.teacher === currentTeacherId
                : Boolean(currentTeacherName && lesson.teacher_name?.trim().toLocaleLowerCase(locale) === currentTeacherName)
            if (!matchesTeacher) return false
        }
        if (filterStatus !== 'all' && lesson.status !== filterStatus) return false

        const searchLower = searchQuery.toLowerCase()
        if (searchQuery && !lesson.student_name?.toLowerCase().includes(searchLower) &&
            !lesson.teacher_name?.toLowerCase().includes(searchLower) &&
            !lesson.group_participants?.some(p=>p.name.toLowerCase().includes(searchLower))) {
            return false
        }

        return true
    })

    // Pagination Logic
    const totalPages = Math.ceil(filteredLessons.length / itemsPerPage)
    const startIndex = (currentPage - 1) * itemsPerPage
    const currentItems = filteredLessons.slice(startIndex, startIndex + itemsPerPage)

    const handleDeleteLesson = (lesson: Lesson) => {
        setDeleteTarget({
            id: lesson.id,
            label: actionsT('lessonAt', {
                name: lesson.student_name || lesson.guest_name || actionsT('lesson'),
                date: format(parseISO(lesson.scheduled_start), 'dd.MM.yyyy HH:mm'),
            }),
            isRecurring: Boolean(lesson.is_recurring),
            requiresCancellationKind: Boolean(lesson.student_profile_id || lesson.student)
                && ['private', 'makeup'].includes(lesson.lesson_type),
            canPermanentlyDelete: currentUser?.role === 'admin'
                && !lesson.is_paid
                && !['completed', 'in_progress', 'no_show'].includes(lesson.status),
        })
    }

    const confirmDeleteLesson = async (scope: LessonDeleteScope, cancellationKind?: LessonCancellationKind) => {
        if (!deleteTarget) return
        if (scope === 'permanent' && !window.confirm(
            actionsT('confirmPermanent')
        )) return
        if (scope === 'future' && !window.confirm(
            actionsT('confirmFuture')
        )) return
        const lessonId = deleteTarget.id
        setDeletingLessonId(lessonId)
        try {
            const response = await api.delete(`/lessons/${lessonId}/`, { params: { scope, ...(scope === "this" && cancellationKind ? { cancellation_kind: cancellationKind } : {}) } })
            toast.success(response.data?.detail || actionsT('deleted'))
            if (response.data?.icloud_synced === false) {
                toast.error(actionsT('icloudNotUpdated'))
            }
            setDeleteTarget(null)
            setShowLessonModal(false)
            setEditingLessonId(null)
            setCurrentPage(page => currentItems.length === 1 && page > 1 ? page - 1 : page)
            await refetchLessons()
        } catch (error: any) {
            toast.error(error?.response?.data?.detail || actionsT('deleteFailed'))
        } finally {
            setDeletingLessonId(null)
        }
    }

    const handlePageChange = (newPage: number) => {
        if (newPage >= 1 && newPage <= totalPages) {
            setCurrentPage(newPage)
        }
    }

    return (
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pb-12 space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
            {/* Header */}
            <header className="workspace-heading pt-4">
                <div className="space-y-2">
                    <h1 className="workspace-title">{tr('lessonsPlans')}</h1>
                    <p className="workspace-description">{tr('orchestrateYourPedagogicalWorkflowAndTrackStudentEvolution')}</p>
                </div>
                {currentUser && ['admin', 'teacher'].includes(currentUser.role) && (
                    <div className="grid grid-cols-2 sm:flex sm:flex-row gap-3">
                        <Button
                            onClick={openNewLesson}
                            className="gap-2 shadow-design-raised shadow-primary/20 transition-all hover:scale-105 h-12 sm:h-auto"
                        >
                            <Calendar className="w-4 h-4" />
                            <span className="text-xs sm:text-sm">{tr('newLesson')}</span>
                        </Button>
                        <Button
                            variant="secondary"
                            onClick={() => setShowPlanModal(true)}
                            className="gap-2 transition-all hover:scale-105 text-primary-text border-primary/20 bg-primary/5 hover:bg-primary/10 h-12 sm:h-auto"
                        >
                            <Plus className="w-4 h-4" />
                            <span className="text-xs sm:text-sm">{tr('newTemplate')}</span>
                        </Button>
                    </div>
                )}
            </header>

            {/* Controls */}
            <WorkspacePanel className="workspace-inset">
                <div className="flex flex-wrap lg:flex-nowrap items-center justify-center gap-2">
                    <div className="flex flex-col sm:flex-row sm:flex-wrap lg:flex-nowrap gap-2 items-center">
                        <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                            <LessonScopeControl value={viewMode} onChange={scope => { setViewMode(scope); setCurrentPage(1); }} />
                            <FilterGroup className="shrink-0">
                                <Button type="button" size="sm" variant={isCurrentWeek ? 'secondary' : 'ghost'}
                                    aria-pressed={isCurrentWeek}
                                    onClick={() => { setDateRange(currentLessonWeek()); setCurrentPage(1); }}
                                    className={`sm:px-4 rounded-design-control text-[10px] font-black uppercase tracking-widest ${isCurrentWeek ? 'bg-card text-primary-text shadow-design' : 'text-muted-foreground'}`}>
                                    {tr('thisWeek')}
                                </Button>
                            </FilterGroup>
                        </div>
                        <FilterGroup className="flex-wrap lg:flex-nowrap justify-center w-full sm:w-auto shrink-0">
                            {['all', 'scheduled', 'completed', 'cancelled'].map(status => (
                                <button
                                    key={status}
                                    onClick={() => { setFilterStatus(status); setCurrentPage(1); }}
                                    type="button"
                                    aria-pressed={filterStatus === status}
                                    className="workspace-filter flex-1 sm:flex-none px-2 text-[10px] font-black uppercase tracking-wide"
                                >
                                    {statusLabels[status] || status}
                                </button>
                            ))}
                        </FilterGroup>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:flex-wrap lg:flex-nowrap items-center gap-2 min-w-0 w-full sm:w-auto lg:flex-1">
                        <div className="relative flex-1 min-w-[5rem] w-full sm:w-auto">
                            <Search className="w-4 h-4 absolute left-4 top-1/2 transform -translate-y-1/2 text-muted-foreground" />
                            <WorkspaceInput
                                type="text"
                                placeholder={tr('search')}
                                className="pl-12 pr-4 py-3 bg-muted focus:bg-card font-bold w-full"
                                value={searchQuery}
                                onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                            />
                        </div>
                        <LessonRangePicker range={dateRange} onChange={range => { setDateRange(range); setCurrentPage(1); }} />
                    </div>
                </div>
            </WorkspacePanel>

            {/* Table / Card View Area */}
            <div className="bg-card rounded-design-panel border border-border shadow-design-raised overflow-hidden">
                {/* Desktop View Table */}
                <div className="hidden md:block overflow-x-auto custom-scrollbar">
                    <WorkspaceTable className="border-separate border-spacing-0">
                        <thead className="bg-muted/50">
                            <tr>
                                <th className="px-6 py-5 text-left text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('dateSchedule')}</th>
                                <th className="px-6 py-5 text-left text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('studentGroup')}</th>
                                <th className="px-6 py-5 text-left text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('instructor')}</th>
                                <th className="px-6 py-5 text-left text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('type')}</th>
                                <th className="px-6 py-5 text-left text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('status')}</th>
                                <th className="px-6 py-5 text-right text-[10px] font-black text-muted-foreground uppercase tracking-widest">{tr('actions')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {currentItems.length > 0 ? (
                                currentItems.map((lesson) => {
                                    const start = parseISO(lesson.scheduled_start)
                                    const end = parseISO(lesson.scheduled_end)
                                    const duration = (end.getTime() - start.getTime()) / (1000 * 60)

                                    return (
                                        <tr key={lesson.id} className="hover:bg-accent/30 transition-all group">
                                            <td className="px-6 py-6">
                                                <div className="flex flex-col gap-1">
                                                    <span className="text-sm font-black text-foreground tracking-tight">{new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric' }).format(start)}</span>
                                                    <span className="text-[10px] text-muted-foreground flex items-center gap-1.5 font-black uppercase tracking-widest">
                                                        <Clock className="w-3 h-3 text-primary-text" />
                                                        {new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(start)} • {duration}m
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="px-6 py-6">
                                                <div className="flex items-center gap-4">
                                                    <div className="h-10 w-10 shrink-0 rounded-design-group bg-primary/5 flex items-center justify-center text-primary-text text-xs font-black border border-primary/10">
                                                        {lesson.student_name?.split(' ').map(n => n[0]).join('') || '?'}
                                                    </div>
                                                    <div>
                                                        <div className="text-sm font-black text-foreground tracking-tight tracking-tighter">{lesson.student_name}</div>
                                                        <div className="text-[10px] text-muted-foreground font-bold uppercase tracking-widest">{lesson.student_instrument}</div>
                                                        {!!lesson.group_participants?.length&&<div className="text-xs text-secondary-foreground mt-1">{lesson.group_participants.map(p=>p.first_name||p.name).join(", ")}</div>}
                                                        {lesson.student_address && (
                                                            <div className="text-xs text-secondary-foreground mt-1">{lesson.student_address}</div>
                                                        )}
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-6 py-6 font-bold text-secondary-foreground text-sm">
                                                {lesson.teacher_name}
                                            </td>
                                            <td className="px-6 py-6">
                                                {getTypeBadge(lesson.lesson_type)}
                                            </td>
                                            <td className="px-6 py-6">
                                                {getStatusBadge(lesson.status)}
                                            </td>
                                            <td className="px-6 py-6 text-right">
                                                <div className="flex justify-end gap-2">
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() => openExistingLesson(lesson)}
                                                        className="text-muted-foreground hover:text-primary-text hover:bg-primary/5 active:scale-95"
                                                    >
                                                        <Edit className="w-4 h-4" />
                                                    </Button>
                                                    {currentUser && ['admin', 'teacher'].includes(currentUser.role) && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            title={tr('deleteAppointment')}
                                                            aria-label={lesson.student_name ? tr('deleteNamedAppointment', { name: lesson.student_name }) : tr('deleteAppointment')}
                                                            disabled={deletingLessonId !== null}
                                                            onClick={() => void handleDeleteLesson(lesson)}
                                                            className="text-error hover:text-error hover:bg-error-soft"
                                                        >
                                                            {deletingLessonId === lesson.id
                                                                ? <Loader2 className="w-4 h-4 animate-spin" />
                                                                : <Trash2 className="w-4 h-4" />}
                                                        </Button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })
                            ) : null}
                        </tbody>
                    </WorkspaceTable>
                </div>

                {/* Mobile Card-Based View */}
                <div className="md:hidden divide-y divide-border">
                    {currentItems.length > 0 ? (
                        currentItems.map((lesson) => {
                            const start = parseISO(lesson.scheduled_start)
                            const end = parseISO(lesson.scheduled_end)
                            const duration = (end.getTime() - start.getTime()) / (1000 * 60)

                            return (
                                <div key={lesson.id} className="p-4 space-y-4 hover:bg-accent/30 transition-all">
                                    <div className="flex items-start justify-between">
                                        <div className="flex items-center gap-3">
                                            <div className="h-10 w-10 shrink-0 rounded-design-group bg-primary/5 flex items-center justify-center text-primary-text text-xs font-black border border-primary/10">
                                                {lesson.student_name?.split(' ').map(n => n[0]).join('') || '?'}
                                            </div>
                                            <div>
                                                <div className="text-sm font-black text-foreground tracking-tight">{lesson.student_name}</div>
                                                <div className="text-[10px] text-muted-foreground font-bold uppercase tracking-widest">{lesson.student_instrument}</div>
                                                        {!!lesson.group_participants?.length&&<div className="text-xs text-secondary-foreground mt-1">{lesson.group_participants.map(p=>p.first_name||p.name).join(", ")}</div>}
                                                        {lesson.student_address && (
                                                            <div className="text-xs text-secondary-foreground mt-1">{lesson.student_address}</div>
                                                        )}
                                            </div>
                                        </div>
                                        <div className="flex flex-col items-end gap-1">
                                            {getStatusBadge(lesson.status)}
                                            {getTypeBadge(lesson.lesson_type)}
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between text-xs font-bold text-secondary-foreground bg-muted rounded-design-control p-3">
                                        <div className="flex items-center gap-2">
                                            <Calendar className="w-3.5 h-3.5 text-primary-text" />
                                            {new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(start)}
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                                            {duration}m
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between pt-1">
                                        <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest truncate max-w-[150px]">
                                            {tr('instructor')} <span className="text-secondary-foreground">{lesson.teacher_name}</span>
                                        </span>
                                        <div className="flex items-center gap-1">
                                        {currentUser && ['admin', 'teacher'].includes(currentUser.role) && (
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                title={tr('deleteAppointment')}
                                                aria-label={lesson.student_name ? tr('deleteNamedAppointment', { name: lesson.student_name }) : tr('deleteAppointment')}
                                                disabled={deletingLessonId !== null}
                                                onClick={() => void handleDeleteLesson(lesson)}
                                                className="text-error hover:bg-error-soft"
                                            >
                                                {deletingLessonId === lesson.id
                                                    ? <Loader2 className="w-4 h-4 animate-spin" />
                                                    : <Trash2 className="w-4 h-4" />}
                                                {common('delete')}
                                            </Button>
                                        )}
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => openExistingLesson(lesson)}
                                            className="text-primary-text font-black uppercase text-[10px] tracking-widest h-8 px-2"
                                        >
                                            <Edit className="w-3 h-3 mr-1" />
                                            {tr('edit')}
                                        </Button>
                                        </div>
                                    </div>
                                </div>
                            )
                        })
                    ) : null}
                </div>

                {loading && <div role="status" className="flex items-center justify-center gap-3 p-10 text-sm text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin text-primary-text" />{tr('synchronizingLessons')}</div>}
                {rangeError && <p role="alert" className="p-6 text-center text-sm text-error">{rangeError}</p>}
                {!loading && !rangeError && currentItems.length === 0 && (
                    <div className="px-6 py-20 text-center">
                        <div className="flex flex-col items-center justify-center gap-4">
                            <div className="w-20 h-20 bg-muted rounded-[2.5rem] flex items-center justify-center border-2 border-dashed border-border">
                                <BookOpen className="w-10 h-10 text-gray-200" />
                            </div>
                            <div>
                                <p className="text-xs font-black text-muted-foreground uppercase tracking-widest">{tr('noMatchingLessonsFound')}</p>
                            </div>
                        </div>
                    </div>
                )}

                {/* Pagination */}
                <div className="p-4 sm:p-6 bg-muted/30 flex flex-col sm:flex-row items-center justify-between gap-4">
                    <div className="text-[10px] font-black text-muted-foreground uppercase tracking-widest order-2 sm:order-1">
                        {tr('showingRange', {from: filteredLessons.length ? startIndex + 1 : 0, to: Math.min(startIndex + itemsPerPage, filteredLessons.length), count: filteredLessons.length})}
                    </div>
                    <div className="flex items-center gap-3 order-1 sm:order-2">
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handlePageChange(currentPage - 1)}
                            disabled={currentPage === 1}
                            className="rounded-design-control h-10 w-10 sm:h-12 sm:w-12 bg-card border border-border shadow-design disabled:opacity-30"
                        >
                            <ChevronLeft className="w-5 h-5 text-secondary-foreground" />
                        </Button>
                        <div className="h-10 sm:h-12 px-6 flex items-center justify-center bg-card border border-border rounded-design-group text-[10px] font-black text-secondary-foreground shadow-design uppercase tracking-widest">
                            {currentPage} / {totalPages || 1}
                        </div>
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handlePageChange(currentPage + 1)}
                            disabled={currentPage === totalPages || totalPages === 0}
                            className="rounded-design-control h-10 w-10 sm:h-12 sm:w-12 bg-card border border-border shadow-design disabled:opacity-30"
                        >
                            <ChevronRight className="w-5 h-5 text-secondary-foreground" />
                        </Button>
                    </div>
                </div>
            </div>

            {/* Lesson Plans Section */}
            <div className="bg-card rounded-design-panel border border-border shadow-design-raised p-6 space-y-6">
                <div className="flex items-center justify-between">
                    <div>
                        <h2 className="text-xl font-black text-foreground">{tr('lessonPlanTemplates')}</h2>
                        <p className="text-sm text-secondary-foreground mt-1">{tr('reusableCurriculumFrameworksWithAttachedResources')}</p>
                    </div>
                    <div className="text-sm text-muted-foreground">
                        {tr('templateCount', {count: plans.length})}
                    </div>
                </div>

                {plansLoading ? (
                    <div className="flex items-center justify-center py-12">
                        <Loader2 className="w-8 h-8 text-primary-text animate-spin" />
                    </div>
                ) : plans.length === 0 ? (
                    <div className="text-center py-12 space-y-3">
                        <BookOpen className="w-12 h-12 text-gray-300 mx-auto" />
                        <p className="text-muted-foreground">{tr('noLessonPlansYet')}</p>
                        <p className="text-sm text-muted-foreground">{tr('createYourFirstTemplateToGetStarted')}</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {plans.map((plan: LessonPlan) => (
                            <div key={plan.id} className="border border-border rounded-design-group p-4 hover:shadow-design-raised transition-shadow">
                                <div className="flex items-start justify-between mb-3">
                                    <div className="flex-1">
                                        <h3 className="font-bold text-foreground line-clamp-1">{plan.title}</h3>
                                        <p className="text-xs text-muted-foreground mt-1">{plan.created_by_name}</p>
                                    </div>
                                    <div className="flex gap-1">
                                        <button
                                            onClick={() => {
                                                setEditingPlan(plan)
                                                setFormData({
                                                    title: plan.title,
                                                    description: plan.description || '',
                                                    content: plan.content,
                                                    estimated_duration_minutes: plan.estimated_duration_minutes,
                                                    tags: plan.tags,
                                                    is_public: plan.is_public,
                                                    resource_ids: plan.resources?.map(r => r.id) || []
                                                })
                                                setShowPlanModal(true)
                                            }}
                                            className="p-1.5 hover:bg-accent rounded-design-control transition-colors"
                                        >
                                            <Edit className="w-4 h-4 text-secondary-foreground" />
                                        </button>
                                        <button
                                            onClick={async () => {
                                                if (confirm(tr('messageDeleteThisLessonPlan'))) {
                                                    await deletePlan(plan.id)
                                                }
                                            }}
                                            className="p-1.5 hover:bg-error-soft rounded-design-control transition-colors"
                                        >
                                            <Trash2 className="w-4 h-4 text-error" />
                                        </button>
                                    </div>
                                </div>
                                {(plan.description || plan.content) && (
                                    <p className="text-sm text-secondary-foreground line-clamp-2 mb-3">
                                        {plan.description || plan.content}
                                    </p>
                                )}
                                <div className="flex items-center gap-2 flex-wrap mb-3">

                                    <span className="text-xs text-muted-foreground">{plan.estimated_duration_minutes} min</span>
                                    {plan.resources && plan.resources.length > 0 && (
                                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                                            <Package className="w-3 h-3" />
                                            {plan.resources.length}
                                        </span>
                                    )}
                                </div>
                                {plan.tags && plan.tags.length > 0 && (
                                    <div className="flex gap-1 flex-wrap">
                                        {plan.tags.slice(0, 3).map((tag, idx) => (
                                            <span key={idx} className="text-xs px-2 py-0.5 bg-muted text-secondary-foreground rounded">
                                                {tag}
                                            </span>
                                        ))}
                                        {plan.tags.length > 3 && (
                                            <span className="text-xs text-muted-foreground">+{plan.tags.length - 3}</span>
                                        )}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Create/Edit Lesson Plan Modal */}
            <Dialog
                open={showPlanModal}
                onOpenChange={(open) => {
                    setShowPlanModal(open)
                    if (!open) {
                        setEditingPlan(null)
                        setFormData({
                            title: '',
                            description: '',
                            content: '',
                            estimated_duration_minutes: 60,
                            tags: [],
                            is_public: false,
                            resource_ids: []
                        })
                    }
                }}
                size="lg"
            >
                <DialogHeader title={editingPlan ? tr('editPlan') : tr('createPlan')} />
                <DialogContent>
                    <div className="space-y-6 max-h-[60vh] overflow-y-auto">
                        {/* Title */}
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-secondary-foreground uppercase tracking-wide flex items-center gap-2">
                                <Sparkles className="w-3 h-3" />
                                {tr('planTitle')}
                            </label>
                            <input
                                type="text"
                                value={formData.title}
                                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                                className="w-full px-4 py-3 bg-muted border-2 border-transparent focus:bg-card focus:border-primary rounded-design-control font-semibold text-foreground outline-none transition-all"
                                placeholder={tr('eGTheoryFundamentalsWeek1')}
                                required
                            />
                        </div>

                        {/* Content */}
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-secondary-foreground uppercase tracking-wide flex items-center gap-2">
                                <Activity className="w-3 h-3" />
                                {tr('lessonContent')}
                            </label>
                            <textarea
                                value={formData.content}
                                onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                                rows={6}
                                className="w-full px-4 py-3 bg-muted border-2 border-transparent focus:bg-card focus:border-primary rounded-design-control font-medium text-foreground outline-none transition-all resize-none"
                                placeholder={tr('detailedLessonStructureExercisesGoals')}
                                required
                            />
                        </div>

                        {/* Duration */}
                        <div className="grid grid-cols-1 gap-4">
                            <div className="space-y-2">
                                <label className="text-xs font-bold text-secondary-foreground uppercase tracking-wide flex items-center gap-2">
                                    <Clock className="w-3 h-3 text-primary-text" />
                                    {tr('durationMin')}
                                </label>
                                <input
                                    type="number"
                                    value={formData.estimated_duration_minutes}
                                    onChange={(e) => setFormData({ ...formData, estimated_duration_minutes: parseInt(e.target.value) || 0 })}
                                    className="w-full px-4 py-3 bg-muted border-2 border-transparent focus:bg-card focus:border-primary rounded-design-control font-semibold text-foreground outline-none transition-all"
                                    min="1"
                                    required
                                />
                            </div>
                        </div>

                        {/* Tags */}
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-secondary-foreground uppercase tracking-wide flex items-center gap-2">
                                <Tag className="w-3 h-3" />
                                {tr('tags')}
                            </label>
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    value={tagInput}
                                    onChange={(e) => setTagInput(e.target.value)}
                                    onKeyPress={(e) => {
                                        if (e.key === 'Enter' && tagInput.trim()) {
                                            e.preventDefault()
                                            if (!formData.tags.includes(tagInput.trim())) {
                                                setFormData({ ...formData, tags: [...formData.tags, tagInput.trim()] })
                                            }
                                            setTagInput('')
                                        }
                                    }}
                                    className="flex-1 px-4 py-2 bg-muted border-2 border-transparent focus:bg-card focus:border-primary rounded-design-control font-medium text-foreground outline-none transition-all"
                                    placeholder={tr('typeAndPressEnter')}
                                />
                            </div>
                            {formData.tags.length > 0 && (
                                <div className="flex gap-2 flex-wrap">
                                    {formData.tags.map((tag, idx) => (
                                        <span key={idx} className="px-3 py-1 bg-primary/10 text-primary-text rounded-design-control text-sm font-semibold flex items-center gap-2">
                                            {tag}
                                            <button
                                                onClick={() => setFormData({ ...formData, tags: formData.tags.filter((_, i) => i !== idx) })}
                                                className="hover:text-error"
                                            >
                                                <X className="w-3 h-3" />
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Resources */}
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-secondary-foreground uppercase tracking-wide flex items-center gap-2">
                                <Package className="w-3 h-3" />
                                {tr('attachedResources')}
                            </label>
                            <button
                                type="button"
                                onClick={() => setShowResourceSelector(true)}
                                className="w-full px-4 py-3 bg-muted border-2 border-dashed border-input hover:border-primary rounded-design-control font-semibold text-secondary-foreground hover:text-primary-text transition-all flex items-center justify-center gap-2"
                            >
                                <Plus className="w-4 h-4" />
                                {formData.resource_ids.length > 0 ? tr('resourceCount', {count: formData.resource_ids.length}) : tr('selectResources')}
                            </button>
                        </div>

                        {/* Public Toggle */}
                        <div className="flex items-center justify-between p-4 bg-muted rounded-design-control">
                            <div>
                                <div className="font-bold text-foreground">{tr('makePublic')}</div>
                                <div className="text-sm text-secondary-foreground">{tr('shareWithOtherTeachersInYourStudio')}</div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setFormData({ ...formData, is_public: !formData.is_public })}
                                className={`relative w-12 h-6 rounded-full transition-colors ${formData.is_public ? 'bg-primary' : 'bg-accent'
                                    }`}
                            >
                                <div className={`absolute top-0.5 left-0.5 w-5 h-5 bg-card rounded-full transition-transform ${formData.is_public ? 'translate-x-6' : 'translate-x-0'
                                    }`} />
                            </button>
                        </div>
                    </div>
                </DialogContent>
                <DialogFooter>
                    <Button
                        variant="ghost"
                        onClick={() => setShowPlanModal(false)}
                        disabled={submitting}
                    >
                        {tr('cancel')}
                    </Button>
                    <Button
                        onClick={async () => {
                            if (!formData.title.trim() || !formData.content.trim()) {
                                alert(tr('missingTitleOrContent'))
                                return
                            }
                            setSubmitting(true)
                            try {
                                if (editingPlan) {
                                    await updatePlan(editingPlan.id, formData)
                                } else {
                                    await createPlan(formData)
                                }
                                setShowPlanModal(false)
                                setEditingPlan(null)
                                setFormData({
                                    title: '',
                                    description: '',
                                    content: '',
                                    estimated_duration_minutes: 60,
                                    tags: [],
                                    is_public: false,
                                    resource_ids: []
                                })
                            } catch (err) {
                                console.error(err)
                            } finally {
                                setSubmitting(false)
                            }
                        }}
                        disabled={submitting}
                        className="gap-2"
                    >
                        {submitting ? (
                            <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                {tr('saving')}
                            </>
                        ) : (
                            <>
                                <CheckCircle2 className="w-4 h-4" />
                                {editingPlan ? tr('updatePlan') : tr('createPlan')}
                            </>
                        )}
                    </Button>
                </DialogFooter>
            </Dialog>

            <LessonBookingDialog
                open={showLessonModal}
                onOpenChange={(open) => { setShowLessonModal(open); if (!open) setEditingLessonId(null) }}
                editingLessonId={editingLessonId}
                newBooking={newBooking}
                setNewBooking={setNewBooking}
                bookingMode={bookingMode}
                setBookingMode={setBookingMode}
                bookingLoading={lessonSubmitting}
                deletingLessonId={deletingLessonId}
                onSubmit={saveLessonBooking}
                onDelete={(id) => {
                    const lesson = typedLessons.find(item => item.id === id)
                    if (lesson) handleDeleteLesson(lesson)
                }}
                students={studentProfiles}
                teachers={teachers}
                bands={bands}
                preferredTeacherId={preferredTeacherId}
                use24Hour={true}
            />

            <LessonDeleteDialog
                target={deleteTarget}
                busy={deletingLessonId !== null}
                onClose={() => setDeleteTarget(null)}
                onConfirm={(scope) => void confirmDeleteLesson(scope)}
            />

            {/* Resource Selector Modal */}
            <ResourceSelector
                selectedIds={formData.resource_ids}
                onSelectionChange={(ids) => setFormData({ ...formData, resource_ids: ids })}
                isOpen={showResourceSelector}
                onClose={() => setShowResourceSelector(false)}
            />
        </div>
    )
}
