'use client'

import { PageHeading, PageAction } from '@/components/ui/workspace'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useFormatter, useTranslations } from 'next-intl'
import { Suspense, useEffect, useState } from 'react'
import { ArrowRight, Lock, Plus } from 'lucide-react'
import { useUser } from '@/contexts/UserContext'
import { useDashboardSubsection } from '@/contexts/DashboardLocationContext'
import api from '@/services/api'
import BoardEntryDetail from './BoardEntryDetail'
import BoardEntryEditor from './BoardEntryEditor'
import BoardProfile from './BoardProfile'
import TeachingBoardOverview, {profileHref} from './TeachingBoardOverview'
import {
    STATUSES, STUDENTS, boardHref, button, control, entryCategory, fetchEntries, fetchProfile, primary,
    type Entry, type EntryPage, type Profile, type Student,
} from './board'

export default function GoalsPage() {
    return <Suspense fallback={null}><BoardRoute /></Suspense>
}

function BoardRoute() {
    const { currentUser, isLoading } = useUser()
    const params = useSearchParams()
    const router = useRouter()
    const t = useTranslations('LessonBoard')
    const student = params.get('student') ?? ''
    const entry = params.get('entry')
    useEffect(() => {
        if (currentUser?.role === 'student') {
            router.replace(profileHref('', 'overview'))
        } else if (currentUser?.role === 'admin' && student) {
            router.replace(profileHref(student, entry ? 'repertoire' : 'overview', undefined, false, entry ?? undefined))
        }
    }, [currentUser?.role, student, entry, router])
    if (isLoading || currentUser?.role === 'student' || (currentUser?.role === 'admin' && student)) return <p className="p-3 text-sm" role="status">{t('loading')}</p>
    return currentUser?.role === 'admin' || currentUser?.role === 'parent' ? <TeachingBoardOverview readOnly={currentUser.role==='parent'} /> : <LessonBoard />
}

