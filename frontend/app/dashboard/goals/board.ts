import { useTranslations } from 'next-intl'
import api from '@/services/api'

export type BoardTranslations = ReturnType<typeof useTranslations<'LessonBoard'>>

export const STATUSES = ['planned', 'active', 'paused', 'achieved', 'abandoned'] as const
export const PRIORITIES = ['low', 'normal', 'high'] as const
export const ICONS = ['folder', 'music', 'book', 'list', 'target', 'lock', 'clock', 'message', 'archive'] as const
export const COLORS = ['blue', 'violet', 'green', 'teal', 'amber', 'rose', 'gray'] as const
export const STUDENT_CATEGORIES = ['wishes', 'questions', 'feedback']
export const STUDENTS = '/lessons/board/students/'
export const ENTRIES = '/lessons/board/entries/'
export const CATEGORIES = '/lessons/board/categories/'

export type Student = { id: string; name: string }

export type Category = {
    id: string
    key: string
    name: string
    is_private: boolean
    icon: typeof ICONS[number]
    color: typeof COLORS[number]
    position: number
    width: number
    height: number
    hidden: boolean
    collapsed: boolean
}

export type Profile = Student & {
    instrument: string
    instruments: string[]
    next_lesson: string | null
    material_folder: string | null
    can_manage: boolean
    categories: Category[]
}

export type Entry = {
    id: string
    student: string
    student_name: string
    category: string | null
    category_key: string
    category_name: string
    title: string
    is_private: boolean
    archived: boolean
    status: '' | typeof STATUSES[number]
    author_name: string
    created_at: string
    updated_at: string
    editable: boolean
}

export type Material = { id: string; title: string; resource_type: string; file_extension?:string }

export type Comment = {
    id: string
    text: string
    author_name: string | null
    created_at: string
    updated_at: string
    editable: boolean
}

export type RepertoireCreator = { id: string; kind: 'person'|'group'; first_name: string; last_name: string; group_name: string; display_name: string }
export type RepertoireSectionTemplate = { id: string; parentId?: string; title: string; kind: 'section'|'movement'; bars: string }
export type RepertoireWork = { id: string; creator: RepertoireCreator; title: string; section_template?: RepertoireSectionTemplate[] }
export type RepertoireDraft = { kind: 'person'|'group'; first_name: string; last_name: string; group_name: string; title: string }
export type Detail = Entry & {
    repertoire?: RepertoireWork | null
    description: string
    priority: '' | typeof PRIORITIES[number]
    target_date: string | null
    achieved_date: string | null
    progress_percentage: number | null
    materials: Material[]
    comments: Comment[]
}

export type EntryPage = { count: number; next: string | null; results: Entry[] }

export const control = 'workspace-control min-h-10'
export const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-design-control border border-input bg-card px-3 py-2 text-sm font-medium text-card-foreground shadow-design hover:bg-muted disabled:opacity-50'
export const primary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-design-control bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground shadow-design hover:bg-primary-hover disabled:opacity-50'

export function categoryLabel(t: BoardTranslations, category: Pick<Category, 'name' | 'key'>) {
    return category.name || t(`categories.${category.key}`)
}

export function entryCategory(t: BoardTranslations, entry: Entry) {
    return categoryLabel(t, { key: entry.category_key, name: entry.category_name })
}

export function boardHref(student?: string, entry?: string) {
    const search = new URLSearchParams()
    if (student) search.set('student', student)
    if (entry) search.set('entry', entry)
    return `/dashboard/goals${search.size ? `?${search}` : ''}`
}

export function materialHref(query: { folder: string } | { resource: string }) {
    return `/dashboard/resources?${new URLSearchParams(query)}`
}

export async function fetchProfile(id: string, signal?: AbortSignal) {
    return (await api.get<Profile>(`${STUDENTS}${id}/`, { signal })).data
}

export async function fetchEntries(student: string, status: string, page: number, signal?: AbortSignal) {
    return (await api.get<EntryPage>(ENTRIES, {
        signal, params: { student: student || undefined, status: status || undefined, page },
    })).data
}
