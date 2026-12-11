'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight, Copy, Download, Eye, FolderPlus, Loader2, Pencil, ShieldCheck, Trash2, Upload, X } from 'lucide-react'
import api from '@/services/api'
import { Button } from '@/components/ui/button'
import { fetchAllLibraryPages } from '@/lib/materialLibrary.mjs'
import { downloadAuthenticatedFile } from '@/lib/utils'
import {
    materialDownloadName, materialError, materialName, materialPath, safeMaterialLink, transferMaterial, materialUploadSizeAllowed,
    type MaterialEntry, type MaterialFile, type MaterialFolder, type ResolveTransfer,
} from '@/lib/materialManager'
import { MaterialDialog, MaterialPreview, MaterialSharing } from './MaterialDialogs'
import { MaterialPane, entryId, isMovable, startingPane, touchButton, type Pane, type Side } from './MaterialPane'
import { useMaterialDrag } from './useMaterialDrag'

type Prompt = {
    title: string
    text?: string
    initial?: string
    choices?: { label: string; value: string; destructive?: boolean }[]
}
const sides = ['left', 'right'] as const
const folderApi = '/resources/folders/'
const libraryApi = '/resources/library/'
// Keep all nine actions compact in landscape without reducing touch height.
const toolbarButton = 'min-h-11 min-w-11 shrink-0 gap-1 px-2 text-xs font-semibold whitespace-nowrap'

