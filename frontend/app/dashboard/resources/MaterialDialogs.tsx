'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2 } from 'lucide-react'
import api from '@/services/api'
import { Button } from '@/components/ui/button'
import { downloadAuthenticatedFile } from '@/lib/utils'
import { fetchAllLibraryPages } from '@/lib/materialLibrary.mjs'
import { materialDownloadName, previewMaterial, safeMaterialLink, type Audience, type MaterialFile, type MaterialFolder } from '@/lib/materialManager'

export function MaterialDialog({ label, close, children, full = false }: {
    label: string; close: () => void; children: ReactNode; full?: boolean
}) {
    const ref = useRef<HTMLDialogElement>(null)
    useEffect(() => {
        const dialog = ref.current
        dialog?.showModal()
        return () => { if (dialog?.open) dialog.close() }
    }, [])
    return <dialog ref={ref} aria-label={label} onCancel={event => {
        event.preventDefault()
        event.stopPropagation()
        close()
    }} className={full
        ? 'fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-muted text-foreground backdrop:bg-black/50'
        : 'm-auto w-[min(94vw,36rem)] max-h-[90dvh] rounded-design-group bg-card p-5 text-foreground shadow-design-raised backdrop:bg-black/55'}>
        {children}
    </dialog>
}

export function MaterialPreview({ file, close }: { file: MaterialFile; close: () => void }) {
    const t = useTranslations('Resources')
    const [media, setMedia] = useState<{ url: string; type: string } | null>(null)
    const [busy, setBusy] = useState(true)
    const [failed, setFailed] = useState(false)
    const link = safeMaterialLink(file.external_url)
    useEffect(() => {
        let alive = true
        let objectUrl: string | undefined
        previewMaterial(file).then(result => {
            objectUrl = result?.url
            if (alive) setMedia(result)
            else if (objectUrl) URL.revokeObjectURL(objectUrl)
        }).catch(() => { if (alive) setFailed(true) })
            .finally(() => { if (alive) setBusy(false) })
        return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
    }, [file])

    let body: ReactNode = <p>{t(failed ? 'msgDownloadFailed' : 'previewUnavailable')}</p>
    if (busy) body = <Loader2 className="animate-spin" aria-label={t('loadingLibrary')} />
    else if (media?.type.startsWith('image/')) body = <img src={media.url} alt={file.title} className="mx-auto max-h-[64dvh]" />
    else if (media?.type.startsWith('audio/')) body = <audio controls src={media.url} className="w-full" />
    else if (media?.type.startsWith('video/')) body = <video controls src={media.url} className="max-h-[64dvh] w-full" />
    else if (media?.type === 'application/pdf') body = <object aria-label={file.title} type="application/pdf"
        data={media.url} className="h-[64dvh] w-full"><p>{t('previewUnavailable')}</p></object>
    else if (link) body = <a href={link} target="_blank" rel="noreferrer" className="break-all text-primary-text">{link}</a>

    return <MaterialDialog label={file.title} close={close}>
        <h2 className="mb-3 break-words text-base font-semibold">{file.title}</h2>
        {body}
        {failed && media && <p role="alert" className="mt-2 text-sm text-error">{t('msgDownloadFailed')}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
            {file.file_url && <Button className="min-h-11" onClick={() => {
                if (file.file_url) void downloadAuthenticatedFile(file.file_url, materialDownloadName(file)).catch(() => setFailed(true))
            }}>{t('download')}</Button>}
            <Button className="min-h-11" variant="outline" onClick={close}>{t('close')}</Button>
        </div>
    </MaterialDialog>
}

export function MaterialSharing({ folder, close, saved }: { folder: MaterialFolder; close: () => void; saved: () => void }) {
    const t = useTranslations('Resources')
    const [audience, setAudience] = useState<Audience>(folder.audience ?? 'inherit')
    const [students, setStudents] = useState<{ id: string; name: string }[]>([])
    const [selected, setSelected] = useState(folder.shared_students ?? [])
    const [query, setQuery] = useState('')
    const [error, setError] = useState(false)
    const [loading, setLoading] = useState(false)
    const [busy, setBusy] = useState(false)
    useEffect(() => {
        let live = true
        if (audience === 'selected') {
            setLoading(true)
            fetchAllLibraryPages(async (page: number) => (await api.get('/students/', { params: { page } })).data)
                .then(result => { if (live) { setStudents(result); setError(false) } })
                .catch(() => { if (live) setError(true) })
                .finally(() => { if (live) setLoading(false) })
        }
        return () => { live = false }
    }, [audience])
    const submit = async () => {
        setBusy(true)
        setError(false)
        try {
            await api.patch('/resources/folders/' + folder.id + '/', {
                audience, shared_students: audience === 'selected' ? selected : [],
            })
            saved()
        } catch { setError(true) }
        finally { setBusy(false) }
    }
    return <MaterialDialog label={t('sharing')} close={busy ? () => {} : close}>
        <h2 className="mb-2 text-base font-semibold">{t('sharing')} · {folder.name}</h2>
        <p className="mb-4 text-sm text-secondary-foreground">{t('sharingHelp')}</p>
        <select aria-label={t('sharing')} value={audience}
            onChange={event => setAudience(event.target.value as Audience)} className="min-h-11 w-full rounded border px-2">
            {audience === 'legacy' && <option value="legacy" disabled>{t('audience_legacy')}</option>}
            {(['inherit', 'admin', 'all', 'selected'] as const).map(value =>
                <option key={value} value={value}>{t('audience_' + value)}</option>)}
        </select>
        {audience === 'selected' && <>
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder={t('searchStudents')}
                className="mt-3 min-h-11 w-full rounded border px-2" />
            <p className="mt-2 text-sm">{t('selectedCount', { count: selected.length })}</p>
            <div className="my-2 max-h-[35dvh] overflow-y-auto">
                {loading ? <Loader2 className="animate-spin" aria-label={t('loadingLibrary')} /> : students
                    .filter(student => student.name.toLowerCase().includes(query.toLowerCase()))
                    .map(student => <label key={student.id} className="flex min-h-11 items-center gap-2 border-b px-1 text-sm">
                        <input type="checkbox" checked={selected.includes(student.id)}
                            onChange={event => setSelected(previous => event.target.checked
                                ? [...previous, student.id] : previous.filter(id => id !== student.id))} />
                        {student.name}
                    </label>)}
            </div>
        </>}
        {error && <p role="alert" className="text-sm text-error">{t('operationFailed')}</p>}
        <div className="mt-4 flex justify-end gap-2">
            <Button className="min-h-11" variant="outline" onClick={close} disabled={busy}>{t('cancel')}</Button>
            <Button className="min-h-11" onClick={submit}
                disabled={busy || audience === 'legacy' || (audience === 'selected' && (loading || !selected.length))}>
                {t('save')}
            </Button>
        </div>
    </MaterialDialog>
}
