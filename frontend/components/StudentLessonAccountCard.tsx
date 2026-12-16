'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'react-hot-toast'
import { Info } from 'lucide-react'
import api from '@/services/api'
import ReferenceFormGroup from '@/components/ReferenceFormGroup'
import { fromGermanDate, toGermanDate } from '@/components/StudentPersonalFields'

type Classification = 'student_cancelled' | 'teacher_cancelled' | 'non_teaching_day' | 'makeup_credited' | 'makeup_not_credited'
type LessonEvent = {
    id: string
    date: string
    status: 'completed' | 'cancelled' | 'no_show'
    lesson_type: string
    kind: Classification | ''
    delivered: boolean
    credited: number
    reason: string
}
type ManualAbsence = {
    id: string
    date: string
    kind: 'student_cancelled' | 'teacher_cancelled' | 'non_teaching_day'
    comment: string
}
type Adjustment = {
    id: string
    date: string
    delivered_delta: number
    credited_delta: number
    reason: string
}
type Account = {
    available: boolean
    reason?: string
    year_start: string
    year_end: string
    available_years: string[]
    quota: number
    quota_reason: string
    lesson_minutes: number
    summary: {
        delivered: number
        credited: number
        remaining: number
        student_cancelled: number
        teacher_cancelled: number
        non_teaching_days: number
        makeups: number
        unclassified: number
    }
    entries: LessonEvent[]
    adjustments: Adjustment[]
    manual_absences: ManualAbsence[]
    manual_taught_delta: number
}

function ClassificationEditor({
    entry, disabled, onSave, referenceForm = false
}: {
    referenceForm?: boolean
    entry: LessonEvent
    disabled: boolean
    onSave: (entry: LessonEvent, kind: Classification, reason: string) => Promise<void>
}) {
    const t = useTranslations('LessonAccount')
    const [kind, setKind] = useState<Classification | ''>(entry.kind)
    const [reason, setReason] = useState(entry.reason || '')
    const isMakeup = entry.lesson_type === 'makeup' && entry.status === 'completed'
    const options: Classification[] = isMakeup
        ? ['makeup_credited', 'makeup_not_credited']
        : ['student_cancelled', 'teacher_cancelled', 'non_teaching_day']

    return (
        <form onSubmit={event => {
            event.preventDefault()
            if (kind) onSave(entry, kind, reason)
        }} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 mt-2">
            <select className={"min-w-0 w-full rounded-design-control border border-input px-3 py-2 text-sm "+(referenceForm?"bg-card":"bg-background")}
                value={kind} disabled={disabled} required
                aria-label={t('classification')}
                onChange={event => setKind(event.target.value as Classification)}>
                <option value="">{t('chooseClassification')}</option>
                {options.map(option => <option key={option} value={option}>{t(option)}</option>)}
            </select>
            <input type="text" maxLength={1000} value={reason}
                onChange={event => setReason(event.target.value)}
                disabled={disabled}
                placeholder={t('optionalComment')}
                aria-label={t('classificationReason')}
                className={"min-w-0 w-full rounded-design-control border border-input px-3 py-2 text-sm "+(referenceForm?"bg-card":"bg-background")}
            />
            <button type="submit" disabled={disabled || !kind}
                className="rounded-design-control bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                {t('apply')}
            </button>
        </form>
    )
}

