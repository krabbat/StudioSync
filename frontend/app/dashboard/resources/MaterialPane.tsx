'use client'

import { BackButton } from '@/components/ui/back-navigation'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowDown, ArrowUp, Check, ChevronRight, File, Folder, GripVertical, Home } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ClearableSearchInput } from '@/components/ui/search-input'
import { materialName, materialPath, type MaterialEntry, type MaterialFolder } from '@/lib/materialManager'
import type { useMaterialDrag } from './useMaterialDrag'

export type Side = 'left' | 'right'
type Sort = 'name' | 'size' | 'date' | 'type'
export type Pane = { folder: string | null; history: (string | null)[]; query: string; sort: Sort; desc: boolean; selected: string[]; selecting: boolean }
export const startingPane: Pane = { folder: null, history: [], query: '', sort: 'name', desc: false, selected: [], selecting: false }
export const touchButton = 'min-h-11 shrink-0 gap-1.5 px-2.5'
export const entryId = (row: MaterialEntry) => row.kind + ':' + row.item.id
export const isMovable = (row: MaterialEntry) => row.kind === 'resource' || row.item.kind === 'normal'

interface Props {
    side: Side
    pane: Pane
    active: boolean
    activate: () => void
    all: MaterialEntry[]
    folders: MaterialFolder[]
    ready: boolean
    loading: boolean
    drag: ReturnType<typeof useMaterialDrag>
    navigate: (id: string | null) => void
    back: () => void
    update: (patch: Partial<Pane>) => void
    upload: (files: FileList, id: string | null) => void
}

