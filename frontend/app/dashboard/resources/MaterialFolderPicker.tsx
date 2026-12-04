'use client'

import { useId, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Check, ChevronDown, ChevronRight, Folder, FolderOpen, Folders } from 'lucide-react'
import type { MaterialFolder } from '@/lib/materialManager'
import { materialPath } from '@/lib/materialManager'
import { libraryFolderTree } from '@/lib/materialLibrary.mjs'
import { MaterialPopup } from './MaterialPopup'

export function MaterialFolderPicker({ folders, value, label, change }: {
    folders: MaterialFolder[]; value: string; label: (folder: MaterialFolder) => string; change: (id: string) => void
}) {
    const t = useTranslations('Resources')
    const locale = useLocale()
    const id = useId()
    const [opened, setOpened] = useState(false)
    const [expanded, setExpanded] = useState<Set<string>>(new Set())
    const path = materialPath(folders, value)
    const selected = path.map(label).join(' / ') || t('allFolders')
    const rows = libraryFolderTree(folders, expanded, label, locale) as { folder: MaterialFolder; depth: number; hasChildren: boolean }[]
    const choose = (next: string) => { change(next); setOpened(false) }
    const open = () => {
        setExpanded(previous => new Set([...previous, ...path.slice(0, -1).map(folder => folder.id)]))
        setOpened(true)
    }
    const rowClass = 'flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-design-control px-2 text-left text-sm text-media-text hover:bg-accent/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-media-control-text'
    return <>
        <button id={id} type="button" aria-label={t('libraryFolders') + ': ' + selected} title={selected} aria-expanded={opened}
            className="flex h-9 max-w-36 min-w-0 items-center gap-1.5 rounded-design-control border-0 bg-card px-2 text-left text-xs font-semibold text-card-foreground shadow-design focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            onClick={() => opened ? setOpened(false) : open()}>
            <Folder className="size-4 shrink-0" />
            <span className="truncate">{selected}</span>
            <ChevronDown className="ml-auto size-4 shrink-0" />
        </button>
        {opened && <MaterialPopup anchorId={id} align="left" label={t('libraryFolders')} close={() => setOpened(false)} tree>
            <button type="button" className={rowClass + ' w-full border-b border-media-border/30'} onClick={() => choose('root')}>
                <Folders className="size-4 shrink-0 text-media-text/80" /> <span className="flex-1">{t('allFolders')}</span>
                {value === 'root' && <Check className="size-4 shrink-0" />}
            </button>
            {rows.map(({ folder, depth, hasChildren }) => {
                const isOpen = expanded.has(folder.id)
                const Icon = isOpen && hasChildren ? FolderOpen : Folder
                return <div key={folder.id} className="flex items-center" style={{ paddingLeft: Math.min(depth, 12) * 12 }}>
                    {hasChildren ? <button type="button" aria-label={t(isOpen ? 'collapseFolder' : 'expandFolder', { name: label(folder) })}
                        aria-expanded={isOpen} className="flex size-11 shrink-0 items-center justify-center rounded-design-control hover:bg-accent/10"
                        onClick={() => setExpanded(previous => {
                            const next = new Set(previous)
                            if (next.has(folder.id)) next.delete(folder.id); else next.add(folder.id)
                            return next
                        })}>{isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</button>
                        : <span className="w-11 shrink-0" />}
                    <button type="button" className={rowClass + (value === folder.id ? ' bg-card/15' : '')} onClick={() => choose(folder.id)}>
                        <Icon className="size-4 shrink-0 text-media-text/90" />
                        <span className="flex-1 break-words [overflow-wrap:anywhere]">{label(folder)}</span>
                        {value === folder.id && <Check className="size-4 shrink-0" />}
                    </button>
                </div>
            })}
        </MaterialPopup>}
    </>
}
