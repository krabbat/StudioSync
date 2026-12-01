// Fetch every DRF page using the existing authenticated relative API endpoint.
export async function fetchAllLibraryPages(getPage) {
    const items = new Map()
    for (let page = 1; ; page++) {
        const data = await getPage(page)
        const results = Array.isArray(data) ? data : data?.results
        if (!Array.isArray(results)) throw new Error('Invalid library response')
        for (const item of results) items.set(item.id, item)
        if (Array.isArray(data) || !data.next) return [...items.values()]
        if (!results.length) throw new Error('Empty intermediate library page')
    }
}

function normalize(value) {
    return String(value ?? '').normalize('NFKC').toLowerCase()
}

function filename(resource) {
    const value = resource.file_url || resource.file || ''
    const name = String(value).split(/[?#]/)[0].split('/').pop() || ''
    try { return decodeURIComponent(name) } catch { return name }
}

export function libraryFolderIds(folders, folderId, includeChildren) {
    if (folderId === 'root') return null
    const children = new Map()
    for (const folder of folders) {
        if (!children.has(folder.parent)) children.set(folder.parent, [])
        children.get(folder.parent).push(folder.id)
    }
    const ids = new Set([folderId])
    if (includeChildren) {
        for (const id of ids) {
            for (const child of children.get(id) ?? []) ids.add(child)
        }
    }
    return ids
}

export function filterLibraryResources(resources, scope, type, query, getCategory) {
    const search = normalize(query.trim())
    const simplified = value => normalize(value).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')
    const simplifiedSearch = simplified(search)
    return resources.filter(resource => {
        if (scope && !scope.has(resource.folder)) return false
        if (type !== 'all' && getCategory(resource) !== type) return false
        if (!search) return true
        return [resource.title, resource.description, filename(resource)].some(value =>
            normalize(value).includes(search) || simplified(value).includes(simplifiedSearch))
    })
}

export function sortLibraryResources(resources, order, locale, getCategory) {
    const compare = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }).compare
    const primary = {
        date: (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at),
        size: (a, b) => (b.file_size ?? 0) - (a.file_size ?? 0),
        type: (a, b) => compare(getCategory(a), getCategory(b)),
    }[order]
    return [...resources].sort((a, b) => primary?.(a, b) ||
        compare(a.title || filename(a), b.title || filename(b)) || compare(a.id, b.id))
}