export function MaterialPane({ side, pane, active, activate, all, folders, ready, loading, drag, navigate, back, update, upload }: Props) {
    const t = useTranslations('Resources')
    const locale = useLocale()
    const path = materialPath(folders, pane.folder)
    const roster = path.at(-1)?.kind === 'students'
    const selected = all.filter(row => pane.selected.includes(entryId(row)))
    const toggleRow = (key: string) => update({ selected: pane.selected.includes(key) ? pane.selected.filter(id => id !== key) : [...pane.selected, key] })
    const targetKey = side + ':' + (pane.folder ?? '')
    const query = pane.query.trim().toLocaleLowerCase(locale)
    const folderLabel = (folder: MaterialFolder) => folder.kind === 'students' ? t('studentFolders') : folder.name
    const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
    const size = (row: MaterialEntry) => row.kind === 'resource' ? row.item.file_size ?? 0 : 0
    const type = (row: MaterialEntry) => row.kind === 'resource' ? row.item.resource_type : ''
    const label = (row: MaterialEntry) => row.kind === 'folder' ? folderLabel(row.item) : materialName(row)
    const rows = all.filter(row => {
        const parent = row.kind === 'folder' ? row.item.parent : row.item.folder
        return parent === pane.folder && (!query || label(row).toLocaleLowerCase(locale).includes(query))
    }).sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1
        const name = collator.compare(label(a), label(b))
        const sorted = pane.sort === 'size' ? size(a) - size(b)
            : pane.sort === 'date' ? a.item.updated_at.localeCompare(b.item.updated_at)
                : pane.sort === 'type' ? collator.compare(type(a), type(b)) : name
        return (sorted || name) * (pane.desc ? -1 : 1)
    })
    return <section aria-label={t(side)} data-material-pane={side} onFocus={activate} onPointerDown={activate}
        className={'flex min-h-0 min-w-0 flex-col overflow-hidden rounded-design-control border-2 bg-card ' +
            (drag.dragging?.key === targetKey ? 'border-information bg-information-soft'
                : active ? 'border-primary' : 'border-border')}
        onDragOver={event => {
            if (event.dataTransfer.types.includes('Files')) {
                event.preventDefault()
                event.dataTransfer.dropEffect = ready && !roster ? 'copy' : 'none'
            }
        }}
        onDrop={event => {
            event.preventDefault()
            event.stopPropagation()
            const target = (event.target as HTMLElement).closest<HTMLElement>('[data-material-drop]')?.dataset.materialDrop
            if (ready && target !== 'blocked' && event.dataTransfer.files.length) {
                upload(event.dataTransfer.files, target !== undefined ? target || null : pane.folder)
            }
        }}
        data-material-drop={roster ? 'blocked' : pane.folder ?? ''}>
        <div className={'flex min-w-0 shrink-0 items-center gap-1 border-b px-1 ' + (active ? 'bg-primary/10' : 'bg-muted')}>
            <BackButton iconOnly className={touchButton} aria-label={t('back')}
                disabled={!pane.history.length} onClick={back}/>
            <Button className={touchButton} variant="ghost" aria-label={t('up')}
                disabled={!pane.folder} onClick={() => navigate(path.at(-1)?.parent ?? null)}><ArrowUp className="size-4" /></Button>
            <div className="flex min-w-0 flex-1 items-center overflow-x-auto">
                <Button className={touchButton} variant="ghost" aria-label={t('root')}
                    onClick={() => navigate(null)}><Home className="size-4" /></Button>
                {path.map(folder => <div key={folder.id} className="flex shrink-0 items-center">
                    <ChevronRight className="size-3" />
                    <button className="min-h-11 max-w-36 truncate px-2 text-xs font-medium"
                        onClick={() => navigate(folder.id)} title={folderLabel(folder)}>{folderLabel(folder)}</button>
                </div>)}
            </div>
            <Button type="button" variant={pane.selecting ? 'default' : 'outline'} className="min-h-11 shrink-0 px-2 text-xs" aria-pressed={pane.selecting}
                disabled={!ready} onClick={() => update({ selecting: !pane.selecting, selected: pane.selecting ? [] : pane.selected })}>{t(pane.selecting ? 'selectionDone' : 'selectionStart')}</Button>
        </div>
        <div className="flex min-w-0 shrink-0 gap-1 border-b px-2 py-1">
            <ClearableSearchInput wrapperClassName="flex-1 w-auto" className="min-h-11 min-w-0 rounded border px-2 text-sm"
                placeholder={t('searchResources')} aria-label={t('searchResources')} value={pane.query}
                onChange={event => update({ query: event.target.value, selected: [] })} onClear={() => update({ query: '', selected: [] })} />
            <select className="min-h-11 max-w-[35%] rounded border text-sm" aria-label={t('sort')}
                value={pane.sort} onChange={event => update({ sort: event.target.value as Sort })}>
                {(['name', 'size', 'date', 'type'] as const).map(value => <option key={value} value={value}>{t('sort_' + value)}</option>)}
            </select>
            <Button variant="ghost" className={touchButton} aria-label={t(pane.desc ? 'ascending' : 'descending')}
                onClick={() => update({ desc: !pane.desc })}>
                {pane.desc ? <ArrowDown className="size-4" /> : <ArrowUp className="size-4" />}
            </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-material-scroll>
            {!rows.length && !loading && <p className="p-3 text-sm text-muted-foreground">{t('emptyDirectory')}</p>}
            {rows.map(row => {
                const key = entryId(row), checked = pane.selected.includes(key)
                const name = label(row)
                return <div key={key} className={'flex min-h-11 items-center gap-0.5 border-b px-1 ' +
                    (drag.dragging?.key === side + ':' + row.item.id ? 'bg-information-soft ring-2 ring-inset ring-information'
                        : checked ? 'bg-primary/10' : '')}
                    data-material-drop={row.kind === 'folder' ? row.item.kind === 'students' ? 'blocked' : row.item.id : undefined}>
                    {pane.selecting && <label className="relative grid min-h-11 w-9 shrink-0 place-items-center">
                        <input type="checkbox" checked={checked} className="peer size-5 appearance-none rounded-full border border-muted-foreground checked:border-primary checked:bg-primary focus-visible:outline focus-visible:outline-ring"
                            aria-label={t('selectNamed', { name })} onChange={() => toggleRow(key)} />
                        {checked && <Check size={14} className="pointer-events-none absolute text-primary-foreground" aria-hidden="true"/>}
                    </label>}
                    <button className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-sm"
                        title={name} onClick={() => pane.selecting ? toggleRow(key) : row.kind === 'folder' ? navigate(row.item.id) : update({ selected: [key] })}>
                        {row.kind === 'folder' ? <Folder className="size-4 shrink-0 text-warning" /> : <File className="size-4 shrink-0 text-muted-foreground" />}
                        <span className="truncate">{name}</span>
                    </button>
                    {pane.sort === 'date' && <time className="hidden shrink-0 text-xs text-muted-foreground lg:inline"
                        dateTime={row.item.updated_at}>{new Date(row.item.updated_at).toLocaleDateString(locale)}</time>}
                    {pane.sort === 'size' && row.kind === 'resource' && row.item.file_size != null && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {new Intl.NumberFormat(locale, { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 1 }).format(row.item.file_size / 1024)}
                    </span>}
                    {isMovable(row) && <button className="grid min-h-11 w-11 shrink-0 touch-none cursor-grab select-none place-items-center text-muted-foreground"
                        title={t('dragCopy')} aria-label={t('dragCopy')} disabled={!ready}
                        onContextMenu={event => event.preventDefault()}
                        onPointerDown={event => {
                            if (!checked) update({ selected: [key] })
                            drag.begin(event, checked ? selected.filter(isMovable) : [row])
                        }}
                        onPointerMove={drag.move}
                        onPointerUp={event => drag.finish(event.pointerId, true)}
                        onPointerCancel={event => drag.finish(event.pointerId)}
                        onLostPointerCapture={event => drag.finish(event.pointerId)}>
                        <GripVertical className="size-5" />
                    </button>}
                </div>
            })}
        </div>
        <footer className="flex shrink-0 justify-between gap-1 border-t px-2 py-1 text-xs text-secondary-foreground">
            {pane.selecting && <Button type="button" variant="ghost" size="sm" disabled={!rows.length}
                onClick={() => update({ selected: rows.every(row => pane.selected.includes(entryId(row))) ? [] : rows.map(entryId) })}>
                {t(rows.length > 0 && rows.every(row => pane.selected.includes(entryId(row))) ? 'selectionClear' : 'selectAll')}
            </Button>}
            <div className="ml-auto self-center text-right">{t('entryCount', { count: rows.length })} · {t('selectedCount', { count: selected.length })}</div>
        </footer>
    </section>
}
