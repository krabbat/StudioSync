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

// Picker search is local to the permission-scoped candidate list.
export function matchesMaterialSearch(resource, query) {
    const simplify = value => normalize(value).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
    const terms = simplify(query).split(' ').filter(Boolean)
    const fields = [resource.title, resource.description, resource.composer, filename(resource),
        resource.title + (resource.file_extension || '')].map(simplify)
    return terms.every(term => fields.some(field => field.includes(term)))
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


// Use only folders returned by the permission-scoped API. If a parent is not
// visible (e.g. the student's protected container), its visible child is a root.
export function libraryFolderTree(folders, expanded, getLabel, locale) {
    const ids = new Set(folders.map(folder => folder.id))
    const children = new Map()
    const compare = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }).compare
    for (const folder of folders) {
        const parent = ids.has(folder.parent) ? folder.parent : null
        if (!children.has(parent)) children.set(parent, [])
        children.get(parent).push(folder)
    }
    const seen = new Set()
    const result = []
    function visit(parent, depth) {
        for (const folder of [...(children.get(parent) ?? [])].sort((a, b) => compare(getLabel(a), getLabel(b)) || compare(a.id, b.id))) {
            if (seen.has(folder.id)) continue
            seen.add(folder.id)
            const hasChildren = Boolean(children.get(folder.id)?.length)
            result.push({ folder, depth, hasChildren })
            if (hasChildren && expanded.has(folder.id)) visit(folder.id, depth + 1)
        }
    }
    visit(null, 0)
    return result
}

export function libraryScoreFolderIds(folders) {
    const result = new Set()
    for (const folder of folders) {
        if (folder.parent == null && folder.kind === 'normal' && normalize(folder.name).trim() === 'noten') {
            for (const id of libraryFolderIds(folders, folder.id, true)) result.add(id)
        }
    }
    return result
}
