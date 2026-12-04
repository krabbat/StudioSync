'use client'

import Link from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import {
    closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core'
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
    Archive, ArrowLeft, ArrowRight, BookOpen, ChevronDown, ChevronUp, Clock, Folder, GripVertical, Info, List,
    Lock, MessageSquare, Music, Pencil, Plus, Target,
} from 'lucide-react'
import { toast } from 'react-hot-toast'
import api from '@/services/api'
import BoardCategoryEditor from './BoardCategoryEditor'
import BoardDialog from './BoardDialog'
import {
    STUDENTS, STUDENT_CATEGORIES, boardHref, button, categoryLabel, control, materialHref, primary,
    type Category, type Entry, type Profile, type Student,
} from './board'

const icons = { folder: Folder, music: Music, book: BookOpen, list: List, target: Target, lock: Lock, clock: Clock, message: MessageSquare, archive: Archive }
const colors = {
    blue: 'bg-information-soft text-information', violet: 'bg-category-violet-soft text-category-violet', green: 'bg-success-soft text-success',
    teal: 'bg-category-teal-soft text-category-teal', amber: 'bg-warning-soft text-warning', rose: 'bg-category-rose-soft text-category-rose',
    gray: 'bg-muted text-foreground',
}
const tileHeights = ['min-h-28', 'min-h-48', 'min-h-72']

