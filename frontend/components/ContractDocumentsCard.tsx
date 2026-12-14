'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowLeft, Check, ChevronDown, Download, Eye, FilePlus2, FileText, Info, Mail, Minimize2, Printer, Share2, Upload } from 'lucide-react'
import { toast } from 'react-hot-toast'
import api from '@/services/api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@/components/ui/dialog'
import ContractDocumentPreview, {
    downloadContractFile, pdfFile, printContractFiles,
    type DocumentFiles, type SignatureBoxes, type Signatures,
} from '@/components/ContractDocumentPreview'

type Kind = keyof DocumentFiles
type Mode = 'new' | 'documentation' | 'amendment'
type Signer = { key: string; kind: 'student' | 'guardian'; name: string; email: string; phone: string; address: string }
type Archived = { id: string; signed_at: string; signature_date: string; adjustment_date: string | null; mode: Mode; signer: string; email: string; terms_version: string; digital: boolean }
type Meta = {
    terms: { version: string; sha256: string; updated_at: string } | null
    has_contract: boolean; start: string | null; adjustment: string | null; today: string; student_city: string
    signers: Signer[]; documents: Archived[]
}
type Inputs = { mode: Mode; signer: string; place: string; authority: boolean; early_start: boolean; digital: boolean }
type Preview = { token: string; contract_pdf: string; withdrawal_pdf: string; signature_boxes: SignatureBoxes; terms_version: string; terms_sha256: string; signer: Signer; signature_date: string }
const filenames: Record<Kind, string> = {contract: 'Unterrichtsvertrag.pdf', withdrawal: 'Widerrufsbelehrung.pdf', terms: 'AGB.pdf'}
const kinds: Kind[] = ['contract', 'withdrawal', 'terms']
const blankSignatures: Signatures = {customer: '', teacher: ''}
const fieldClass = 'block w-full min-w-0 box-border rounded-design-control border border-input bg-card px-4 py-3 text-foreground focus:border-primary focus:outline-none'

function errorText(error: unknown, fallback: string, layoutFallback?: string) {
    const data = (error as {response?: {data?: unknown}})?.response?.data
    if (layoutFallback && data && typeof data === 'object' && 'code' in data &&
        String(data.code) === 'contract_layout_too_long') return layoutFallback
    if (typeof data === 'string') return data
    if (Array.isArray(data)) return data.filter(x => typeof x === 'string').join(' ') || fallback
    if (data && typeof data === 'object') {
        return Object.values(data).flat().filter(x => typeof x === 'string').join(' ') || fallback
    }
    return fallback
}

function formatDate(value: string | null, locale: string) {
    if (!value) return '–'
    const d = new Date(value.slice(0, 10) + 'T12:00:00')
    return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString(locale, {day: '2-digit', month: '2-digit', year: 'numeric'})
}

