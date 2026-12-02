import api from '@/services/api'
import { proxyFileUrl } from '@/lib/utils'

export const MATERIAL_MAX_FILE_BYTES = 50 * 1024 * 1024

export function materialUploadSizeAllowed(file: File) {
    return file.size > 0 && file.size <= MATERIAL_MAX_FILE_BYTES
}

export type FolderKind = 'normal' | 'students' | 'personal'
export type Audience = 'legacy' | 'inherit' | 'admin' | 'all' | 'selected'

export interface MaterialFolder {
    id: string
    name: string
    parent: string | null
    kind: FolderKind
    audience?: Audience
    shared_students?: string[]
    first_name?: string | null
    can_edit: boolean
    can_delete?: boolean
    created_at: string
    updated_at: string
    children_count?: number
    resources_count?: number
}

export interface MaterialFile {
    id: string
    title: string
    resource_type: string
    file_url: string | null
    file_version?: string | null
    thumbnail_version?: string | null
    external_url: string
    folder: string | null
    file_size?: number | null
    created_at: string
    updated_at: string
    can_edit: boolean
    can_delete?: boolean
}

export type MaterialEntry =
    | { kind: 'folder'; item: MaterialFolder }
    | { kind: 'resource'; item: MaterialFile }

export type MaterialError = { code?: string; token?: string; replace_tree?: boolean }
export type ResolveTransfer = (error: MaterialError, entry: MaterialEntry) =>
    Promise<{ confirm_publish?: boolean; resolution?: string; new_name?: string; conflict_token?: string } | null>

export function materialError(error: unknown): MaterialError {
    const response = (error as { response?: { status?: number; data?: MaterialError } })?.response
    if (response?.status === 403) return { code: 'permission' }
    if (response?.status === 404) return { code: 'missing' }
    if (response?.status === 413) return { code: 'upload_batch' }
    return response?.data ?? {}
}

export function materialName(entry: MaterialEntry) {
    return entry.kind === 'folder' ? entry.item.name : entry.item.title
}

export function materialPath(folders: MaterialFolder[], id: string | null) {
    const map = new Map(folders.map(folder => [folder.id, folder]))
    const path: MaterialFolder[] = []
    const visited = new Set<string>()
    while (id && !visited.has(id)) {
        const folder = map.get(id)
        if (!folder) break
        visited.add(id)
        path.push(folder)
        id = folder.parent
    }
    return path.reverse()
}

export async function transferMaterial(
    entry: MaterialEntry, target: string | null, operation: 'copy' | 'move',
    resolve: ResolveTransfer, newName?: string,
): Promise<'copied' | 'moved' | 'skipped'> {
    let choices: Record<string, unknown> = newName ? { resolution: 'rename', new_name: newName } : {}
    for (;;) {
        try {
            const response = await api.post('/resources/library/transfer/', {
                kind: entry.kind, id: entry.item.id, target, operation, ...choices,
            })
            return response.data.result
        } catch (error) {
            const issue = materialError(error)
            if (issue.code !== 'confirm_publish' && issue.code !== 'name_conflict') throw error
            const choice = await resolve(issue, entry)
            if (!choice) return 'skipped'
            choices = { ...choices, ...choice }
        }
    }
}

export function materialDownloadName(file: MaterialFile) {
    const path = file.file_url?.split(/[?#]/)[0] ?? ''
    const extension = path.split('/').pop()?.match(/\.[a-z0-9]{1,10}$/i)?.[0] ?? ''
    const name = file.title.replace(/[\x00-\x1f/\\]/g, '_').trim()
    if (!name) return undefined
    return name.toLowerCase().endsWith(extension.toLowerCase()) ? name : name + extension
}

export function safeMaterialLink(url: string) {
    try {
        const parsed = new URL(url)
        return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : null
    } catch { return null }
}

export async function previewMaterial(file: MaterialFile) {
    const path = proxyFileUrl(file.file_url)
    if (!path?.startsWith('/media/resources/')) return null
    const token = localStorage.getItem('accessToken')
    const response = await fetch(path, { headers: token ? { Authorization: 'Bearer ' + token } : {} })
    if (!response.ok) throw new Error('preview')
    const blob = await response.blob()
    const mime = blob.type.split(';')[0]
    const supported = /^(image\/(png|jpeg|gif|webp|avif)|audio\/(mpeg|wav|x-wav|ogg|mp4|flac)|video\/(mp4|webm|quicktime)|application\/pdf)$/
    if (!supported.test(mime)) return null
    if (mime === 'application/pdf' && await blob.slice(0, 5).text() !== '%PDF-') return null
    return { type: mime, url: URL.createObjectURL(blob) }
}