export default function BoardProfile({ profile, students, entries, staff, loadingEntries, entriesFailed, changeStudent, newEntry, refresh }: {
    profile: Profile; students: Student[]; entries: Entry[]; staff: boolean; loadingEntries: boolean; entriesFailed: boolean;
    changeStudent: (id: string) => void; newEntry: (category?: string) => void; refresh: () => void
}) {
    const t = useTranslations('LessonBoard')
    const format = useFormatter()
    const [draft, setDraft] = useState<Category[] | null>(null)
    const [overrides, setOverrides] = useState<Category[] | null>(null)
    const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
    const [categoryEditor, setCategoryEditor] = useState<Category | 'new' | null>(null)
    const [templateOpen, setTemplateOpen] = useState(false)
    const [profileInfoOpen, setProfileInfoOpen] = useState(false)
    const [copyFrom, setCopyFrom] = useState('')
    const [saving, setSaving] = useState(false)
    const gridRef = useRef<HTMLDivElement>(null)
    const [columns, setColumns] = useState(2)
    const categories = draft ?? overrides ?? profile.categories
    const visible = draft ? categories : categories.filter((item) => !item.hidden)
    const canManage = staff && profile.can_manage
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    )

    useEffect(() => {
        const grid = gridRef.current
        if (!grid) return
        // Use pairs of grid tracks so standard width-2 tiles never leave a spare track.
        const observer = new ResizeObserver(([entry]) => {
            const pairs = Math.max(1, Math.round((entry.contentRect.width + 12) / 560))
            setColumns(pairs * 2)
        })
        observer.observe(grid)
        return () => observer.disconnect()
    }, [])

    function adjustCategory(id: string, change: Partial<Category>) {
        setDraft((items) => items?.map((item) => item.id === id ? { ...item, ...change } : item) ?? null)
    }

    function moveCategory(event: DragEndEvent) {
        if (!draft || !event.over || event.active.id === event.over.id) return
        const source = draft.findIndex((item) => item.id === event.active.id)
        const target = draft.findIndex((item) => item.id === event.over?.id)
        if (source >= 0 && target >= 0) setDraft(arrayMove(draft, source, target))
    }

    async function applyLayout() {
        if (!draft || saving) return
        setSaving(true)
        try {
            const response = await api.post<Category[]>(`${STUDENTS}${profile.id}/apply-layout/`, {
                categories: draft.map(({ id, width, height, hidden, collapsed }, position) => (
                    { id, width, height, hidden, collapsed, position }
                )),
            })
            setOverrides(response.data)
            setCollapsed({})
            setDraft(null)
            toast.success(t('saved'))
        } catch {
            toast.error(t('saveFailed'))
        } finally {
            setSaving(false)
        }
    }

    async function applyTemplate() {
        if (!copyFrom || saving) return
        setSaving(true)
        try {
            const response = await api.post<Category[]>(`${STUDENTS}${profile.id}/apply-template/`, { source: copyFrom })
            setOverrides(response.data)
            setCollapsed({})
            setTemplateOpen(false)
            setCopyFrom('')
            toast.success(t('saved'))
        } catch {
            toast.error(t('saveFailed'))
        } finally {
            setSaving(false)
        }
    }

    function announcement(id: string | number) {
        const category = categories.find((item) => item.id === id)
        return category ? categoryLabel(t, category) : ''
    }

    const instrument = profile.instruments?.length > 0 ? profile.instruments.join(', ') : profile.instrument
    const profileInfo = [staff ? '' : profile.name, instrument, profile.next_lesson ? t('nextLesson', {
        value: format.dateTime(new Date(profile.next_lesson), { dateStyle: 'medium', timeStyle: 'short' }),
    }) : ''].filter(Boolean).join(' · ')

    return <section className="flex min-h-full w-full flex-col gap-3 p-3">
        <header className="flex flex-wrap items-center gap-2 rounded-design-panel border border-border bg-card p-3 shadow-design-raised">
            {staff && <Link href={boardHref()} className={`${button} max-[1439px]:size-10 max-[1439px]:shrink-0 max-[1439px]:!p-0`}
                aria-label={t('overview')} title={t('overview')}>
                <ArrowLeft size={16} className="hidden min-[1440px]:block" />
                <ArrowLeft size={23} strokeWidth={2.8} className="min-[1440px]:hidden" />
                <span className="hidden min-[1440px]:inline">{t('overview')}</span>
            </Link>}
            <div className={staff ? 'hidden min-w-0 flex-1 min-[1440px]:block' : 'min-w-0 flex-1'}>
                <h1 className="break-words text-lg font-semibold leading-tight">{staff ? profile.name : t('notebook')}</h1>
                <p className="text-sm text-secondary-foreground">{profileInfo}</p>
            </div>
            {staff && <select aria-label={t('switchStudent')} className={`${control} min-w-0 max-[1439px]:max-w-[12rem]`} value={profile.id}
                onChange={(event) => changeStudent(event.target.value)}>
                {students.length === 0 && <option value={profile.id}>{profile.name}</option>}
                {students.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>}
            {staff && <button type="button" className={`${button} size-10 shrink-0 !p-0 min-[1440px]:hidden`}
                aria-label={t('profileInfo')} title={t('profileInfo')} onClick={() => setProfileInfoOpen(true)}><Info size={18} /></button>}
            {(!staff || canManage) && <button type="button" className={primary} onClick={() => newEntry()}>
                <Plus size={16} />{t(staff ? 'newEntry' : 'newContribution')}
            </button>}
            {canManage && !draft && <>
                <button type="button" className={button} onClick={() => setCategoryEditor('new')}><Plus size={16} />{t('addCategory')}</button>
                <button type="button" className={button} onClick={() => setDraft(categories)}><GripVertical size={16} />{t('editLayout')}</button>
                {students.length > 1 && <button type="button" className={button} onClick={() => setTemplateOpen(true)}>{t('applyTemplate')}</button>}
            </>}
            {draft && <>
                <button type="button" className={button} disabled={saving} onClick={() => setDraft(null)}>{t('cancel')}</button>
                <button type="button" className={primary} disabled={saving} onClick={applyLayout}>{t('saveLayout')}</button>
            </>}
        </header>
        {loadingEntries && <p role="status" className="text-sm text-secondary-foreground">{t('loading')}</p>}
        {entriesFailed && <p role="alert" className="text-sm text-error">{t('loadFailed')}</p>}
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={moveCategory} accessibility={{
            screenReaderInstructions: { draggable: t('dragInstructions') },
            announcements: {
                onDragStart: ({ active }) => t('dragStarted', { name: announcement(active.id) }),
                onDragOver: ({ over }) => over ? t('dragOver', { name: announcement(over.id) }) : undefined,
                onDragEnd: ({ active }) => t('dragEnded', { name: announcement(active.id) }),
                onDragCancel: () => t('dragCancelled'),
            },
        }}>
            <SortableContext items={visible.map((item) => item.id)} strategy={rectSortingStrategy}>
                <div ref={gridRef} className="grid grow auto-rows-min items-stretch gap-3"
                    style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
                    {visible.map((item) => {
                        const items = entries.filter((entry) => item.key === 'archive'
                            ? entry.archived
                            : !entry.archived && (entry.category === item.id || (!entry.category && item.key === entry.category_key)
                                || (staff && !canManage && item.key === 'shortGoals')))
                        if (item.key === 'history') items.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
                        return <Tile key={item.id} category={item} entries={items} profile={profile} columns={columns} staff={staff} canManage={canManage}
                            editing={Boolean(draft)} editingCollapsed={draft ? item.collapsed : (collapsed[item.id] ?? item.collapsed)}
                            toggle={() => draft ? adjustCategory(item.id, { collapsed: !item.collapsed })
                                : setCollapsed({ ...collapsed, [item.id]: !(collapsed[item.id] ?? item.collapsed) })}
                            edit={() => setCategoryEditor(item)} add={() => newEntry(item.id)}
                            resize={(change) => adjustCategory(item.id, change)} />
                    })}
                </div>
            </SortableContext>
        </DndContext>
        {categoryEditor && <BoardCategoryEditor student={profile.id} category={categoryEditor === 'new' ? undefined : categoryEditor}
            close={() => setCategoryEditor(null)} saved={() => {
                setCategoryEditor(null)
                setOverrides(null)
                refresh()
            }} />}
        {profileInfoOpen && <BoardDialog title={profile.name} close={() => setProfileInfoOpen(false)}>
            <p className="text-sm text-secondary-foreground">{profileInfo}</p>
        </BoardDialog>}
        {templateOpen && <BoardDialog title={t('applyTemplate')} close={() => setTemplateOpen(false)}>
            <label className="grid gap-1 text-sm font-medium">
                {t('templateFrom')}
                <select className={control} value={copyFrom} onChange={(event) => setCopyFrom(event.target.value)}>
                    <option value="">{t('chooseStudent')}</option>
                    {students.filter((item) => item.id !== profile.id).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
            </label>
            <p className="text-sm text-secondary-foreground">{t('templateDescription')}</p>
            <div className="flex justify-end gap-2">
                <button type="button" className={button} onClick={() => setTemplateOpen(false)}>{t('cancel')}</button>
                <button type="button" className={primary} disabled={!copyFrom || saving} onClick={applyTemplate}>{t('applyTemplate')}</button>
            </div>
        </BoardDialog>}
    </section>
}

function Tile({ category, entries, profile, columns, staff, canManage, editing, editingCollapsed, toggle, edit, add, resize }: {
    category: Category; entries: Entry[]; profile: Profile; columns: number; staff: boolean; canManage: boolean; editing: boolean;
    editingCollapsed: boolean; toggle: () => void; edit: () => void; add: () => void; resize: (change: Partial<Category>) => void
}) {
    const t = useTranslations('LessonBoard')
    const format = useFormatter()
    const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } =
        useSortable({ id: category.id, disabled: !editing })
    const Icon = icons[category.icon] ?? Folder
    const canAdd = category.key !== 'archive' && (staff ? canManage : STUDENT_CATEGORIES.includes(category.key))
    const width = Math.min(category.width, columns)
    const display = categoryLabel(t, category)
    const dragStyle = {
        gridColumn: `span ${width}`,
        transform: CSS.Transform.toString(transform),
        transition,
    }

    return <article ref={setNodeRef} style={dragStyle}
        className={`min-w-0 self-start rounded-design-panel border border-border bg-card shadow-design ${category.hidden ? 'opacity-65' : ''} ${isDragging ? 'relative z-10 shadow-design-raised' : ''} ${editingCollapsed ? '' : tileHeights[category.height - 1]}`}>
        <header className={`flex min-h-11 items-center gap-1 rounded-t-3xl px-2 ${colors[category.color] ?? colors.gray}`}>
            {editing && <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
                className="grid size-10 shrink-0 cursor-grab touch-none place-items-center rounded-design-control hover:bg-accent/60"
                aria-label={t('moveCategory', { name: display })}><GripVertical size={18} /></button>}
            <Icon size={16} className="shrink-0" />
            <h2 className="min-w-0 flex-1 break-words text-[clamp(.85rem,1.3vw,1rem)] font-semibold">{display}</h2>
            {category.is_private && category.key !== 'privateNotes' && <Lock size={14} aria-label={t('privateCategory')} />}
            {!editing && canAdd && <button type="button" className="grid size-10 shrink-0 place-items-center rounded-design-control hover:bg-accent/60"
                onClick={add} aria-label={t('newInCategory', { name: display })} title={t('newInCategory', { name: display })}><Plus size={17} /></button>}
            {!editing && canManage && <button type="button" className="grid size-10 shrink-0 place-items-center rounded-design-control hover:bg-accent/60"
                onClick={edit} aria-label={t('editNamedCategory', { name: display })} title={t('editNamedCategory', { name: display })}><Pencil size={15} /></button>}
            <button type="button" className="grid size-10 shrink-0 place-items-center rounded-design-control hover:bg-accent/60"
                aria-expanded={!editingCollapsed} aria-label={t(editingCollapsed ? 'expand' : 'collapse', { name: display })} onClick={toggle}>
                {editingCollapsed ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
            </button>
        </header>
        {editing && <div className="flex flex-wrap gap-2 p-2 text-sm">
            <label>{t('width')} <select className={control} value={category.width}
                onChange={(event) => resize({ width: Number(event.target.value) })}>
                {[1, 2, 3].map((size) => <option key={size}>{size}</option>)}
            </select></label>
            <label>{t('height')} <select className={control} value={category.height}
                onChange={(event) => resize({ height: Number(event.target.value) })}>
                {[1, 2, 3].map((size) => <option key={size}>{size}</option>)}
            </select></label>
            <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={category.hidden}
                onChange={(event) => resize({ hidden: event.target.checked })} />{t('hideCategory')}</label>
        </div>}
        {!editingCollapsed && !editing && <div className="space-y-1 px-2 py-1">
            {category.key === 'materials' && profile.material_folder && <Link
                href={materialHref({ folder: profile.material_folder })} className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-primary-text hover:underline">
                <Folder size={16} />{t('openPersonalFolder')}
            </Link>}
            {entries.length === 0 && <p className="px-1 py-2 text-sm text-muted-foreground">{t('noEntries')}</p>}
            <ul className="divide-y divide-border">
                {entries.map((entry) => <li key={entry.id}>
                    <Link href={boardHref(staff ? profile.id : undefined, entry.id)} className="group flex min-h-10 items-center gap-1 rounded px-1 text-sm hover:bg-accent">
                        {entry.is_private && <Lock size={13} className="shrink-0 text-warning" />}
                        <span className="min-w-0 flex-1 break-words">{entry.title}
                            {category.key === 'history' && <time className="block text-xs text-muted-foreground" dateTime={entry.created_at}>
                                {format.dateTime(new Date(entry.created_at), { dateStyle: 'medium' })}
                            </time>}
                        </span>
                        {entry.status && <span className="shrink-0 text-xs text-muted-foreground">{t(`statuses.${entry.status}`)}</span>}
                        <ArrowRight size={14} className="shrink-0 text-muted-foreground" />
                    </Link>
                </li>)}
            </ul>
        </div>}
    </article>
}