function LessonBoard() {
    const t = useTranslations('LessonBoard')
    const format = useFormatter()
    const params = useSearchParams()
    const router = useRouter()
    const { currentUser } = useUser()
    const studentRole = currentUser?.role === 'student'
    const staff = currentUser?.role === 'admin' || currentUser?.role === 'teacher'
    const profileId = studentRole ? 'me' : staff ? params.get('student') ?? '' : ''
    const entryId = params.get('entry')
    const locationT = useTranslations('DashboardLocation')
    useDashboardSubsection(profileId ? locationT('lessonProfile') + (entryId ? ' – ' + t('entry') : '') : '')
    const [selected, setSelected] = useState('')
    const [status, setStatus] = useState('')
    const [page, setPage] = useState(1)
    const [students, setStudents] = useState<Student[]>([])
    const [studentsFailed, setStudentsFailed] = useState(false)
    const [profile, setProfile] = useState<{ requested: string; data?: Profile }>()
    const [board, setBoard] = useState<{ key: string; data?: EntryPage }>()
    const [revision, setRevision] = useState(0)
    const [newCategory, setNewCategory] = useState<string | null>(null)

    useEffect(() => {
        if (!staff) return
        const abort = new AbortController()
        void api.get<Student[]>(STUDENTS, { signal: abort.signal }).then(({ data }) => setStudents(data), () => {
            if (!abort.signal.aborted) setStudentsFailed(true)
        })
        return () => abort.abort()
    }, [staff])

    useEffect(() => {
        if (!profileId) return
        const abort = new AbortController()
        void fetchProfile(profileId, abort.signal).then((data) => setProfile({ requested: profileId, data }), () => {
            if (!abort.signal.aborted) setProfile({ requested: profileId })
        })
        return () => abort.abort()
    }, [profileId, revision])

    const studentFilter = profileId || selected
    const statusFilter = profileId ? '' : status
    const pageNumber = profileId ? 1 : page
    const requestKey = [profileId ? 'profile' : 'overview', studentFilter, statusFilter, pageNumber, revision].join(':')

    useEffect(() => {
        if (!staff && !studentRole) return
        const abort = new AbortController()
        async function load() {
            try {
                const first = await fetchEntries(studentFilter, statusFilter, pageNumber, abort.signal)
                if (!profileId) {
                    setBoard({ key: requestKey, data: first })
                    return
                }
                const entries: Entry[] = [...first.results]
                let nextPage = first.next
                let index = 2
                while (nextPage) {
                    const next = await fetchEntries(studentFilter, '', index, abort.signal)
                    entries.push(...next.results)
                    nextPage = next.next
                    index++
                }
                setBoard({ key: requestKey, data: { count: entries.length, next: null, results: entries } })
            } catch {
                if (!abort.signal.aborted) setBoard({ key: requestKey })
            }
        }
        void load()
        return () => abort.abort()
    }, [staff, studentRole, profileId, studentFilter, statusFilter, pageNumber, requestKey])

    const refresh = () => setRevision((value) => value + 1)
    const activeProfile = profile?.requested === profileId ? profile.data : undefined
    const list = board?.key === requestKey ? board.data : undefined
    const listLoading = board?.key !== requestKey

    if (!currentUser) return <p className="p-3 text-sm" role="status">{t('loading')}</p>
    if (!staff && !studentRole) return <p className="p-3 text-sm" role="alert">{t('accessDenied')}</p>
    if (profileId && !activeProfile) {
        const failed = profile?.requested === profileId
        return <div className="space-y-2 p-3">
            {staff && <Link className={button} href={boardHref()}>{t('overview')}</Link>}
            <p role={failed ? 'alert' : 'status'}>{t(failed ? 'loadFailed' : 'loading')}</p>
        </div>
    }

    return <>
        {activeProfile ? <BoardProfile key={activeProfile.id} profile={activeProfile} students={students}
            entries={list?.results ?? []} staff={staff} loadingEntries={listLoading} entriesFailed={!listLoading && !list}
            changeStudent={(id) => router.push(boardHref(id))} newEntry={(category) => setNewCategory(category ?? '')} refresh={refresh} />
            : <section className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pb-8 space-y-4 pt-4">
                <PageHeading title={t('overview')} actions={<PageAction disabled={students.length === 0} onClick={() => setNewCategory('')}><Plus size={16} />{t('newEntry')}</PageAction>} />
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-design-panel border border-border bg-card p-3 shadow-design-raised">
                <div className="flex items-center gap-1 rounded-design-group bg-muted border border-border p-1">
                    <select className={control} aria-label={t('student')} value={selected} onChange={(event) => {
                        setSelected(event.target.value)
                        setPage(1)
                    }}>
                        <option value="">{t('allStudents')}</option>
                        {students.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
                    </select>
                    <button className={button} type="button" disabled={!selected} onClick={() => router.push(boardHref(selected))}>
                        {t('openProfile')}
                    </button>
                </div>
                <div className="flex items-center gap-1 p-1 bg-muted rounded-design-group border border-border" aria-label={t('status')}>
                    {['', ...STATUSES].map((item) => <button key={item} type="button" aria-pressed={status === item}
                        className={`px-3 py-2 rounded-design-control text-design-10 font-black uppercase tracking-wide whitespace-nowrap transition-colors ${status === item ? 'bg-card text-primary-text shadow-design' : 'text-muted-foreground hover:text-foreground'}`} onClick={() => { setStatus(item); setPage(1) }}>
                        {item ? t(`statuses.${item}`) : t('allStatuses')}
                    </button>)}
                </div>
                </div>
                {studentsFailed && <p role="alert" className="text-sm text-error">{t('loadFailed')}</p>}
                {listLoading ? <p role="status" className="text-sm text-secondary-foreground">{t('loading')}</p>
                    : !list ? <p role="alert" className="text-sm text-error">{t('loadFailed')}</p>
                        : list.results.length === 0 ? <p className="rounded-design-panel border border-border bg-card p-4 text-sm shadow-design">{t('noEntries')}</p>
                            : <div className="overflow-x-auto rounded-design-panel border border-border bg-card shadow-design-raised">
                                <div className="min-w-[34rem]">
                                    <div className="grid grid-cols-[1fr_1.7fr_1.2fr_.8fr_1fr_auto] items-center gap-2 border-b border-border bg-muted px-3 py-3 text-xs font-bold text-muted-foreground" aria-hidden="true">
                                        <span>{t('student')}</span><span>{t('entryTitle')}</span><span>{t('category')}</span>
                                        <span>{t('status')}</span><span>{t('lastChanged')}</span>
                                        <span className="w-4" />
                                    </div>
                                    <ul className="divide-y">
                                        {list.results.map((entry) => <li key={entry.id}>
                                            <Link href={boardHref(entry.student, entry.id)}
                                                className="grid min-h-11 grid-cols-[1fr_1.7fr_1.2fr_.8fr_1fr_auto] items-center gap-2 px-3 py-2 text-sm hover:bg-muted/70">
                                                <span className="break-words">{entry.student_name}</span>
                                                <span className="flex items-center gap-1 font-medium">
                                                    {entry.is_private && <Lock size={14} className="shrink-0 text-warning" aria-label={t('privateCategory')} />}
                                                    <span className="min-w-0 break-words">{entry.title}</span>
                                                </span>
                                                <span className="break-words">{entryCategory(t, entry)}</span>
                                                <span>{entry.status ? t(`statuses.${entry.status}`) : '–'}</span>
                                                <time dateTime={entry.updated_at} className="text-xs text-secondary-foreground">{format.dateTime(new Date(entry.updated_at), {
                                                    dateStyle: 'medium', timeStyle: 'short',
                                                })}</time>
                                                <ArrowRight size={16} className="text-muted-foreground" aria-hidden />
                                            </Link>
                                        </li>)}
                                    </ul>
                                </div>
                            </div>}
                {(page > 1 || list?.next) && <nav aria-label={t('pages')} className="flex gap-2">
                    <button className={button} type="button" disabled={page === 1 || listLoading} onClick={() => setPage(page - 1)}>{t('previous')}</button>
                    <button className={button} type="button" disabled={!list?.next || listLoading} onClick={() => setPage(page + 1)}>{t('next')}</button>
                </nav>}
            </section>}
        {newCategory !== null && <BoardEntryEditor profile={activeProfile} students={students} initialStudent={activeProfile?.id ?? selected}
            initialCategory={newCategory} staff={staff} close={() => setNewCategory(null)} saved={(data) => {
                setNewCategory(null)
                refresh()
                router.push(boardHref(staff ? data.student : undefined, data.id))
            }} />}
        {activeProfile && entryId && <BoardEntryDetail key={entryId} id={entryId} profile={activeProfile} staff={staff}
            changed={refresh} close={() => router.replace(boardHref(staff ? activeProfile.id : undefined), { scroll: false })} />}
    </>
}
