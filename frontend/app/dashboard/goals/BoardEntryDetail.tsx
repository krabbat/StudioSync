'use client'

import Link from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'
import { useEffect, useState, type FormEvent } from 'react'
import { Archive, FileText, Lock, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { toast } from 'react-hot-toast'
import api from '@/services/api'
import BoardDialog from './BoardDialog'
import BoardEntryEditor from './BoardEntryEditor'
import { ENTRIES, button, control, entryCategory, materialHref, primary, type Detail, type Profile } from './board'

export default function BoardEntryDetail({ id, profile, staff, changed, close }: {
    id: string; profile: Profile; staff: boolean; changed: () => void; close: () => void
}) {
    const t = useTranslations('LessonBoard')
    const format = useFormatter()
    const [entry, setEntry] = useState<Detail>()
    const [failed, setFailed] = useState(false)
    const [editing, setEditing] = useState(false)
    const [comment, setComment] = useState('')
    const [editingComment, setEditingComment] = useState('')
    const [busy, setBusy] = useState(false)
    const [confirmDelete, setConfirmDelete] = useState(false)
    const endpoint = `${ENTRIES}${id}/`

    useEffect(() => {
        const abort = new AbortController()
        void api.get<Detail>(endpoint, { signal: abort.signal }).then(({ data }) => {
            if (data.student === profile.id) setEntry(data)
            else setFailed(true)
        }, () => { if (!abort.signal.aborted) setFailed(true) })
        return () => abort.abort()
    }, [endpoint, profile.id])

    if (!entry) {
        return <BoardDialog title={t('entry')} close={close}><p role={failed ? 'alert' : 'status'}>{t(failed ? 'loadFailed' : 'loading')}</p></BoardDialog>
    }

    async function changeArchive() {
        if (!entry || busy) return
        if (entry.archived && entry.category && !profile.categories.some((item) => item.id === entry.category)) {
            setEditing(true)
            return
        }
        setBusy(true)
        try {
            const response = await api.patch<Detail>(endpoint, { archived: !entry.archived })
            setEntry(response.data)
            toast.success(t('saved'))
            changed()
        } catch {
            toast.error(t('saveFailed'))
        } finally {
            setBusy(false)
        }
    }

    async function remove() {
        if (busy) return
        setBusy(true)
        try {
            await api.delete(endpoint)
            toast.success(t('deleted'))
            changed()
            close()
        } catch {
            toast.error(t('deleteFailed'))
        } finally {
            setBusy(false)
        }
    }

    async function saveComment(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!comment.trim() || busy) return
        setBusy(true)
        const url = `${endpoint}comments/`
        try {
            await (editingComment ? api.patch(`${url}${editingComment}/`, { text: comment }) : api.post(url, { text: comment }))
            const response = await api.get<Detail>(endpoint)
            setEntry(response.data)
            setComment('')
            setEditingComment('')
            changed()
        } catch {
            toast.error(t('saveFailed'))
        } finally {
            setBusy(false)
        }
    }

    if (editing) return <BoardEntryEditor detail={entry} profile={profile} students={[]} initialStudent={profile.id}
        staff={staff} close={() => setEditing(false)} saved={(data) => {
            setEntry(data)
            setEditing(false)
            changed()
        }} />

    return <BoardDialog title={entry.title} close={close}>
        <div className="space-y-2 text-sm text-secondary-foreground">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold">{entryCategory(t, entry)}</span>
                {entry.archived && <span>{t('archived')}</span>}
                {entry.is_private && <span className="inline-flex items-center gap-1 text-warning"><Lock size={15} />{t('privateEntry')}</span>}
            </p>
            <p>{entry.author_name && `${entry.author_name} · `}{format.dateTime(new Date(entry.created_at), { dateStyle: 'medium' })}</p>
            {entry.status && <p>{t('statusWithValue', { value: t(`statuses.${entry.status}`) })}</p>}
            {entry.priority && <p>{t('priorityWithValue', { value: t(`priorities.${entry.priority}`) })}</p>}
            {entry.target_date && <p>{t('dueWithValue', { value: format.dateTime(new Date(`${entry.target_date}T12:00:00`), { dateStyle: 'medium' }) })}</p>}
            {entry.achieved_date && <p>{t('achievedWithValue', { value: format.dateTime(new Date(`${entry.achieved_date}T12:00:00`), { dateStyle: 'medium' }) })}</p>}
            {entry.progress_percentage !== null && <p>{t('progressWithValue', { value: format.number(entry.progress_percentage / 100, { style: 'percent' }) })}</p>}
        </div>
        {entry.description && <p className="whitespace-pre-wrap break-words text-sm text-foreground">{entry.description}</p>}
        {entry.materials.length > 0 && <section>
            <h3 className="text-sm font-semibold">{t('categories.materials')}</h3>
            <ul>{entry.materials.map((item) => <li key={item.id}>
                <Link className="inline-flex min-h-10 items-center gap-2 text-sm text-primary-text hover:underline" href={materialHref({ resource: item.id })}>
                    <FileText size={16} className="shrink-0" />{item.title}
                </Link>
            </li>)}</ul>
        </section>}
        {entry.editable && <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={busy} onClick={() => setEditing(true)}><Pencil size={16} />{t('editEntry')}</button>
            {staff && <button type="button" className={button} disabled={busy} onClick={changeArchive}>
                {entry.archived ? <RotateCcw size={16} /> : <Archive size={16} />}{t(entry.archived ? 'restoreEntry' : 'archiveEntry')}
            </button>}
            {staff && <button type="button" className={button} disabled={busy} onClick={() => setConfirmDelete(true)}><Trash2 size={16} />{t('deleteEntry')}</button>}
        </div>}
        {confirmDelete && <div className="space-y-2 rounded-design-control border border-error/30 bg-error-soft p-3" role="alert">
            <p className="text-sm">{t('confirmDeleteEntry')}</p>
            <div className="flex flex-wrap gap-2">
                <button type="button" className={button} disabled={busy} onClick={() => setConfirmDelete(false)}>{t('cancel')}</button>
                <button type="button" className={button} disabled={busy} onClick={remove}>{t('deleteEntry')}</button>
            </div>
        </div>}
        <section className="space-y-3 border-t pt-3">
            <h3 className="text-sm font-semibold">{t('comments')}</h3>
            <ul className="space-y-2">
                {entry.comments.map((item) => <li key={item.id} className="rounded-design-control bg-muted px-3 py-2 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                        <p className="grow text-xs font-medium text-secondary-foreground">
                            {item.author_name && `${item.author_name} · `}{format.dateTime(new Date(item.created_at), { dateStyle: 'medium', timeStyle: 'short' })}
                        </p>
                        {item.editable && <button type="button" className={button} disabled={busy} onClick={() => {
                            setComment(item.text)
                            setEditingComment(item.id)
                        }}><Pencil size={14} />{t('editComment')}</button>}
                    </div>
                    <p className="whitespace-pre-wrap break-words">{item.text}</p>
                </li>)}
            </ul>
            <form onSubmit={saveComment} className="space-y-2">
                <label className="grid gap-1 text-sm font-medium">
                    {t(editingComment ? 'editComment' : 'newComment')}
                    <textarea className={control} rows={2} value={comment} onChange={(event) => setComment(event.target.value)} />
                </label>
                <div className="flex flex-wrap gap-2">
                    {editingComment && <button type="button" className={button} onClick={() => {
                        setComment('')
                        setEditingComment('')
                    }}>{t('cancel')}</button>}
                    <button className={primary} type="submit" disabled={busy || !comment.trim()}>{t('saveComment')}</button>
                </div>
            </form>
        </section>
    </BoardDialog>
}