function ManualAbsenceEditor({
    item, disabled, onSave, onDelete, referenceForm = false
}: {
    referenceForm?: boolean
    item: ManualAbsence
    disabled: boolean
    onSave: (item: ManualAbsence, date: string, kind: ManualAbsence['kind'], comment: string) => Promise<boolean>
    onDelete: (item: ManualAbsence) => Promise<boolean>
}) {
    const t = useTranslations('LessonAccount')
    const [date, setDate] = useState(toGermanDate(item.date))
    const [kind, setKind] = useState(item.kind)
    const [comment, setComment] = useState(item.comment)

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const iso = fromGermanDate(date)
        if (!iso) {
            toast.error(t('invalidAbsenceDate'))
            return
        }
        await onSave(item, iso, kind, comment)
    }

    return (
        <form onSubmit={save} className="grid grid-cols-1 sm:grid-cols-[minmax(0,140px)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 items-end">
            <label className="block text-xs space-y-1">
                {t('adjustmentDate')}
                <input className={"w-full min-w-0 rounded-design-control border border-input px-3 py-2 text-sm "+(referenceForm?"bg-card":"bg-background")}
                    type="text" inputMode="numeric" value={date} required
                    pattern="[0-9]{2}[.][0-9]{2}[.][0-9]{4}"
                    onChange={event => setDate(event.target.value)} disabled={disabled} />
            </label>
            <label className="block text-xs space-y-1">
                {t('absenceKind')}
                <select className={"w-full min-w-0 rounded-design-control border border-input px-3 py-2 text-sm "+(referenceForm?"bg-card":"bg-background")}
                    value={kind} disabled={disabled}
                    onChange={event => setKind(event.target.value as ManualAbsence['kind'])}>
                    <option value="student_cancelled">{t('student_cancelled')}</option>
                    <option value="teacher_cancelled">{t('teacher_cancelled')}</option>
                    <option value="non_teaching_day">{t('non_teaching_day')}</option>
                </select>
            </label>
            <label className="block text-xs space-y-1">
                {t('optionalComment')}
                <input className={"w-full min-w-0 rounded-design-control border border-input px-3 py-2 text-sm "+(referenceForm?"bg-card":"bg-background")}
                    type="text" maxLength={1000} value={comment} disabled={disabled}
                    onChange={event => setComment(event.target.value)} />
            </label>
            <div className="flex gap-2">
                <button className="rounded-design-control bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                    type="submit" disabled={disabled}>{t('save')}</button>
                <button className="rounded-design-control border border-border px-3 py-2 text-sm disabled:opacity-50"
                    type="button" disabled={disabled} onClick={() => {
                        if (window.confirm(t('confirmDeleteAbsence'))) void onDelete(item)
                    }}>{t('delete')}</button>
            </div>
        </form>
    )
}

