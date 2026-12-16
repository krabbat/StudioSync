'use client'

import { ClearableSearchInput } from '@/components/ui/search-input'
import { useTranslations, useLocale } from 'next-intl'
import { useState, type FormEvent } from 'react'
import { addMinutes, format, parseISO } from 'date-fns'
import { currentLessonWeek, type LessonDateRange } from '@/lib/lessonDateRange'
import { useLessonDateRange } from '@/hooks/useLessonDateRange'
import LessonRangePicker from '@/components/LessonRangePicker'
import LessonScopeControl, { type LessonScope } from '@/components/LessonScopeControl'
import { useUser } from '@/contexts/UserContext'
import { useStudents, useTeachers, useStudios, useBands } from '@/hooks/useDashboardData'
import LessonDeleteDialog, { type LessonDeleteTarget, type LessonDeleteScope, type LessonCancellationKind } from '@/components/LessonDeleteDialog'
import LessonBookingDialog, { type LessonBookingData, type LessonBookingMode } from '@/components/LessonBookingDialog'
import api from '@/services/api'
import { requestICloudSync } from '@/services/icloudSync'
import { toast } from 'react-hot-toast'
import {
    Search,
    Calendar,
    Filter,
    ChevronLeft,
    ChevronRight,
    Loader2,
    Clock,
    BookOpen,
    Trash2,
    Edit
} from 'lucide-react'
import { FilterGroup, WorkspaceInput, WorkspacePanel, WorkspaceTable, PageHeading, PageAction } from '@/components/ui/workspace'
import { Button } from '@/components/ui/button'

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
    family_participants?:{id:string;name:string;first_name?:string;instrument?:string;status:string}[]
    room?: string
    duration_minutes?: number
    online_meeting_url?: string
    cancellation_reason?: string
    cancellation_kind?: "student_cancelled" | "teacher_cancelled" | "non_teaching_day" | ""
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