export default function ContractDocumentsCard({studentId, disabled, contractVersion, referenceForm = false}: {
    studentId: string; disabled: boolean; contractVersion: string; referenceForm?: boolean
}) {
    const t = useTranslations('ContractDocuments')
    const common = useTranslations('Common')
    const locale = useLocale()
    const root = '/students/' + encodeURIComponent(studentId) + '/'
    const [meta, setMeta] = useState<Meta | null>(null)
    const [loadError, setLoadError] = useState(false)
    const [loading, setLoading] = useState(true)
    const [version, setVersion] = useState('')
    const [termsFile, setTermsFile] = useState<File | null>(null)
    const uploadInput = useRef<HTMLInputElement>(null)
    const [uploading, setUploading] = useState(false)
    const [screen, setScreen] = useState<'prepare' | 'preview' | 'archive' | null>(null)
    const fullRoot = useRef<HTMLDialogElement>(null)
    const pdfScroll = useRef<HTMLDivElement>(null)
    const [toolbarMenu, setToolbarMenu] = useState<'share' | 'info' | null>(null)
    const toolbarRef = useRef<HTMLDivElement>(null)
    const [menuLeft, setMenuLeft] = useState(8)
    function toggleToolbarMenu(menu: 'share' | 'info', button: HTMLButtonElement) {
        const toolbar = toolbarRef.current?.getBoundingClientRect()
        const anchor = button.getBoundingClientRect()
        if (toolbar) setMenuLeft(Math.max(8, anchor.left - toolbar.left))
        setToolbarMenu(previous => previous === menu ? null : menu)
    }
    const fullscreen = screen === 'preview' || screen === 'archive'
    const [inputs, setInputs] = useState<Inputs>({mode: 'new', signer: '', place: '', authority: false, early_start: false, digital: false})
    const [preview, setPreview] = useState<Preview | null>(null)
    const [archive, setArchive] = useState<Archived | null>(null)
    const [files, setFiles] = useState<DocumentFiles | null>(null)
    const [selected, setSelected] = useState<Kind>('contract')
    const [signatures, setSignatures] = useState<Signatures>(blankSignatures)
    const [received, setReceived] = useState(false)
    const [contractReady, setContractReady] = useState(false)
    const [mailResult, setMailResult] = useState<'sent' | 'copyFailed' | null>(null)
    const sendLock = useRef(false)
    const [busy, setBusy] = useState(false)
    const [sending, setSending] = useState(false)
    const [message, setMessage] = useState('')

    const load = useCallback(async (signal?: AbortSignal) => {
        setLoading(true)
        setLoadError(false)
        try {
            const response = await api.get<Meta>(root + 'contract-documents/', {signal})
            if (!signal?.aborted) {
                setMeta(response.data)
                return response.data
            }
        } catch {
            if (!signal?.aborted) setLoadError(true)
        } finally {
            if (!signal?.aborted) setLoading(false)
        }
    }, [root])

    useEffect(() => {
        const controller = new AbortController()
        void load(controller.signal)
        return () => controller.abort()
    }, [load, contractVersion])

    async function uploadTerms() {
        if (!termsFile || !version.trim()) return
        setUploading(true)
        try {
            const data = new FormData()
            data.append('version', version.trim())
            data.append('pdf', termsFile)
            await api.put(root + 'contract-terms/', data)
            setTermsFile(null)
            setVersion('')
            if (uploadInput.current) uploadInput.current.value = ''
            await load()
            toast.success(t('termsSaved'))
        } catch (error) {
            toast.error(errorText(error, t('failed')))
        } finally {
            setUploading(false)
        }
    }

    function start() {
        if (!meta || disabled || !meta.has_contract || !meta.terms) return
        setInputs({
            mode: meta.start && meta.start < meta.today ? 'documentation' : 'new',
            signer: meta.signers.length === 1 ? meta.signers[0].key : '',
            place: meta.student_city || '', authority: false, early_start: false, digital: false,
        })
        setPreview(null)
        setArchive(null)
        setFiles(null)
        setReceived(false)
        setSignatures(blankSignatures)
        setMessage('')
        setScreen('prepare')
    }

    function update<K extends keyof Inputs>(key: K, value: Inputs[K]) {
        setInputs(previous => ({...previous, [key]: value, ...(key === 'mode' && value === 'documentation' ? {early_start: false} : {})}))
        setMessage('')
    }

    async function generate() {
        setBusy(true)
        setMessage('')
        try {
            const {data} = await api.post<Preview>(root + 'contract-documents/', {...inputs, action: 'preview'})
            const terms = await api.get<Blob>(root + 'contract-terms/', {responseType: 'blob'})
            // Display exactly the approved AGB version that the server bound
            // to the reviewed contract. A changed file requires a new preview.
            const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await terms.data.arrayBuffer()))
            const hex = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
            if (hex !== data.terms_sha256) throw Error(t('changed'))
            setFiles({
                contract: pdfFile(data.contract_pdf, 'Unterrichtsvertrag-Entwurf.pdf'),
                withdrawal: pdfFile(data.withdrawal_pdf, filenames.withdrawal),
                terms: new File([terms.data], filenames.terms, {type: 'application/pdf'}),
            })
            setPreview(data)
            setSelected('contract')
            setSignatures(blankSignatures)
            setReceived(false)
            setContractReady(false)
            setScreen('preview')
        } catch (error) {
            setMessage(error instanceof Error && error.message === t('changed') ? t('changed') : errorText(error, t('failed'), t('layoutTooLong')))
        } finally {
            setBusy(false)
        }
    }

    async function getArchivedFiles(document: Archived): Promise<DocumentFiles> {
        const entries = await Promise.all(kinds.map(async kind => {
            const {data} = await api.get<Blob>(root + 'contract-documents/' + document.id + '/' + kind + '/', {responseType: 'blob'})
            return [kind, new File([data], filenames[kind], {type: 'application/pdf'})] as const
        }))
        return Object.fromEntries(entries) as DocumentFiles
    }

    async function openArchived(document: Archived) {
        setArchive(document)
        setMailResult(null)
        setFiles(null)
        setPreview(null)
        setMessage('')
        setSelected('contract')
        setScreen('archive')
        setBusy(true)
        try {
            setFiles(await getArchivedFiles(document))
        } catch (error) {
            setMessage(errorText(error, t('failed')))
        } finally {
            setBusy(false)
        }
    }

    async function sign() {
        if (!preview || !received || !contractReady || !signatures.customer || !signatures.teacher || busy) return
        setBusy(true)
        setMessage('')
        try {
            const {data} = await api.post<Archived>(root + 'contract-documents/', {
                ...inputs, ...signatures, token: preview.token, action: 'sign', received,
            })
            toast.success(t('signed'))
            setArchive(data)
            setMailResult(null)
            setPreview(null)
            setSignatures(blankSignatures)
            setFiles(null)
            setSelected('contract')
            setScreen('archive')
            await load()
            setFiles(await getArchivedFiles(data))
        } catch (error) {
            setMessage(errorText(error, t('failed'), t('layoutTooLong')))
        } finally {
            setBusy(false)
        }
    }

    async function share(all = false) {
        if (!files) return
        const attachments = all ? kinds.map(k => files[k]) : [files[selected]]
        if (!navigator.share || !navigator.canShare?.({files: attachments})) {
            toast.error(t('shareUnavailable'))
            return
        }
        try {
            await navigator.share({files: attachments, title: t('heading')})
        } catch (error) {
            if (!(error instanceof DOMException && error.name === 'AbortError')) toast.error(t('shareUnavailable'))
        }
    }

    function print() {
        if (files) void printContractFiles(kinds.map(k => files[k]), t('print'), t('loading')).catch(() => toast.error(t('printFailed')))
    }

    async function send() {
        if (!archive?.email || sending || sendLock.current || mailResult) return
        sendLock.current = true
        setSending(true)
        setMessage('')
        try {
            const {data} = await api.post<{sent: boolean; copies_failed: number}>(root + 'contract-documents/' + archive.id + '/send/', {
                email: archive.email, locale: locale === 'en' ? 'en' : 'de',
            })
            if (!data.sent) throw Error('SMTP')
            setMailResult(data.copies_failed ? 'copyFailed' : 'sent')
            if (data.copies_failed) toast.error(t('sentWithoutCopy'))
            else toast.success(t('sent'))
        } catch (error) {
            const response = (error as {response?: {data?: {code?: string}}})?.response?.data
            const code = response?.code
            if (code === 'contract_mail_recipient_changed' || code === 'contract_mail_no_recipient') {
                setMessage(t(code === 'contract_mail_recipient_changed' ? 'recipientChanged' : 'missingRecipient'))
                // Refresh the displayed address, but never retry automatically.
                const data = await load()
                const refreshed = data?.documents.find(doc => doc.id === archive.id)
                if (refreshed) setArchive(refreshed)
            } else setMessage(errorText(error, t('sendFailed')))
        } finally {
            sendLock.current = false
            setSending(false)
        }
    }

    function close() {
        if (busy || sending) return
        setScreen(null)
        setToolbarMenu(null)
        setPreview(null)
        setArchive(null)
        setFiles(null)
        setSignatures(blankSignatures)
        setMessage('')
    }

    useLayoutEffect(() => {
        if (!fullscreen) return
        const dialog = fullRoot.current
        if (!dialog) return
        const roots = [document.documentElement, document.body]
        const saved = roots.map(root => ({overflow: root.style.overflow, overscroll: root.style.overscrollBehavior}))
        if (!dialog.open) dialog.showModal()
        roots.forEach(root => {root.style.overflow = 'hidden'; root.style.overscrollBehavior = 'none'})
        dialog.querySelector<HTMLElement>('button:not([disabled])')?.focus({preventScroll: true})
        return () => {
            if (dialog.open) dialog.close()
            roots.forEach((root, index) => {
                root.style.overflow = saved[index].overflow
                root.style.overscrollBehavior = saved[index].overscroll
            })
        }
    }, [fullscreen])

    useLayoutEffect(() => {
        if (fullscreen && pdfScroll.current) pdfScroll.current.scrollTop = 0
    }, [fullscreen, selected, screen])

    useEffect(() => {
        if (!toolbarMenu) return
        const outside = (event: PointerEvent) => {
            if (event.target instanceof Node && !toolbarRef.current?.contains(event.target)) setToolbarMenu(null)
        }
        document.addEventListener('pointerdown', outside, true)
        return () => document.removeEventListener('pointerdown', outside, true)
    }, [toolbarMenu])

    const candidate = meta?.signers.find(s => s.key === inputs.signer)
    const canGenerate = Boolean(meta?.terms && inputs.signer && inputs.place.trim() && inputs.authority && (inputs.mode !== 'amendment' || meta.adjustment))
    const previewMode = screen === 'preview' && preview !== null
    const signedMode = screen === 'archive' && archive !== null

    return <section className={referenceForm
        ? 'bg-card text-card-foreground rounded-design-control shadow-design border border-border p-8 space-y-5'
        : 'rounded-design-group border border-border bg-card text-card-foreground p-6 sm:p-8 space-y-5'}>
        <header className="space-y-1">
            <h2 className="text-xl font-bold">{t('heading')}</h2>
            <p className="text-sm text-muted-foreground">{t('hint')}</p>
        </header>
        {loading && !meta ? <p className="text-sm text-muted-foreground">{t('loading')}</p> : loadError ? <div className="space-y-2">
            <p className="text-sm text-error">{t('failed')}</p><Button type="button" variant="outline" onClick={() => void load()}>{t('retry')}</Button>
        </div> : meta && <>
            <details className="rounded-design-control border border-border bg-muted/40 p-4" open={!meta.terms || undefined}>
                <summary className="cursor-pointer text-sm font-medium">{meta.terms ? t('termsCurrent', {version: meta.terms.version}) : t('termsMissing')}</summary>
                <div className="space-y-3 pt-3">
                    <p className="text-sm text-muted-foreground">{t('termsHint')}</p>
                    <label className="block space-y-1 text-sm font-medium">{t('termsVersion')}
                        <input className={fieldClass} value={version} maxLength={120} onChange={event => setVersion(event.target.value)} />
                    </label>
                    <label className="block space-y-1 text-sm font-medium">{t('termsPdf')}
                        <input ref={uploadInput} type="file" accept="application/pdf,.pdf" className={fieldClass}
                            onChange={event => setTermsFile(event.target.files?.[0] || null)} />
                    </label>
                    <Button type="button" variant="outline" disabled={uploading || !termsFile || !version.trim()} onClick={() => void uploadTerms()}>
                        <Upload className="w-4 h-4 mr-2" />{t('saveTerms')}
                    </Button>
                </div>
            </details>
            <div className="space-y-2">
                <Button type="button" disabled={disabled || loading || !meta.has_contract || !meta.terms} onClick={start}>
                    <FilePlus2 className="w-4 h-4 mr-2" />{t('create')}
                </Button>
                {(disabled || !meta.has_contract) && <p className="text-sm text-muted-foreground">{t('saveFirst')}</p>}
            </div>
            {!meta.documents.length ? <p className="text-sm text-muted-foreground">{t('noDocuments')}</p> :
                <div className="divide-y divide-border">
                    {meta.documents.map(document => <div key={document.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <FileText className="w-6 h-6 shrink-0 text-muted-foreground" />
                            <div className="min-w-0">
                                <p className="font-semibold">{t('contract')} · {formatDate(document.signature_date, locale)}</p>
                                <p className="text-xs text-muted-foreground break-words">{t(document.mode)} · {document.signer}</p>
                                {document.adjustment_date && <p className="text-xs text-muted-foreground">{t('adjustmentDate')}: {formatDate(document.adjustment_date, locale)}</p>}
                            </div>
                        </div>
                        <Button type="button" variant="outline" size="sm" onClick={() => void openArchived(document)}><Eye className="w-4 h-4 mr-2" />{t('open')}</Button>
                    </div>)}
                </div>}
        </>}
        {screen === 'prepare' && <Dialog open={true} onOpenChange={open => {if (!open) close()}} size="xl" closeOnBackdrop={false} closeOnEsc={!busy && !sending}>
            <DialogHeader title={t('create')} showClose={!busy && !sending} />
            <DialogContent className="space-y-4">
                {screen === 'prepare' && meta && <>
                    <label className="block space-y-1 text-sm font-medium">{t('documentType')}
                        <select value={inputs.mode} className={fieldClass} onChange={e => update('mode', e.target.value as Mode)}>
                            <option value="new">{t('new')}</option>
                            <option value="documentation">{t('documentation')}</option>
                            <option value="amendment">{t('amendment')}</option>
                        </select>
                    </label>
                    <div className="rounded-design-control border border-border p-3 text-sm space-y-1">
                        <p>{t('originalStart')}: {formatDate(meta.start, locale)}</p>
                        {meta.adjustment && <p>{t('adjustmentDate')}: {formatDate(meta.adjustment, locale)}</p>}
                        {inputs.mode === 'amendment' && !meta.adjustment && <p className="text-error">{t('adjustmentRequired')}</p>}
                    </div>
                    <label className="block space-y-1 text-sm font-medium">{t('signer')}
                        <select value={inputs.signer} className={fieldClass} onChange={e => {update('signer', e.target.value); update('authority', false)}}>
                            <option value="">{t('chooseSigner')}</option>
                            {meta.signers.map(s => <option key={s.key} value={s.key}>{s.name} ({t(s.kind)})</option>)}
                        </select>
                    </label>
                    {!meta.signers.length && <p className="text-sm text-error">{t('noSigner')}</p>}
                    {candidate && <p className="text-sm text-secondary-foreground">{candidate.name} · {candidate.address || t('missingAddress')}</p>}
                    <label className="flex gap-2 items-start text-sm"><input type="checkbox" className="mt-1 accent-primary" checked={inputs.authority}
                        onChange={e => update('authority', e.target.checked)} />{t('authority')}</label>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <label className="block space-y-1 text-sm font-medium">{t('place')}
                            <input className={fieldClass} value={inputs.place} maxLength={100} onChange={e => update('place', e.target.value)} />
                        </label>
                        <div className="space-y-1 text-sm font-medium">{t('signatureDate')}
                            <div className={fieldClass}>{formatDate(meta.today, locale)}</div>
                        </div>
                    </div>
                    <label className="flex gap-2 items-start text-sm"><input type="checkbox" className="mt-1 accent-primary" checked={inputs.digital}
                        onChange={e => update('digital', e.target.checked)} />{t('digital')}</label>
                    {inputs.mode !== 'documentation' && <label className="flex gap-2 items-start text-sm"><input type="checkbox" className="mt-1 accent-primary" checked={inputs.early_start}
                        onChange={e => update('early_start', e.target.checked)} />{t('earlyStart')}</label>}
                    <p className="text-xs text-muted-foreground">{t('legalHint')}</p>
                </>}
                {message && <p role="alert" className="text-sm text-error whitespace-pre-wrap">{message}</p>}
            </DialogContent>
            <DialogFooter>
                <Button type="button" variant="outline" disabled={busy || sending} onClick={close}>{t('close')}</Button>
                {screen === 'prepare' && <Button type="button" disabled={busy || !canGenerate} onClick={() => void generate()}>{busy ? t('loading') : t('generate')}</Button>}
            </DialogFooter>
        </Dialog>}
        {fullscreen && createPortal(
            <dialog ref={fullRoot} aria-label={signedMode ? t('signedDocument') : t('review')}
                className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full min-w-0 max-w-none overflow-hidden overscroll-none border-0 p-0 bg-card text-card-foreground backdrop:bg-card [--design-utility-density:var(--design-density,1)] [--design-utility-type-scale:var(--design-type-scale,1)]"
                onCancel={event => {event.preventDefault(); if (toolbarMenu) setToolbarMenu(null); else close()}}>
                <div className="flex h-full w-full min-w-0 min-h-0 flex-col overflow-hidden">
                    <div ref={toolbarRef} className="relative shrink-0 bg-card text-card-foreground border-b border-border">
                        <div className="flex h-11 min-w-0 items-center gap-1.5 px-2 overflow-x-auto scrollbar-hide sm:gap-3 sm:px-3">
                            <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0"
                                aria-label={t('close')} title={t('close')} disabled={busy || sending} onClick={close}>
                                <Minimize2 size={19} />
                            </Button>
                            {previewMode && <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0"
                                aria-label={t('back')} title={t('back')} disabled={busy}
                                onClick={() => {setToolbarMenu(null); setScreen('prepare'); setFiles(null); setPreview(null); setSignatures(blankSignatures); setReceived(false); setMessage('')}}>
                                <ArrowLeft size={19} />
                            </Button>}
                            <div className="relative min-w-0 shrink-0">
                                <select aria-label={t('heading')} value={selected} disabled={!files || busy}
                                    className="h-9 max-w-[190px] appearance-none rounded-design-control border border-border bg-card pl-3 pr-7 text-sm text-card-foreground"
                                    onChange={event => {setSelected(event.target.value as Kind); setToolbarMenu(null)}}>
                                    {kinds.map(kind => <option key={kind} value={kind}>{t(kind)}</option>)}
                                </select>
                                <ChevronDown size={15} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                            </div>
                            <span className="h-5 shrink-0 border-l border-border" />
                            <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0" disabled={!files}
                                title={t('download')} aria-label={t('download')} onClick={() => {if (files) downloadContractFile(files[selected])}}><Download size={19} /></Button>
                            <Button type="button" size="icon" variant={toolbarMenu === 'share' ? 'default' : 'ghost'} className="h-9 w-9 shrink-0" disabled={!files}
                                title={t('share')} aria-label={t('share')} aria-expanded={toolbarMenu === 'share'}
                                onClick={event => toggleToolbarMenu('share', event.currentTarget)}><Share2 size={19} /></Button>
                            <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0" disabled={!files}
                                title={t('print')} aria-label={t('print')} onClick={print}><Printer size={19} /></Button>
                            {previewMode && <Button type="button" size="icon" variant={toolbarMenu === 'info' ? 'default' : 'ghost'} className="h-9 w-9 shrink-0"
                                title={t('previewHint')} aria-label={t('previewHint')} aria-expanded={toolbarMenu === 'info'}
                                onClick={event => toggleToolbarMenu('info', event.currentTarget)}><Info size={19} /></Button>}
                            <span className="flex-1" />
                            {signedMode && <Button type="button" size="sm" className="h-9 shrink-0 gap-1.5"
                                disabled={busy || sending || !archive.email || !!mailResult}
                                title={archive.email ? t('sendTo', {email: archive.email}) : t('missingRecipient')}
                                aria-label={archive.email ? t('sendTo', {email: archive.email}) : t('missingRecipient')}
                                onClick={() => {setToolbarMenu(null); void send()}}>
                                {mailResult === 'sent' ? <Check size={19} /> : <Mail size={19} />}
                                <span>{sending ? t('sending') : mailResult ? t('mailSentShort') : t('sendAll')}</span>
                            </Button>}
                            {previewMode && <Button type="button" size="sm" className="h-9 shrink-0 gap-1.5"
                                title={t('saveSigned')} aria-label={t('saveSigned')}
                                disabled={busy || !received || !contractReady || !signatures.customer || !signatures.teacher}
                                onClick={() => {setToolbarMenu(null); void sign()}}><Check size={19} /><span>{busy ? t('saving') : common('save')}</span></Button>}
                        </div>
                        {signedMode && <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 px-3 pb-2 text-xs">
                            {!archive.digital && <span className="mr-auto text-warning">{t('paperCopy')}</span>}
                            {archive.email ? <span className="min-w-0 break-all text-muted-foreground">{t('email')}: {archive.email}</span>
                                : <span className="text-warning">{t('missingRecipient')}</span>}
                            {mailResult === 'sent' && <span role="status" className="text-muted-foreground">{t('sent')}</span>}
                            {mailResult === 'copyFailed' && <span role="alert" className="text-warning">{t('sentWithoutCopy')}</span>}
                            {message && <span role="alert" className="text-error">{message}</span>}
                        </div>}
                        {toolbarMenu === 'share' && <div className="absolute top-full z-20 mt-1 w-56 workspace-panel bg-card text-card-foreground p-2 shadow-design-raised" style={{left: `clamp(8px, ${menuLeft}px, calc(100% - 232px))`}}>
                            <button type="button" className="flex min-h-10 w-full items-center gap-2 rounded-design-control px-2 text-sm hover:bg-muted" onClick={() => {setToolbarMenu(null); void share()}}><Share2 size={16} />{t('share')}</button>
                            <button type="button" className="flex min-h-10 w-full items-center gap-2 rounded-design-control px-2 text-sm hover:bg-muted" onClick={() => {setToolbarMenu(null); void share(true)}}><Share2 size={16} />{t('shareAll')}</button>
                        </div>}
                        {toolbarMenu === 'info' && <div className="absolute top-full z-20 mt-1 w-[min(90vw,420px)] workspace-panel bg-card text-card-foreground p-3 text-sm shadow-design-raised" style={{left: `clamp(8px, ${menuLeft}px, calc(100% - min(90vw, 420px) - 8px))`}}>{t('previewHint')}</div>}
                    </div>
                    <div ref={pdfScroll} className="min-w-0 min-h-0 flex-1 overflow-y-auto overscroll-contain bg-muted px-2 py-3 sm:px-4">
                        {files && <>
                        <ContractDocumentPreview key={selected} file={files[selected]}
                            boxes={previewMode && selected === 'contract' ? preview.signature_boxes : undefined}
                            signatures={previewMode && selected === 'contract' ? signatures : undefined}
                            onSignature={(role, value) => setSignatures(previous => ({...previous, [role]: value}))}
                            onReady={previewMode && selected === 'contract' ? setContractReady : undefined} disabled={busy} />
                        {previewMode && <label className="flex gap-2 items-start text-sm border-t border-border pt-3">
                            <input type="checkbox" className="mt-1 accent-primary" checked={received} onChange={e => setReceived(e.target.checked)} />
                            {t('received')}</label>}

                    </>}
                    {busy && !files && <p className="text-sm text-muted-foreground">{t('loading')}</p>}
                    {signedMode && !files && !busy && <Button type="button" variant="outline" onClick={() => void openArchived(archive)}>{t('retry')}</Button>}

                        {!signedMode && message && <p role="alert" className="mx-auto max-w-[1100px] text-sm text-error whitespace-pre-wrap">{message}</p>}
                    </div>
                </div>
            </dialog>, document.body)}
    </section>
}
