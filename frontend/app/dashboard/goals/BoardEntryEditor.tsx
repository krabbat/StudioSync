'use client'

import { ClearableSearchInput } from '@/components/ui/search-input'
import { useEffect, useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { Plus, X } from 'lucide-react'
import { toast } from 'react-hot-toast'
import api from '@/services/api'
import BoardDialog from './BoardDialog'
import RepertoireFields, {blankRepertoire, repertoireName} from './RepertoireFields'
import {
    ENTRIES, PRIORITIES, STATUSES, STUDENTS, STUDENT_CATEGORIES, button, categoryLabel, control, fetchProfile,
    primary, type Detail, type Material, type Profile, type Student,
} from './board'

export default function BoardEntryEditor({ detail, profile, students, initialStudent, initialCategory, staff, saved, close }: {
    detail?: Detail; profile?: Profile; students: Student[]; initialStudent: string; initialCategory?: string;
    staff: boolean; saved: (entry: Detail) => void; close: () => void
}) {
    const t = useTranslations('LessonBoard')
    const rt = useTranslations('Repertoire')
    const [student, setStudent] = useState(initialStudent)
    const [loadedProfile, setLoadedProfile] = useState(profile)
    const [category, setCategory] = useState(initialCategory || detail?.category || '')
    const [title, setTitle] = useState(detail?.title || '')
    const [structured, setStructured] = useState(Boolean(detail?.repertoire) || !detail)
    const [repertoire, setRepertoire] = useState(() => detail?.repertoire ? {
        kind: detail.repertoire.creator.kind, first_name: detail.repertoire.creator.first_name,
        last_name: detail.repertoire.creator.last_name, group_name: detail.repertoire.creator.group_name,
        title: detail.repertoire.title,
    } : blankRepertoire)
    const [description, setDescription] = useState(detail?.description || '')
    const [status, setStatus] = useState(detail?.status || '')
    const [priority, setPriority] = useState(detail?.priority || '')
    const [due, setDue] = useState(detail?.target_date || '')
    const [progress, setProgress] = useState(detail?.progress_percentage?.toString() || '')
    const [materials, setMaterials] = useState(detail?.materials || [])
    const [saving, setSaving] = useState(false)
    const [archive, setArchive] = useState(detail?.archived ?? false)
    const [failure, setFailure] = useState('')

    useEffect(() => {
        if (!student || profile?.id === student || student === 'me') return
        const abort = new AbortController()
        void fetchProfile(student, abort.signal).then(setLoadedProfile, () => {
            if (!abort.signal.aborted) setFailure(t('loadFailed'))
        })
        return () => abort.abort()
    }, [student, profile?.id, t])

    const selectedProfile = profile?.id === student || student === 'me' ? profile : loadedProfile?.id === student ? loadedProfile : undefined
    const categories = (selectedProfile?.categories ?? []).filter((item) =>
        item.key !== 'archive' && (staff
            ? !detail || item.is_private === detail.is_private
            : STUDENT_CATEGORIES.includes(item.key)))
    const selected = categories.find((item) => item.id === category)
    const canManage = Boolean(staff && selectedProfile?.can_manage)
    const retired = Boolean(canManage && detail?.category && !categories.some((item) => item.id === detail.category))
    const pieceCategory = ['currentPieces','plannedPieces','wishes'].includes(selected?.key || detail?.category_key || '')
    const useStructured = canManage && pieceCategory && structured
    const entryTitle = useStructured ? repertoireName(repertoire) + ' – ' + repertoire.title.trim() : title
    const validTitle = useStructured ? Boolean(repertoireName(repertoire) && repertoire.title.trim() && entryTitle.length <= 200) : Boolean(title.trim())
    const canSubmit = Boolean(student && validTitle && (detail || (selected && (!staff || canManage))) && (!retired || archive || selected))

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!canSubmit || saving) return
        setSaving(true)
        setFailure('')
        const payload: Record<string, unknown> = { title: entryTitle, description }
        if (useStructured) payload.repertoire_data = repertoire
        else if (canManage && detail?.repertoire) payload.repertoire_data = null
        if (!detail && staff) payload.student = student
        if (!detail || (category && category !== detail.category)) payload.category = category
        if (staff) {
            Object.assign(payload, {
                status, priority, target_date: due || null,
                progress_percentage: progress === '' ? null : Number(progress), archived: archive,
            })
            if (canManage) payload.material_ids = materials.map((item) => item.id)
        }
        try {
            const response = detail
                ? await api.patch<Detail>(`${ENTRIES}${detail.id}/`, payload)
                : await api.post<Detail>(ENTRIES, payload)
            toast.success(t('saved'))
            saved(response.data)
        } catch {
            setFailure(t('saveFailed'))
        } finally {
            setSaving(false)
        }
    }

    return (
        <BoardDialog title={detail ? t('editEntry') : t('newEntry')} close={close}>
            <form onSubmit={submit} className="space-y-4">
                {!detail && staff && !profile && <label className="grid gap-1 text-sm font-medium">
                    {t('student')}
                    <select className={control} required value={student} onChange={(event) => {
                        setStudent(event.target.value)
                        setCategory('')
                        setMaterials([])
                        setRepertoire(blankRepertoire)
                        setFailure('')
                    }}>
                        <option value="">{t('chooseStudent')}</option>
                        {students.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
                    </select>
                </label>}
                {(canManage || !detail) && <label className="grid gap-1 text-sm font-medium">
                    {t('category')}
                    <select className={control} required={!detail} value={selected ? category : ''} onChange={(event) => setCategory(event.target.value)}>
                        <option value="">{detail ? t('keepCategory') : t('chooseCategory')}</option>
                        {categories.map((item) => <option key={item.id} value={item.id}>{categoryLabel(t, item)}</option>)}
                    </select>
                </label>}
                {canManage && pieceCategory && detail && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={structured} onChange={e=>setStructured(e.target.checked)}/>{rt('structured')}</label>}
                {useStructured && selectedProfile ? <RepertoireFields student={selectedProfile.id} value={repertoire} changed={setRepertoire} materials={materials} addMaterial={m=>setMaterials(old=>old.some(item=>item.id===m.id)?old:[...old,m])}/> :
                    <label className="grid gap-1 text-sm font-medium">{t('entryTitle')}<input className={control} required maxLength={200} value={title} onChange={event=>setTitle(event.target.value)}/></label>}
                {staff && !detail && selectedProfile && !canManage && <p role="status" className="text-sm text-secondary-foreground">{t('accessDenied')}</p>}
                {(detail?.is_private || selected?.is_private) && <p className="rounded-design-control bg-warning-soft px-3 py-2 text-sm text-warning">{t('privateEntry')}</p>}
                <label className="grid gap-1 text-sm font-medium">
                    {t('description')}
                    <textarea rows={4} className={control} value={description} onChange={(event) => setDescription(event.target.value)} />
                </label>
                {staff && <div className="grid grid-cols-2 gap-3">
                    <label className="grid gap-1 text-sm font-medium">
                        {t('status')}
                        <select className={control} value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
                            <option value="">{t('unset')}</option>
                            {STATUSES.map((item) => <option value={item} key={item}>{t(`statuses.${item}`)}</option>)}
                        </select>
                    </label>
                    <label className="grid gap-1 text-sm font-medium">
                        {t('priority')}
                        <select className={control} value={priority} onChange={(event) => setPriority(event.target.value as typeof priority)}>
                            <option value="">{t('unset')}</option>
                            {PRIORITIES.map((item) => <option value={item} key={item}>{t(`priorities.${item}`)}</option>)}
                        </select>
                    </label>
                    <label className="grid min-w-0 gap-1 text-sm font-medium">
                        {t('targetDate')}
                        <input type="date" className={control} value={due} onChange={(event) => setDue(event.target.value)} />
                    </label>
                    <label className="grid gap-1 text-sm font-medium">
                        {t('progress')}
                        <input type="number" className={control} min={0} max={100} value={progress} onChange={(event) => setProgress(event.target.value)} />
                    </label>
                </div>}
                {staff && detail && <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
                    <input type="checkbox" checked={archive} onChange={(event) => setArchive(event.target.checked)} />
                    {t('archived')}
                </label>}
                {canManage && selectedProfile && <MaterialPicker student={selectedProfile.id} selected={materials} changed={setMaterials} />}
                {failure && <p role="alert" className="text-sm text-error">{failure}</p>}
                <div className="flex flex-wrap justify-end gap-2">
                    <button className={button} type="button" onClick={close}>{t('cancel')}</button>
                    <button className={primary} type="submit" disabled={!canSubmit || saving}>{t('save')}</button>
                </div>
            </form>
        </BoardDialog>
    )
}

