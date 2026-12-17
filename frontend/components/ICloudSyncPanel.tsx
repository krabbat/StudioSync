'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Archive, RotateCcw, Trash2 } from 'lucide-react'
import ICloudHistoryPanel from '@/components/ICloudHistoryPanel'
import { toast } from 'react-hot-toast'
import api from '@/services/api'

type LinkedSeries = {
    id: string; uid: string; title: string; student: string | null;
    student_name: string; error: string; occurrences: number; requires_assignment: boolean; dismissed: boolean; notice_key: string
}
type StudentChoice = { id: string; name: string; contract_start_date: string | null }
type SyncPayload = {
    imported: number; exported: number; cancelled?: number; unassigned: number; conflicts: number;
    students: StudentChoice[]; series: LinkedSeries[]
}

export default function ICloudSyncPanel({ enabled, syncCalendarUrl, absenceCalendarUrl }: { enabled: boolean; syncCalendarUrl?: string; absenceCalendarUrl?: string }) {
    const noticeT = useTranslations('ICloudNotices')
    const [rows, setRows] = useState<LinkedSeries[]>([])
    const [students, setStudents] = useState<StudentChoice[]>([])
    const [studentsLoading, setStudentsLoading] = useState(true)
    const [studentsError, setStudentsError] = useState(false)
    const [assigning, setAssigning] = useState<string | null>(null)
    const [resolving, setResolving] = useState<string | null>(null)
    const [choices, setChoices] = useState<Record<string, string>>({})
    const [last, setLast] = useState<SyncPayload | null>(null)

    const list = useCallback(async () => {
        setStudentsLoading(true)
        setStudentsError(false)
        try {
            const { data } = await api.get<{ series: LinkedSeries[]; students: StudentChoice[] }>(
                '/core/calendar/icloud/series/'
            )
            setRows(data.series || [])
            setStudents(data.students || [])
        } catch {
            setStudentsError(true)
        } finally {
            setStudentsLoading(false)
        }
    }, [])

    useEffect(() => {
        if (enabled) void list()
    }, [enabled, list])

    const assign = async (seriesId: string) => {
        const student = choices[seriesId]
        if (!student) return toast.error('Bitte einen Schüler auswählen.')
        setAssigning(seriesId)
        try {
            const { data } = await api.post<SyncPayload>(
                '/core/calendar/icloud/series/' + seriesId + '/assign/',
                { student }
            )
            setRows(data.series || [])
            setStudents(data.students || [])
            setLast(data)
            toast.success('Schüler zugeordnet und Termine synchronisiert.')
        } catch (error: any) {
            toast.error(error?.response?.data?.detail || 'Zuordnung fehlgeschlagen.')
        } finally {
            setAssigning(null)
        }
    }

    const resolve = async (seriesId: string, prefer: 'apple' | 'studiosync') => {
        setResolving(seriesId)
        try {
            const { data } = await api.post<SyncPayload>(
                '/core/calendar/icloud/series/' + seriesId + '/resolve/', { prefer }
            )
            setRows(data.series || [])
            setStudents(data.students || [])
            setLast(data)
            toast.success(prefer === 'apple' ? 'Apple-Termin übernommen.' : 'StudioSync-Termin nach iCloud übertragen.')
        } catch (error: any) {
            toast.error(error?.response?.data?.detail || 'Kalenderkonflikt konnte nicht gelöst werden.')
        } finally {
            setResolving(null)
        }
    }

    const [noticeBusy, setNoticeBusy] = useState<string | null>(null)
    const notice = async (item: LinkedSeries, action: 'dismiss' | 'restore' | 'delete') => {
        if (action === 'delete' && !window.confirm(noticeT('confirmDelete'))) return
        setNoticeBusy(item.id)
        try {
            const { data } = await api.post<{ series: LinkedSeries[]; students: StudentChoice[] }>(
                '/core/calendar/icloud/series/' + item.id + '/notice/', { action, notice_key: item.notice_key })
            setRows(data.series || [])
            setStudents(data.students || [])
        } catch {
            if (action === 'delete') {
                toast.error(noticeT('deleteFailed'))
                void list()
            } else toast.error('Meldung konnte nicht geändert werden.')
        } finally { setNoticeBusy(null) }
    }
    const pending = rows.filter(item => !item.dismissed && item.requires_assignment)
    const problems = rows.filter(item => !item.dismissed && !item.requires_assignment && item.error)
    const archived = rows.filter(item => item.dismissed)
    const archiveButton = (item: LinkedSeries) => <button type="button" disabled={noticeBusy !== null}
        onClick={() => void notice(item, 'dismiss')} title="Meldung archivieren" aria-label={'Meldung archivieren: ' + item.title}
        className="inline-flex items-center gap-1 text-xs text-secondary-foreground rounded border border-input px-2 py-1 bg-card"><Archive className="h-3.5 w-3.5" /> Archivieren</button>

    const deleteNoticeButton = (item: LinkedSeries) => <button type="button" disabled={noticeBusy !== null || resolving !== null || assigning !== null}
        onClick={() => void notice(item, 'delete')} title={noticeT('delete')} aria-label={noticeT('delete') + ': ' + item.title}
        className="inline-flex items-center gap-1 text-xs text-destructive rounded border border-input px-2 py-1 bg-card"><Trash2 className="h-3.5 w-3.5" /> {noticeT('delete')}</button>

    return (
        <div className="mt-5 space-y-4 border-t border-border pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h4 className="text-sm font-semibold text-foreground">Bidirektionaler Unterrichtskalender</h4>
                    <p className="mt-1 text-xs text-muted-foreground">
                        Hier werden Schülerzuordnungen und Konflikte verwaltet. Den manuellen Abgleich
                        startest du im Terminkalender direkt neben „Drucken“.
                    </p>
                </div>
            </div>

            {last && (
                <div className="rounded-design-control border border-border bg-card p-3 text-sm">
                    <p className="flex items-center gap-2 font-semibold text-foreground">
                        <CheckCircle2 className="h-4 w-4 text-success" /> Letzter Abgleich
                    </p>
                    <p className="mt-1 text-secondary-foreground">
                        {last.imported} importiert · {last.exported} exportiert · {last.cancelled ?? 0} als abgesagt erhalten ·
                        {' '}{last.unassigned} nicht zugeordnet · {last.conflicts} Konflikte
                    </p>
                </div>
            )}

            {enabled && <ICloudHistoryPanel students={students} studentsLoading={studentsLoading} studentsError={studentsError} syncCalendarUrl={syncCalendarUrl} absenceCalendarUrl={absenceCalendarUrl} />}
            <details className="space-y-3 rounded-design-control border border-border p-3">
                <summary className="cursor-pointer text-sm font-semibold text-secondary-foreground">Synchronisationsmeldungen ({pending.length + problems.length})</summary>
            {pending.length > 0 && (
                <div className="space-y-3">
                    <p className="text-sm font-semibold text-warning">
                        Schülerzuordnung erforderlich ({pending.length})
                    </p>
                    {pending.map(item => (
                        <div key={item.id} className="space-y-2 rounded-design-control border border-warning/30 bg-warning-soft p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-sm font-semibold text-foreground">{item.title || 'Ohne Titel'}</p><div className="flex flex-wrap gap-2">{archiveButton(item)}{deleteNoticeButton(item)}</div>
                            </div>
                            <p className="text-xs text-secondary-foreground">{item.uid}</p>
                            <div className="flex flex-wrap gap-2">
                                <select value={choices[item.id] || ''}
                                    onChange={e => setChoices(previous => ({ ...previous, [item.id]: e.target.value }))}
                                    aria-label={'Schüler für ' + item.title}
                                    className="min-w-48 flex-1 rounded-design-control border border-border bg-card px-3 py-2 text-sm">
                                    <option value="">Schüler auswählen</option>
                                    {students.map(student => (
                                        <option key={student.id} value={student.id}>{student.name}</option>
                                    ))}
                                </select>
                                <button type="button" onClick={() => void assign(item.id)}
                                    disabled={assigning !== null || !choices[item.id]}
                                    className="inline-flex items-center gap-2 rounded-design-control bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                                    {assigning === item.id && <Loader2 className="h-4 w-4 animate-spin" />}
                                    Zuordnen
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {problems.length > 0 && (
                <div className="rounded-design-control border border-warning/30 bg-warning-soft p-3 text-xs text-warning">
                    <p className="flex items-center gap-2 font-semibold">
                        <AlertTriangle className="h-4 w-4" /> Kalenderkonflikte
                    </p>
                    {problems.map(item => (
                        <div key={item.id} className="mt-3 space-y-2">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                                <p className="whitespace-pre-line"><strong>{item.title}:</strong> {item.error}</p><div className="flex flex-wrap gap-2">{archiveButton(item)}{deleteNoticeButton(item)}</div>
                            </div>
                            {item.error.includes('Konflikt:') && (
                                <div className="flex flex-wrap gap-2">
                                    <button type="button" disabled={resolving !== null || assigning !== null}
                                        onClick={() => void resolve(item.id, 'apple')}
                                        className="rounded-md border border-warning/40 bg-card px-3 py-1.5 font-semibold disabled:opacity-50">
                                        Apple übernehmen
                                    </button>
                                    <button type="button" disabled={resolving !== null || assigning !== null}
                                        onClick={() => void resolve(item.id, 'studiosync')}
                                        className="rounded-md border border-warning/40 bg-card px-3 py-1.5 font-semibold disabled:opacity-50">
                                        StudioSync übernehmen
                                    </button>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {pending.length + problems.length === 0 && <p className="text-xs text-muted-foreground">Keine offenen Meldungen.</p>}
            </details>
            {archived.length > 0 && <details className="rounded-design-control border border-border p-3 space-y-2">
                <summary className="cursor-pointer text-sm font-medium text-secondary-foreground">Archivierte Meldungen ({archived.length})</summary>
                {archived.map(item => <div key={item.id} className="flex items-center justify-between gap-2 text-sm border-t pt-2">
                    <div><strong>{item.title}</strong><p className="text-xs text-muted-foreground">{item.error}</p></div>
                    <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={noticeBusy !== null} onClick={() => void notice(item, 'restore')}
                            className="inline-flex items-center gap-1 text-xs rounded border px-2 py-1"><RotateCcw className="h-3.5 w-3.5" /> Wiederherstellen</button>
                        {deleteNoticeButton(item)}
                    </div>
                </div>)}
            </details>}
            {enabled && (
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{rows.length} verknüpfte Kalender-Serien / Termine</span>
                    <button type="button" onClick={() => void list()}
                        className="inline-flex items-center gap-1 text-information hover:text-information">
                        <RefreshCw className="h-3.5 w-3.5" /> Übersicht aktualisieren
                    </button>
                </div>
            )}
        </div>
    )
}