export default function LessonsWorkspace({family=false}:{family?:boolean}) {
  const tr = useTranslations('Lessons')
  const groupT=useTranslations('TeachingGroups')
  const actionsT = useTranslations('LessonActions')
  const common = useTranslations('Common')
  const sidebar = useTranslations('Sidebar')
  const locale = useLocale()
    const { currentUser } = useUser()
    const familyMode=family||currentUser?.role==='parent'
    const [dateRange, setDateRange] = useState<LessonDateRange>(() => currentLessonWeek())
    const { lessons, loading, error: rangeError, refetch: refetchLessons } = useLessonDateRange(dateRange,familyMode,currentUser?.id??'')
    const typedLessons = lessons as Lesson[]
    const { students: studentProfiles } = useStudents({ page_size: 100 },!familyMode)
    const { teachers } = useTeachers(undefined,!familyMode)
    const { studios } = useStudios(undefined,!familyMode)
    const preferredTeacherId = teachers.find((item: any) => [item.first_name, item.last_name].filter(Boolean).join(' ').toLocaleLowerCase('de-DE') === 'peter sartori')?.id || teachers[0]?.id || ''

    const { bands } = useBands({ page_size: 100 },!familyMode)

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
        if(familyMode)return
        setEditingLessonId(null)
        setBookingMode('individual')
        setNewBooking({
            ...blankLesson(), date: format(new Date(), 'yyyy-MM-dd'),
        })
        setShowLessonModal(true)
    }

    const openExistingLesson = (lesson: Lesson) => {
        if(familyMode)return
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
        if(familyMode)return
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
                void requestICloudSync(currentUser.id)
                    .then(() => refetchLessons())
                    .catch(() => toast.error(tr('icloudFollowUpFailed'), { id: 'icloud-auto-sync-failed' }))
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
        cancelled: tr('statusCancelled'), no_show: tr('statusNoShow'), non_teaching_day: tr('nonTeachingDay')
    }
    const typeLabels: Record<string, string> = {
        private: tr('typePrivate'), group: tr('typeGroup'),
        workshop: tr('typeWorkshop'), recital: tr('typeRecital'),
        makeup: tr('typeMakeup')
    }
    const getStatusBadge = (status: string) => {
        const styles = {
            scheduled: 'bg-information-soft text-information border-information/30',
            in_progress: 'bg-category-violet-soft text-category-violet border-category-violet/30',
            completed: 'bg-success-soft text-success border-success/30',
            cancelled: 'bg-error-soft text-error border-error/30',
            non_teaching_day: 'bg-muted text-secondary-foreground border-border',
            no_show: 'bg-error-soft text-error border-error/30',
        }

        const key = status?.toLowerCase() || 'scheduled'
        const style = styles[key as keyof typeof styles] || styles.scheduled

        return (
            <span className={`px-3 py-1 rounded-full text-design-10 font-black uppercase tracking-widest border ${style}`}>
                {status ? statusLabels[key] || status : tr('unknown')}
            </span>
        )
    }

    const getTypeBadge = (type: string) => {
        const styles = {
            private: 'bg-information-soft text-information border-information/30',
            group: 'bg-category-teal-soft text-category-teal border-category-teal/30',
            workshop: 'bg-warning-soft text-warning border-warning/30',
            recital: 'bg-category-pink-soft text-category-pink border-category-pink/30',
            makeup: 'bg-warning-soft text-warning border-warning/30',
        }
        const key = type?.toLowerCase() || 'private'
        const style = styles[key as keyof typeof styles] || styles.private

        return (
            <span className={`px-2.5 py-1 rounded-design-control text-design-10 font-bold border uppercase tracking-tighter ${style}`}>
                {type ? typeLabels[key] || type : tr('unknown')}
            </span>
        )
    }

    // Filter Logic
    const filteredLessons = typedLessons.filter(lesson => {
        if (!familyMode && viewMode === 'my_lessons') {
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
        if(familyMode)return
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
        if(familyMode)return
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
            <PageHeading title={familyMode?sidebar('studentLessonOverview'):tr('lessonsPlans')} description={familyMode?undefined:tr('orchestrateYourPedagogicalWorkflowAndTrackStudentEvolution')} actions={!familyMode && currentUser && ['admin', 'teacher'].includes(currentUser.role) && <PageAction onClick={openNewLesson}><Calendar className="w-4 h-4" />{tr('newLesson')}</PageAction>} className="pt-4" />

            {/* Controls */}
            <WorkspacePanel className="workspace-inset">
                <div className="flex flex-wrap lg:flex-nowrap items-center justify-center gap-2">
                    <div className="flex flex-col sm:flex-row sm:flex-wrap lg:flex-nowrap gap-2 items-center">
                        <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                            {!familyMode&&<LessonScopeControl value={viewMode} onChange={scope => { setViewMode(scope); setCurrentPage(1); }} />}
                            <FilterGroup className="shrink-0">
                                <Button type="button" size="sm" variant={isCurrentWeek ? 'secondary' : 'ghost'}
                                    aria-pressed={isCurrentWeek}
                                    onClick={() => { setDateRange(currentLessonWeek()); setCurrentPage(1); }}
                                    className={`sm:px-4 rounded-design-control text-design-10 font-black uppercase tracking-widest ${isCurrentWeek ? 'bg-card text-primary-text shadow-design' : 'text-muted-foreground'}`}>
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
                                    className="workspace-filter flex-1 sm:flex-none px-2 text-design-10 font-black uppercase tracking-wide"
                                >
                                    {statusLabels[status] || status}
                                </button>
                            ))}
                        </FilterGroup>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:flex-wrap lg:flex-nowrap items-center gap-2 min-w-0 w-full sm:w-auto lg:flex-1">
                        <div className="relative flex-1 min-w-[5rem] w-full sm:w-auto">
                            <Search className="z-10 pointer-events-none w-4 h-4 absolute left-4 top-1/2 transform -translate-y-1/2 text-muted-foreground" />
                            <ClearableSearchInput
                                type="text"
                                placeholder={tr('search')}
                                className="workspace-control pl-12 pr-4 py-3 bg-muted focus:bg-card font-bold w-full"
                                value={searchQuery}
                                onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                             onClear={()=>{setSearchQuery('');setCurrentPage(1)}}/>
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
                                <th className="px-6 py-5 text-left text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('dateSchedule')}</th>
                                <th className="px-6 py-5 text-left text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('studentGroup')}</th>
                                <th className="px-6 py-5 text-left text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('instructor')}</th>
                                <th className="px-6 py-5 text-left text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('type')}</th>
                                <th className="px-6 py-5 text-left text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('status')}</th>
                                {!familyMode&&<th className="px-6 py-5 text-right text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('actions')}</th>}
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
                                                    <span className="text-design-10 text-muted-foreground flex items-center gap-1.5 font-black uppercase tracking-widest">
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
                                                        <div className="text-design-10 text-muted-foreground font-bold uppercase tracking-widest">{lesson.student_instrument}</div>
                                                        {!familyMode&&!!lesson.group_participants?.length&&<div className="text-xs text-secondary-foreground mt-1">{lesson.group_participants.map(p=>p.first_name||p.name).join(", ")}</div>}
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
                                                {familyMode&&lesson.family_participants&&new Set(lesson.family_participants.map(p=>p.status)).size>1?<div className="flex flex-col gap-1">{lesson.family_participants.map(p=><div key={p.id} className="flex items-center gap-2 text-xs"><span>{p.first_name||p.name}</span>{getStatusBadge(p.status)}</div>)}</div>:getStatusBadge((lesson.status === 'cancelled' || lesson.status === 'no_show') && lesson.cancellation_kind === 'non_teaching_day' ? 'non_teaching_day' : lesson.status)}
                                            </td>
                                            {!familyMode&&<td className="px-6 py-6 text-right">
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
                                            </td>}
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
                                                <div className="text-design-10 text-muted-foreground font-bold uppercase tracking-widest">{lesson.student_instrument}</div>
                                                        {!familyMode&&!!lesson.group_participants?.length&&<div className="text-xs text-secondary-foreground mt-1">{lesson.group_participants.map(p=>p.first_name||p.name).join(", ")}</div>}
                                                        {lesson.student_address && (
                                                            <div className="text-xs text-secondary-foreground mt-1">{lesson.student_address}</div>
                                                        )}
                                            </div>
                                        </div>
                                        <div className="flex flex-col items-end gap-1">
                                            {familyMode&&lesson.family_participants&&new Set(lesson.family_participants.map(p=>p.status)).size>1?<div className="flex flex-col gap-1">{lesson.family_participants.map(p=><div key={p.id} className="flex items-center gap-2 text-xs"><span>{p.first_name||p.name}</span>{getStatusBadge(p.status)}</div>)}</div>:getStatusBadge((lesson.status === 'cancelled' || lesson.status === 'no_show') && lesson.cancellation_kind === 'non_teaching_day' ? 'non_teaching_day' : lesson.status)}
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
                                        <span className="text-design-10 font-black text-muted-foreground uppercase tracking-widest truncate max-w-[150px]">
                                            {tr('instructor')} <span className="text-secondary-foreground">{lesson.teacher_name}</span>
                                        </span>
                                        {!familyMode&&<div className="flex items-center gap-1">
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
                                            className="text-primary-text font-black uppercase text-design-10 tracking-widest h-8 px-2"
                                        >
                                            <Edit className="w-3 h-3 mr-1" />
                                            {tr('edit')}
                                        </Button>
                                        </div>}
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
                            <div className="w-20 h-20 bg-muted rounded-design-panel flex items-center justify-center border-2 border-dashed border-border">
                                <BookOpen className="w-10 h-10 text-muted-foreground" />
                            </div>
                            <div>
                                <p className="text-xs font-black text-muted-foreground uppercase tracking-widest">{tr('noMatchingLessonsFound')}</p>
                            </div>
                        </div>
                    </div>
                )}

                {/* Pagination */}
                <div className="p-4 sm:p-6 bg-muted/30 flex flex-col sm:flex-row items-center justify-between gap-4">
                    <div className="text-design-10 font-black text-muted-foreground uppercase tracking-widest order-2 sm:order-1">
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
                        <div className="h-10 sm:h-12 px-6 flex items-center justify-center bg-card border border-border rounded-design-group text-design-10 font-black text-secondary-foreground shadow-design uppercase tracking-widest">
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

            {!familyMode&&<><LessonBookingDialog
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
            /></>}

        </div>
    )
}