export default function StudentLessonAccountCard({ studentId, readOnly, referenceForm = false }: {
    referenceForm?: boolean
    studentId: string
    readOnly: boolean
}) {
    const t = useTranslations('LessonAccount')
    const [year, setYear] = useState('')
    const [account, setAccount] = useState<Account | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(false)
    const [errorCode, setErrorCode] = useState('')
    const [reload, setReload] = useState(0)
    const [busy, setBusy] = useState(false)
    const [feedback, setFeedback] = useState<string | null>(null)
    const [quota, setQuota] = useState('44')
    const [quotaReason, setQuotaReason] = useState('')
    const [taughtTotal, setTaughtTotal] = useState('0')
    const [absenceDate, setAbsenceDate] = useState('')
    const [absenceKind, setAbsenceKind] = useState<ManualAbsence['kind']>('student_cancelled')
    const [absenceComment, setAbsenceComment] = useState('')

    const url = useCallback(() => {
        const base = '/students/' + encodeURIComponent(studentId) + '/lesson-account/'
        return base + (year ? '?year_start=' + encodeURIComponent(year) : '')
    }, [studentId, year])

    const refresh = useCallback(async () => {
        const response = await api.get(url())
        const loaded = response.data as Account
        setAccount(loaded)
        if (loaded.available) {
            setQuota(String(loaded.quota))
            setQuotaReason(loaded.quota_reason || '')
            setTaughtTotal(String(loaded.summary.delivered))
        }
    }, [url])

    useEffect(() => {
        if (!studentId) return
        let active = true
        setLoading(true)
        setError(false)
        setErrorCode('')
        setFeedback(null)
        api.get(url()).then(response => {
            if (!active) return
            const loaded = response.data as Account
            setAccount(loaded)
            if (loaded.available) {
                setQuota(String(loaded.quota))
                setQuotaReason(loaded.quota_reason || '')
                setTaughtTotal(String(loaded.summary.delivered))
            }
        }).catch(error => {
            if (!active) return
            setError(true)
            setErrorCode(error?.response?.status === 400 && error?.response?.data?.year_start
                ? 'year' : error?.response?.status ? String(error.response.status) : 'network')
        })
            .finally(() => { if (active) setLoading(false) })
        return () => { active = false }
    }, [studentId, url, reload])

    async function submit(action: Record<string, unknown>) {
        if (readOnly || !account?.available) return false
        setBusy(true)
        setFeedback(null)
        try {
            await api.post(url(), { ...action, year_start: account.year_start })
            await refresh()
            setFeedback(t('saved'))
            toast.success(t('saved'))
            return true
        } catch (error: any) {
            const data = error?.response?.data
            const description = data && typeof data === 'object'
                ? Object.values(data).flat().filter(x => typeof x === 'string').join(' ')
                : ''
            const message = description || t('saveFailed')
            setFeedback(message)
            toast.error(message)
            return false
        } finally {
            setBusy(false)
        }
    }

    function saveQuota(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const number = Number(quota)
        if (!Number.isInteger(number) || number < 1 || number > 999 || !quotaReason.trim()) {
            toast.error(t('invalidQuota'))
            return
        }
        submit({ action: 'set_quota', quota: number, reason: quotaReason.trim() })
    }

    async function saveTaughtTotal(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const value = Number(taughtTotal)
        if (!Number.isInteger(value) || value < 0 || value > 9999) {
            toast.error(t('invalidTaughtTotal'))
            return
        }
        await submit({ action: 'set_delivered_total', delivered_total: value })
    }

    async function addAbsence(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const date = fromGermanDate(absenceDate)
        if (!date) {
            toast.error(t('invalidAbsenceDate'))
            return
        }
        const saved = await submit({
            action: 'add_absence',
            date, kind: absenceKind, comment: absenceComment.trim(),
        })
        if (saved) {
            setAbsenceDate('')
            setAbsenceComment('')
        }
    }


    const inputClass = 'w-full min-w-0 rounded-design-control border border-input px-3 py-2.5 text-foreground outline-none focus:border-primary '+(referenceForm?'bg-card':'bg-background')
    const stats = account?.available ? [
        { key: 'quota' as const, value: account.quota },
        { key: 'delivered' as const, value: account.summary.delivered },
        { key: 'credited' as const, value: account.summary.credited },
        { key: 'remaining' as const, value: account.summary.remaining },
        { key: 'studentCancelled' as const, value: account.summary.student_cancelled },
        { key: 'teacherCancelled' as const, value: account.summary.teacher_cancelled },
        { key: 'nonTeachingDays' as const, value: account.summary.non_teaching_days },
        { key: 'makeups' as const, value: account.summary.makeups },
    ] : []

    return (
        <section className={referenceForm?"bg-card text-card-foreground rounded-design-control shadow-design border border-border p-8 space-y-8":"rounded-design-group border border-border bg-card p-6 sm:p-8 text-card-foreground space-y-6"}>
            <header className="space-y-1">
                <h2 className="text-xl font-bold">{t('heading')}</h2>
                <p className="text-sm text-muted-foreground">{t('description')}</p>
            </header>
            {loading ? <p className="text-muted-foreground">{t('loading')}</p> :
                error ? <div className="space-y-3">
                    <p role="alert" className="text-error">{errorCode === 'year' ? t('loadYearFailed') : t('loadFailed')}{/^\d{3}$/.test(errorCode) ? ' (HTTP ' + errorCode + ')' : ''}</p>
                    <button type="button" className="rounded-design-control border border-border px-4 py-2 font-semibold" onClick={() => setReload(n => n + 1)}>{t('retry')}</button>
                </div> :
                !account?.available ? <p className="text-muted-foreground">{t('noContract')}</p> : (
                    <>
                        <ReferenceFormGroup enabled={referenceForm}>
                        <div className="flex flex-wrap gap-3 items-end justify-between">
                            <p className="text-sm font-semibold">{t('yearPeriod', {
                                start: toGermanDate(account.year_start), end: toGermanDate(account.year_end)
                            })}</p>
                            {account.available_years.length > 1 && (
                                <label className="text-sm font-medium space-y-1">
                                    <span className="block text-muted-foreground">{t('selectYear')}</span>
                                    <select className={inputClass} value={account.year_start}
                                        onChange={event => setYear(event.target.value)}>
                                        {account.available_years.map(yr =>
                                            <option key={yr} value={yr}>{toGermanDate(yr)}</option>)}
                                    </select>
                                </label>
                            )}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                            {stats.map(item => (
                                <div key={item.key} className={"rounded-design-control border border-border p-3 "+(referenceForm?"bg-card":"bg-background")}>
                                    <p className="text-xs text-muted-foreground">{t(item.key)}</p>
                                    <p className="text-2xl font-bold mt-1">{item.value}</p>
                                </div>
                            ))}
                        </div>
                        <p className="text-xs text-muted-foreground">{t('unitHint', { minutes: account.lesson_minutes })}</p>
                        {account.summary.unclassified > 0 && (
                            <p className="rounded-design-control border border-border bg-muted/50 p-3 text-sm"
                                role="status">
                                {t('unknownCount', { count: account.summary.unclassified })}
                            </p>
                        )}
                        </ReferenceFormGroup>
                        {!readOnly && (
                            <div className={referenceForm?"rounded-design-control border border-border bg-muted p-6 grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch":"grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch"}>
                                <form onSubmit={saveQuota} className={referenceForm?"flex min-w-0 flex-col gap-3":"rounded-design-control border border-border p-4 flex min-w-0 flex-col gap-3"}>
                                    <h3 className="flex min-h-6 items-center font-semibold">{t('editQuota')}</h3>
                                    <label className="block text-sm space-y-1">
                                        {t('quota')}
                                        <input className={inputClass} type="number" min={1} max={999}
                                            value={quota} onChange={event => setQuota(event.target.value)} required />
                                    </label>
                                    <label className="block text-sm space-y-1">
                                        {t('reason')}
                                        <input className={inputClass} type="text" maxLength={1000}
                                            value={quotaReason} onChange={event => setQuotaReason(event.target.value)}
                                            required />
                                    </label>
                                    <button type="submit" disabled={busy}
                                        className="mt-auto self-start rounded-design-control bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                                        {t('saveQuota')}
                                    </button>
                                </form>
                                <form onSubmit={saveTaughtTotal} className={referenceForm?"flex min-w-0 flex-col gap-3":"rounded-design-control border border-border p-4 flex min-w-0 flex-col gap-3"}>
                                    <div className="flex min-h-6 items-center gap-2">
                                        <h3 className="font-semibold">{t('editTaughtTotal')}</h3>
                                        <details className="relative shrink-0">
                                            <summary className="flex h-6 w-6 cursor-pointer list-none items-center justify-center rounded-design-control text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"
                                                aria-label={t('taughtTotalHint')}>
                                                <Info size={17} aria-hidden="true" />
                                            </summary>
                                            <div className="absolute right-0 top-full z-10 mt-1 w-64 max-w-[70vw] rounded-design-control border border-border bg-card p-3 text-xs text-card-foreground shadow-design">
                                                {t('taughtTotalHint')}
                                            </div>
                                        </details>
                                    </div>
                                    <label className="block text-sm space-y-1">
                                        {t('delivered')}
                                        <input className={inputClass} type="number" min={0} max={9999}
                                            value={taughtTotal} onChange={event => setTaughtTotal(event.target.value)} required />
                                    </label>
                                    <button type="submit" disabled={busy}
                                        className="mt-auto self-start rounded-design-control bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                                        {t('saveTaughtTotal')}
                                    </button>
                                </form>
                            </div>
                        )}
                        {!readOnly && (
                            <form onSubmit={addAbsence} className={referenceForm?"rounded-design-control border border-border bg-muted p-6 space-y-4":"rounded-design-control border border-border p-4 space-y-3"}>
                                <h3 className="font-semibold">{t('addAbsence')}</h3>
                                <p className="text-xs text-muted-foreground">{t('absenceHint')}</p>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <label className="block text-sm space-y-1">
                                        {t('adjustmentDate')}
                                        <input className={inputClass} type="text" inputMode="numeric"
                                            placeholder={t('dateFormatHint')} required
                                            pattern="[0-9]{2}[.][0-9]{2}[.][0-9]{4}"
                                            value={absenceDate} onChange={event => setAbsenceDate(event.target.value)} />
                                    </label>
                                    <label className="block text-sm space-y-1">
                                        {t('absenceKind')}
                                        <select className={inputClass} value={absenceKind}
                                            onChange={event => setAbsenceKind(event.target.value as ManualAbsence['kind'])}>
                                            <option value="student_cancelled">{t('student_cancelled')}</option>
                                            <option value="teacher_cancelled">{t('teacher_cancelled')}</option>
                    <option value="non_teaching_day">{t('non_teaching_day')}</option>
                                        </select>
                                    </label>
                                    <label className="block text-sm space-y-1">
                                        {t('optionalComment')}
                                        <input className={inputClass} type="text" maxLength={1000}
                                            value={absenceComment} onChange={event => setAbsenceComment(event.target.value)} />
                                    </label>
                                </div>
                                <button type="submit" disabled={busy}
                                    className="rounded-design-control bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                                    {t('addAbsenceButton')}
                                </button>
                            </form>
                        )}
                        {feedback && !readOnly && (
                            <p role="status" aria-live="polite" className="text-sm font-semibold">{feedback}</p>
                        )}
                        <div className={referenceForm?"rounded-design-control border border-border bg-muted p-6 space-y-4":"space-y-3"}>
                            <h3 className="font-semibold">{t('timeline')}</h3>
                            {account.entries.length === 0 && account.adjustments.length === 0 && account.manual_absences.length === 0
                                ? <p className="text-sm text-muted-foreground">{t('noEntries')}</p>
                                : (
                                    <div className="space-y-3">
                                        {account.entries.map(entry => {
                                            const classifiable = (entry.status === 'cancelled' ||
                                                entry.status === 'no_show' ||
                                                (entry.status === 'completed' && entry.lesson_type === 'makeup'))
                                            return (
                                                <article key={entry.id} className="rounded-design-control border border-border p-3 space-y-1">
                                                    <div className="flex flex-wrap justify-between gap-2">
                                                        <p className="font-semibold text-sm">
                                                            {toGermanDate(entry.date)} · {t(entry.lesson_type === 'makeup'
                                                                ? 'makeupLesson' : entry.status)}
                                                        </p>
                                                        <p className="text-sm text-muted-foreground">
                                                            {t('creditedEntry', { count: entry.credited })}
                                                        </p>
                                                    </div>
                                                    {entry.kind && <p className="text-sm text-muted-foreground">{t(entry.kind)}</p>}
                                                    {entry.reason && <p className="text-sm text-muted-foreground whitespace-pre-wrap">{entry.reason}</p>}
                                                    {!readOnly && classifiable && (
                                                        <ClassificationEditor referenceForm={referenceForm} key={entry.id + ':' + entry.kind}
                                                            entry={entry} disabled={busy}
                                                            onSave={async (row, kind, reason) => {
                                                                await submit({ action: 'classify', lesson_id: row.id, kind, reason })
                                                            }}/>
                                                    )}
                                                    {readOnly && classifiable && !entry.kind &&
                                                        <p className="text-xs text-muted-foreground">{t('unclassified')}</p>}
                                                </article>
                                            )
                                        })}
                                        {account.manual_absences.map(item => (
                                            <article key={item.id} className="rounded-design-control border border-border p-3 space-y-2">
                                                {readOnly ? (
                                                    <>
                                                        <p className="font-semibold text-sm">{toGermanDate(item.date)} · {t(item.kind)}</p>
                                                        {item.comment && <p className="text-sm whitespace-pre-wrap">{item.comment}</p>}
                                                    </>
                                                ) : (
                                                    <ManualAbsenceEditor referenceForm={referenceForm} key={item.id}
                                                        item={item} disabled={busy}
                                                        onSave={async (record, date, kind, comment) =>
                                                            submit({
                                                                action: 'update_absence', absence_id: record.id,
                                                                date, kind, comment: comment.trim()
                                                            })}
                                                        onDelete={async record => submit({
                                                            action: 'delete_absence', absence_id: record.id
                                                        })}
                                                    />
                                                )}
                                            </article>
                                        ))}
                                        {account.adjustments.map(item => (
                                            <article key={item.id} className="rounded-design-control border border-border p-3">
                                                <p className="font-semibold text-sm">{toGermanDate(item.date)} · {t('adjustment')}</p>
                                                <p className="text-sm text-muted-foreground">
                                                    {t('adjustmentValues', {
                                                        delivered: item.delivered_delta, credited: item.credited_delta
                                                    })}
                                                </p>
                                                <p className="text-sm whitespace-pre-wrap">{item.reason}</p>
                                            </article>
                                        ))}
                                    </div>
                                )}
                        </div>
                    </>
                )}
        </section>
    )
}