export default function MaterialManager({ close, refreshLibrary, initialMove }: {
    close: () => void; refreshLibrary: () => void; initialMove?: MaterialFile | null
}) {
    const t = useTranslations('Resources')
    const [folders, setFolders] = useState<MaterialFolder[]>([])
    const [files, setFiles] = useState<MaterialFile[]>([])
    const [panes, setPanes] = useState<Record<Side, Pane>>({
        left: initialMove ? { ...startingPane, folder: initialMove.folder, selected: ['resource:' + initialMove.id] } : startingPane,
        right: startingPane,
    })
    const [active, setActive] = useState<Side>('left')
    const [busy, setBusy] = useState(false)
    const pending = useRef(false)
    const [loading, setLoading] = useState(true)
    const [reports, setReports] = useState<string[]>([])
    const [preview, setPreview] = useState<MaterialFile | null>(null)
    const [sharing, setSharing] = useState<MaterialFolder | null>(null)
    const [prompt, setPrompt] = useState<(Prompt & { resolve: (value: string | null) => void }) | null>(null)
    const [input, setInput] = useState('')
    const uploadInput = useRef<HTMLInputElement>(null)
    const loadId = useRef<symbol | null>(null)

    const load = useCallback(async () => {
        const id = Symbol()
        loadId.current = id
        setLoading(true)
        try {
            const [folderRows, fileRows] = await Promise.all([
                fetchAllLibraryPages(async (page: number) => (await api.get(folderApi, { params: { page } })).data),
                fetchAllLibraryPages(async (page: number) =>
                    (await api.get(libraryApi, { params: { page, include_bands: true } })).data),
            ])
            if (id !== loadId.current) return
            setFolders(folderRows)
            setFiles(fileRows)
            const ids = new Set(folderRows.map(folder => folder.id))
            setPanes(previous => {
                const next = { ...previous }
                for (const side of sides) {
                    const pane = next[side]
                    const valid = pane.folder === null || ids.has(pane.folder)
                    const folder = valid ? pane.folder : null
                    const available = new Set([
                        ...folderRows.filter(item => item.parent === folder).map(item => 'folder:' + item.id),
                        ...fileRows.filter(item => item.folder === folder).map(item => 'resource:' + item.id),
                    ])
                    next[side] = {
                        ...pane, folder,
                        selected: pane.selected.filter(key => available.has(key)),
                        history: pane.history.filter(parent => parent === null || ids.has(parent)),
                    }
                }
                return next
            })
        } catch { if (id === loadId.current) setReports([t('operationFailed')]) }
        finally { if (id === loadId.current) setLoading(false) }
    }, [t])

    useEffect(() => { void load(); return () => { loadId.current = null } }, [load])

    const all = useMemo<MaterialEntry[]>(() => [
        ...folders.map(item => ({ kind: 'folder' as const, item })),
        ...files.map(item => ({ kind: 'resource' as const, item })),
    ], [files, folders])
    const selection = all.filter(row => panes[active].selected.includes(entryId(row)))
    const movable = selection.filter(isMovable)
    const single = selection.length === 1 ? selection[0] : undefined
    const shareable = single?.kind === 'folder' && single.item.kind === 'normal'
        && !materialPath(folders, single.item.id).some(folder => folder.kind === 'personal')
    const targetPane = panes[active === 'left' ? 'right' : 'left']
    const canWrite = (id: string | null) => folders.find(row => row.id === id)?.kind !== 'students'
    const ready = !busy && !loading
    const transferReady = ready && movable.length > 0 && canWrite(targetPane.folder)
    const updatePane = (side: Side, change: Partial<Pane>) =>
        setPanes(previous => ({ ...previous, [side]: { ...previous[side], ...change } }))
    const navigate = (side: Side, folder: string | null) => {
        if (panes[side].folder === folder) return
        updatePane(side, { folder, history: [...panes[side].history, panes[side].folder], query: '', selected: [], selecting: false })
        setActive(side)
    }
    const back = (side: Side) => {
        const history = panes[side].history
        if (history.length) updatePane(side, {
            folder: history.at(-1) ?? null, history: history.slice(0, -1), query: '', selected: [], selecting: false,
        })
    }

    const ask = (spec: Prompt) => new Promise<string | null>(resolve => {
        setInput(spec.initial ?? '')
        setPrompt({ ...spec, resolve })
    })
    const answer = (value: string | null) => {
        prompt?.resolve(value)
        setPrompt(null)
    }
    const confirm = (title: string, text?: string, destructive = false) => ask({
        title, text, choices: [{ value: 'yes', label: t('confirm'), destructive }],
    })
    const resolveTransfer: ResolveTransfer = async (issue, row) => {
        if (issue.code === 'confirm_publish') {
            return await confirm(t('publishTitle'), t('publishHelp', { name: materialName(row) }))
                ? { confirm_publish: true } : null
        }
        const choice = await ask({
            title: t('error_name_conflict'),
            text: t(issue.replace_tree ? 'replaceTreeHelp' : 'conflictHelp', { name: materialName(row) }),
            choices: [
                ...(issue.token ? [{ label: t('overwrite'), value: 'overwrite', destructive: true }] : []),
                { label: t('rename'), value: 'rename' },
                { label: t('skip'), value: 'skip' },
            ],
        })
        if (choice === 'overwrite') return { resolution: choice, conflict_token: issue.token }
        if (choice === 'rename') {
            const newName = await ask({ title: t('rename'), initial: materialName(row) })
            return newName ? { resolution: 'rename', new_name: newName } : null
        }
        return choice === 'skip' ? { resolution: 'skip' } : null
    }
    const failure = (error: unknown) => {
        const key = 'error_' + materialError(error).code
        return t.has(key) ? t(key) : t('operationFailed')
    }
    const perform = async (task: () => Promise<string[]>, refresh = true) => {
        if (pending.current) return
        pending.current = true
        setBusy(true)
        setReports([])
        try {
            setReports(await task())
            if (refresh) { await load(); refreshLibrary() }
        } catch (error) { setReports([failure(error)]) }
        finally { pending.current = false; setBusy(false) }
    }
    const transfer = (entries: MaterialEntry[], target: string | null, operation: 'copy' | 'move') => {
        if (!entries.length || !canWrite(target)) return
        void perform(async () => {
            const failures: string[] = []
            let changed = 0, skipped = 0
            for (const row of entries) {
                try {
                    const result = await transferMaterial(row, target, operation, resolveTransfer)
                    if (result === 'skipped') skipped++
                    else changed++
                } catch (error) { failures.push(materialName(row) + ' · ' + failure(error)) }
            }
            return [t('transferSummary', { changed, skipped, failed: failures.length }), ...failures]
        })
    }
    const drag = useMaterialDrag((entries, folder) => transfer(entries, folder, 'copy'))

    const createFolder = () => void perform(async () => {
        const name = await ask({ title: t('newFolder'), initial: '' })
        if (!name) return []
        await api.post(folderApi, { name, parent: panes[active].folder })
        return [t('msgFolderCreated')]
    })
    const rename = () => {
        if (!single || !isMovable(single)) return
        void perform(async () => {
            const name = await ask({ title: t('rename'), initial: materialName(single) })
            if (!name || name === materialName(single)) return []
            const target = single.kind === 'folder' ? single.item.parent : single.item.folder
            const result = await transferMaterial(single, target, 'move', resolveTransfer, name)
            return result === 'skipped' ? [] : [t('renamed')]
        })
    }
    const remove = () => {
        if (!movable.length) return
        void perform(async () => {
            if (!await confirm(t('delete'), t('deleteTreeHelp', { count: movable.length }), true)) return []
            const failures: string[] = []
            let removed = 0
            for (const row of movable) {
                try {
                    await api.post(libraryApi + 'delete-entry/', { kind: row.kind, id: row.item.id, confirmed: true })
                    removed++
                } catch (error) { failures.push(materialName(row) + ' · ' + failure(error)) }
            }
            return [t('deleteSummary', { count: removed }), ...failures]
        })
    }
    const upload = (list: FileList, folder: string | null) => {
        const incoming = Array.from(list)
        if (!incoming.length || !canWrite(folder)) return
        void perform(async () => {
            let count = 0
            const failures: string[] = []
            for (const file of incoming) {
                if (!materialUploadSizeAllowed(file)) {
                    failures.push(file.name + ' · ' + t('error_upload_size'))
                    continue
                }
                const form = new FormData()
                form.append('files', file)
                if (folder) form.append('folder', folder)
                try {
                    const response = await api.post(libraryApi + 'bulk-upload/', form)
                    count += response.data.created.length
                } catch (error) {
                    const details = (error as { response?: { data?: { errors?: { code: string }[] } } })?.response?.data
                    const code = details?.errors?.[0]?.code
                    failures.push(file.name + ' · ' + (code && t.has('error_' + code) ? t('error_' + code) : failure(error)))
                }
            }
            return [t('uploadedCount', { count }), ...failures]
        })
    }
    const download = () => void perform(async () => {
        const failures: string[] = []
        for (const row of selection) {
            if (row.kind !== 'resource') continue
            const { item } = row
            const url = safeMaterialLink(item.external_url)
            try {
                if (item.file_url) await downloadAuthenticatedFile(item.file_url, materialDownloadName(item))
                else if (url) window.open(url, '_blank', 'noopener,noreferrer')
                else failures.push(item.title + ' · ' + t('msgFileURLUnavailable'))
            } catch { failures.push(item.title + ' · ' + t('msgDownloadFailed')) }
        }
        return failures
    }, false)

    return <section aria-label={t('manager')} className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-design-control border bg-muted text-foreground">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" onKeyDown={event => {
            const editing = event.target instanceof HTMLElement && !!event.target.closest('input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable]')
            if (event.key === 'Escape' && !busy) {
                event.preventDefault(); close()
            } else if (event.key === 'F5' || event.key === 'F6') {
                event.preventDefault()
                if (!editing && transferReady) transfer(movable, targetPane.folder, event.key === 'F5' ? 'copy' : 'move')
            } else if (!editing && ready && event.key === 'F2') {
                event.preventDefault(); rename()
            } else if (!editing && ready && event.key === 'Delete') {
                event.preventDefault(); remove()
            }
        }}>
            <header className="flex min-h-12 shrink-0 items-center justify-between border-b bg-card px-3">
                <h1 className="text-base font-semibold">{t('manager')}</h1>
                <div className="flex items-center gap-2">
                    {loading && <Loader2 className="size-4 animate-spin" aria-label={t('loadingLibrary')} />}
                    <Button autoFocus className={touchButton} variant="ghost" onClick={close} disabled={busy} aria-label={t('close')}><X className="size-5" /></Button>
                </div>
            </header>
            <div className="grid min-h-0 min-w-0 flex-1 grid-cols-2 grid-rows-[minmax(0,1fr)] gap-2 p-2">
                {sides.map(side => <MaterialPane key={side} side={side} pane={panes[side]} active={active === side}
                    activate={() => setActive(side)} all={all} folders={folders} ready={ready} loading={loading} drag={drag}
                    navigate={id => navigate(side, id)} back={() => back(side)} update={patch => updatePane(side, patch)}
                    upload={upload} />)}
            </div>
            {reports.length > 0 && <div role="status" className="mx-2 mb-1 max-h-24 shrink-0 overflow-y-auto rounded border bg-card p-2 text-sm">
                {reports.map((message, index) => <p key={index}>{message}</p>)}
            </div>}
            <footer className="flex min-w-0 shrink-0 flex-nowrap gap-1 overflow-x-auto overscroll-x-contain border-t bg-card p-2">
                <input ref={uploadInput} type="file" multiple hidden onChange={event => {
                    if (event.target.files) upload(event.target.files, panes[active].folder)
                    event.target.value = ''
                }} />
                <Button className={toolbarButton} variant="outline" disabled={!ready || !canWrite(panes[active].folder)}
                    onClick={() => uploadInput.current?.click()}><Upload className="size-4" />{t('uploadShort')}</Button>
                <Button className={toolbarButton} variant="outline" disabled={!ready || !canWrite(panes[active].folder)}
                    onClick={createFolder}><FolderPlus className="size-4" />{t('newFolder')}</Button>
                <Button className={toolbarButton} variant="outline" disabled={!ready || !selection.some(row => row.kind === 'resource')}
                    onClick={download}><Download className="size-4" />{t('download')}</Button>
                <Button className={toolbarButton} variant="outline" disabled={!ready || single?.kind !== 'resource'}
                    onClick={() => { if (single?.kind === 'resource') setPreview(single.item) }}><Eye className="size-4" />{t('preview')}</Button>
                <Button className={toolbarButton} variant="outline" disabled={!transferReady}
                    onClick={() => transfer(movable, targetPane.folder, 'copy')}><Copy className="size-4" />{t('copy')} <kbd className="hidden [@media(pointer:fine)]:inline">F5</kbd></Button>
                <Button className={toolbarButton} variant="outline" disabled={!transferReady}
                    onClick={() => transfer(movable, targetPane.folder, 'move')}><ArrowRight className="size-4" />{t('move')} <kbd className="hidden [@media(pointer:fine)]:inline">F6</kbd></Button>
                <Button className={toolbarButton} variant="outline" disabled={!ready || !single || !isMovable(single)}
                    onClick={rename}><Pencil className="size-4" />{t('rename')}</Button>
                <Button className={toolbarButton} variant="outline" disabled={!ready || !shareable}
                    onClick={() => { if (single?.kind === 'folder') setSharing(single.item) }}><ShieldCheck className="size-4" />{t('sharing')}</Button>
                <Button className={toolbarButton} variant="outline" disabled={!ready || !movable.length}
                    onClick={remove}><Trash2 className="size-4" />{t('delete')}</Button>
            </footer>
            {drag.dragging && <div className="pointer-events-none fixed z-50 rounded-design-control border border-primary bg-card px-3 py-2 text-sm shadow-design-raised"
                style={{ left: Math.min(drag.dragging.x + 12, window.innerWidth - 145), top: Math.max(0, drag.dragging.y - 42) }}>
                {t('dragCount', { count: drag.dragging.count })}
            </div>}
        </div>
        {prompt && <MaterialDialog label={prompt.title} close={() => answer(null)}>
            <form onSubmit={event => { event.preventDefault(); if (prompt.initial !== undefined && input.trim()) answer(input.trim()) }}>
                <h2 className="mb-2 text-base font-semibold">{prompt.title}</h2>
                {prompt.text && <p className="mb-4 text-sm text-secondary-foreground">{prompt.text}</p>}
                {prompt.initial !== undefined && <input autoFocus aria-label={t('sort_name')} value={input} maxLength={320}
                    className="min-h-11 w-full rounded border px-2" onChange={event => setInput(event.target.value)} />}
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <Button className={touchButton} type="button" variant="outline" onClick={() => answer(null)}>{t('cancel')}</Button>
                    {prompt.initial !== undefined && <Button className={touchButton} type="submit" disabled={!input.trim()}>{t('save')}</Button>}
                    {prompt.choices?.map(choice => <Button className={touchButton} type="button" key={choice.value}
                        variant={choice.destructive ? 'destructive' : 'default'} onClick={() => answer(choice.value)}>{choice.label}</Button>)}
                </div>
            </form>
        </MaterialDialog>}
        {preview && <MaterialPreview file={preview} close={() => setPreview(null)} />}
        {sharing && <MaterialSharing folder={sharing} close={() => setSharing(null)}
            saved={() => { setSharing(null); void load(); refreshLibrary() }} />}
    </section>
}
