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

// Each selector contains only siblings; the next level appears once its parent is selected.
export function libraryFolderLevels(folders, path) {
    const children = new Map()
    for (const folder of folders) {
        const parent = folder.parent ?? null
        if (!children.has(parent)) children.set(parent, [])
        children.get(parent).push(folder)
    }
    const parents = [null, ...path.map(folder => folder.id)]
    return parents.map((parent, index) => ({
        parent,
        selected: path[index]?.id ?? (index === 0 ? 'root' : ''),
        folders: children.get(parent) ?? [],
    })).filter((level, index) => index === 0 || level.folders.length > 0)
}

export function sortLibraryResources(resources, order, locale, getCategory, direction = ['upload', 'date', 'size'].includes(order) ? 'desc' : 'asc') {
    const compare = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }).compare
    const sign = direction === 'desc' ? -1 : 1
    const title = (a, b) => compare(a.title || filename(a), b.title || filename(b))
    const value = {
        upload: resource => Date.parse(resource.created_at ?? ''),
        date: resource => Date.parse(resource.updated_at ?? ''),
        size: resource => resource.file_size,
    }[order]
    return [...resources].sort((a, b) => {
        let primary = 0
        if (value) {
            const left = value(a), right = value(b)
            const leftKnown = Number.isFinite(left), rightKnown = Number.isFinite(right)
            if (leftKnown !== rightKnown) return leftKnown ? -1 : 1
            if (leftKnown && rightKnown) primary = (left - right) * sign
        } else if (order === 'type') primary = compare(getCategory(a), getCategory(b)) * sign
        else primary = title(a, b) * sign
        return primary || title(a, b) || compare(a.id, b.id)
    })
}
