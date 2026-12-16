'use client'

import {useEffect, useRef, useState} from 'react'
import {useLocale, useTranslations} from 'next-intl'
import {Button} from '@/components/ui/button'
import ContractDocumentPreview, {downloadContractFile} from '@/components/ContractDocumentPreview'
import ReferenceFormGroup from '@/components/ReferenceFormGroup'
import api from '@/services/api'

type Kind = 'contract' | 'withdrawal' | 'terms'
type Archive = {id: string; signed_at: string; terms_version: string}
type ArchiveList = {terms: {version: string} | null; documents: Archive[]}

export default function StudentSelfContractDocuments({studentId, referenceForm = false, apiRoot}: {studentId: string; referenceForm?: boolean; apiRoot?: string}) {
    const t = useTranslations('ContractDocuments')
    const locale = useLocale()
    const [data, setData] = useState<ArchiveList | null>(null)
    const [error, setError] = useState(false)
    const [busy, setBusy] = useState(false)
    const [file, setFile] = useState<File | null>(null)
    const [reload, setReload] = useState(0)
    const dialog = useRef<HTMLDialogElement>(null)
    const root = apiRoot || '/students/' + encodeURIComponent(studentId) + '/'
    useEffect(() => {
        let active = true
        setData(null); setError(false)
        api.get(root + 'contract-documents/').then(({data}) => {if (active) setData(data)})
            .catch(() => {if (active) setError(true)})
        return () => {active = false}
    }, [root, reload])
    useEffect(() => {
        if (file && dialog.current && !dialog.current.open) dialog.current.showModal()
    }, [file])
    async function open(kind: Kind, id?: string) {
        setBusy(true); setError(false)
        try {
            const path = id ? 'contract-documents/' + encodeURIComponent(id) + '/' + kind + '/' : 'contract-terms/'
            const {data: blob} = await api.get<Blob>(root + path, {responseType: 'blob'})
            setFile(new File([blob], t(kind) + '.pdf', {type: 'application/pdf'}))
        } catch {setError(true)} finally {setBusy(false)}
    }
    return <section className="bg-card text-card-foreground rounded-design-control shadow-design border border-border p-3 sm:p-8 space-y-6">
        <h2 className="text-xl font-bold">{t('heading')}</h2>
        {error && <div role="alert" className="space-y-2"><p className="text-error">{t('previewFailed')}</p><Button variant="outline" onClick={() => setReload(n => n + 1)}>{t('retry')}</Button></div>}
        {!data && !error && <p role="status">{t('loading')}</p>}
        {data && <ReferenceFormGroup enabled={referenceForm}>
            {data.terms && <Button variant="outline" disabled={busy} onClick={() => void open('terms')}>{t('terms')} · {data.terms.version}</Button>}
            {!data.documents.length ? <p className="text-sm text-muted-foreground">{t('noDocuments')}</p> : data.documents.map(doc => <div key={doc.id} className="space-y-2 border-t border-border pt-3">
                <p className="font-semibold">{t('signedDocument')} · {new Date(doc.signed_at).toLocaleDateString(locale)}</p>
                <div className="flex flex-wrap gap-2">{(['contract','withdrawal','terms'] as const).map(kind => <Button key={kind} variant="outline" disabled={busy} onClick={() => void open(kind, doc.id)}>{t(kind)}</Button>)}</div>
            </div>)}
        </ReferenceFormGroup>}
        {file && <dialog ref={dialog} onClose={() => setFile(null)} aria-label={file.name} className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none bg-card text-card-foreground p-0">
            <div className="flex h-full min-h-0 flex-col"><header className="flex shrink-0 items-center justify-between gap-2 border-b border-border p-2">
                <span className="min-w-0 truncate font-semibold">{file.name}</span>
                <div className="flex shrink-0 gap-2"><Button variant="outline" onClick={() => downloadContractFile(file)}>{t('download')}</Button><Button variant="outline" onClick={() => dialog.current?.close()}>{t('close')}</Button></div>
            </header><div className="min-h-0 flex-1 overflow-y-auto bg-muted px-2 py-3 sm:px-4"><ContractDocumentPreview file={file} disabled /></div></div>
        </dialog>}
    </section>
}