function MaterialPicker({ student, selected, changed }: {
    student: string; selected: Material[]; changed: (materials: Material[]) => void
}) {
    const t = useTranslations('LessonBoard')
    const [open, setOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [result, setResult] = useState<Material[]>([])
    const [loading, setLoading] = useState(false)
    const [failed, setFailed] = useState(false)

    useEffect(() => {
        if (!open) return
        const abort = new AbortController()
        const timer = window.setTimeout(async () => {
            setLoading(true)
            setFailed(false)
            try {
                const response = await api.get<Material[]>(`${STUDENTS}${student}/materials/`, {
                    signal: abort.signal, params: { search: query },
                })
                setResult(response.data)
            } catch {
                if (!abort.signal.aborted) setFailed(true)
            } finally {
                if (!abort.signal.aborted) setLoading(false)
            }
        }, 200)
        return () => { abort.abort(); window.clearTimeout(timer) }
    }, [open, query, student])

    return <section className="space-y-2" aria-label={t('categories.materials')}>
        <button type="button" className={button} onClick={() => setOpen(!open)} aria-expanded={open}>
            <Plus size={16} />{t('linkMaterial')}
        </button>
        {selected.length > 0 && <ul className="space-y-1">
            {selected.map((item) => <li key={item.id} className="flex min-h-10 items-center gap-2 rounded-design-control bg-muted px-2 text-sm">
                <span className="min-w-0 flex-1 break-words">{item.title}</span>
                <button type="button" className="grid size-10 shrink-0 place-items-center" aria-label={t('unlinkMaterial', { title: item.title })}
                    onClick={() => changed(selected.filter((old) => old.id !== item.id))}><X size={17} /></button>
            </li>)}
        </ul>}
        {open && <div className="space-y-2 rounded-design-control border p-2">
            <ClearableSearchInput type="search" className={`${control} w-full`} aria-label={t('searchMaterial')} placeholder={t('searchMaterial')}
                value={query} onChange={(event) => setQuery(event.target.value)}  onClear={()=>setQuery('')}/>
            {loading ? <p className="text-sm">{t('loading')}</p>
                : failed ? <p role="alert" className="text-sm text-error">{t('loadFailed')}</p>
                    : result.length === 0 ? <p className="text-sm">{t('noMaterials')}</p>
                        : <ul className="max-h-44 overflow-y-auto">
                            {result.map((item) => <li key={item.id}>
                                <button type="button" className="flex min-h-10 w-full items-center gap-2 px-2 text-left text-sm hover:bg-accent disabled:opacity-50"
                                    disabled={selected.some((old) => old.id === item.id)} onClick={() => changed([...selected, item])}>
                                    <Plus size={16} className="shrink-0" /><span className="break-all">{item.title}</span>
                                </button>
                            </li>)}
                        </ul>}
        </div>}
    </section>
}
