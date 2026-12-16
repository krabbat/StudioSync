import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchAllLibraryPages, filterLibraryResources, matchesMaterialSearch, libraryFolderIds, libraryFolderLevels, libraryFolderTree, libraryScoreFolderIds, sortLibraryResources } from './materialLibrary.mjs'

const files = [
    { id: '1', folder: null, title: 'Etüde', resource_type: 'pdf' },
    { id: '2', folder: 'piano', title: 'Sonate 1', file_url: '/media/Sonate_1.pdf', resource_type: 'pdf' },
    { id: '3', folder: 'nested', title: 'Hörbeispiel', file_url: '/media/H%C3%B6rbeispiel.mp3', resource_type: 'audio' },
]
const folders = [{ id: 'piano', parent: null }, { id: 'nested', parent: 'piano' }]
const filter = (folder, type, query = '', descendants = false) =>
    filterLibraryResources(files, libraryFolderIds(folders, folder, descendants), type, query, r => r.resource_type).map(r => r.id)

test('root lists files in every folder; explicit folder navigation remains scoped', () => {
    assert.deepEqual(filter('root', 'all'), ['1', '2', '3'])
    assert.deepEqual(filter('piano', 'all'), ['2'])
})

test('type and search combine with the selected folder and optional descendants', () => {
    assert.deepEqual(filter('root', 'pdf'), ['1', '2'])
    assert.deepEqual(filter('piano', 'audio'), [])
    assert.deepEqual(filter('piano', 'audio', 'Hörbeispiel', true), ['3'])
})

test('search uses title, original stored filename and decoded URL basename', () => {
    assert.deepEqual(filter('piano', 'all', 'Hörbeispiel.mp3', true), ['3'])
    assert.deepEqual(filter('root', 'all', 'SONATE_1.PDF'), ['2'])
    assert.deepEqual(filter('root', 'all', 'Sonate_1'), ['2'])
    assert.deepEqual(filter('root', 'audio', 'Sonate'), [])
})

test('loads all pages, even when total exceeds 20', async () => {
    const calls = []
    const result = await fetchAllLibraryPages(async page => {
        calls.push(page)
        return { results: Array.from({ length: page === 1 ? 20 : 3 }, (_, i) => ({ id: (page-1)*20+i })), next: page === 1 ? '/next' : null }
    })
    assert.deepEqual(calls, [1, 2])
    assert.equal(result.length, 23)
})

test('supports unpaginated library response and rejects invalid responses', async () => {
    assert.deepEqual(await fetchAllLibraryPages(async () => files), files)
    await assert.rejects(fetchAllLibraryPages(async () => ({})))
})

test('sorts by natural title, newest modification, size and category', () => {
    const items = [
        { ...files[0], title: 'Sonate 10', updated_at: '2026-01-02', file_size: 100 },
        { ...files[1], title: 'Sonate 2', updated_at: '2026-01-01', file_size: 50 },
        { ...files[2], updated_at: '2026-01-03', file_size: 10 },
    ]
    const sort = key => sortLibraryResources(items, key, 'de', r => r.resource_type).map(r => r.id)
    assert.deepEqual(sort('title'), ['3', '2', '1'])
    assert.deepEqual(sort('date'), ['3', '1', '2'])
    assert.deepEqual(sort('size'), ['1', '2', '3'])
    assert.deepEqual(sort('type'), ['3', '2', '1'])
})

test('folder selectors reveal only the next level of the selected branch', () => {
    const hierarchy = [
        { id: 'notes', parent: null }, { id: 'audio', parent: null },
        { id: 'piano', parent: 'notes' }, { id: 'guitar', parent: 'notes' },
        { id: 'pieces', parent: 'piano' }, { id: 'playbacks', parent: 'audio' },
    ]
    const ids = path => libraryFolderLevels(hierarchy, path).map(level => [level.selected, level.folders.map(folder => folder.id)])
    assert.deepEqual(ids([]), [['root', ['notes', 'audio']]])
    assert.deepEqual(ids([hierarchy[0]]), [['notes', ['notes', 'audio']], ['', ['piano', 'guitar']]])
    assert.deepEqual(ids([hierarchy[0], hierarchy[2]]), [['notes', ['notes', 'audio']], ['piano', ['piano', 'guitar']], ['', ['pieces']]])
    assert.deepEqual(ids([hierarchy[1]]), [['audio', ['notes', 'audio']], ['', ['playbacks']]])
    assert.deepEqual(ids([hierarchy[1], hierarchy[5]]), [['audio', ['notes', 'audio']], ['playbacks', ['playbacks']]])
})

test('sort direction is reversible for titles, upload, update, size and type; missing values stay last', () => {
    const items = [
        { ...files[0], title: 'Sonate 10', created_at: '2026-01-03', updated_at: '2026-01-01', file_size: 100 },
        { ...files[1], title: 'Sonate 2', created_at: '2026-01-01', updated_at: '2026-01-02', file_size: 10 },
        { ...files[2], title: 'Arie', created_at: '2026-01-02', updated_at: '2026-01-03', file_size: 50 },
        { id: '4', title: 'Zugabe', resource_type: 'video', file_size: null },
    ]
    const sort = (order, direction) => sortLibraryResources(items, order, 'de', r => r.resource_type, direction).map(r => r.id)
    assert.deepEqual(sort('title', 'asc'), ['3', '2', '1', '4'])
    assert.deepEqual(sort('title', 'desc'), ['4', '1', '2', '3'])
    assert.deepEqual(sort('upload', 'asc'), ['2', '3', '1', '4'])
    assert.deepEqual(sort('upload', 'desc'), ['1', '3', '2', '4'])
    assert.deepEqual(sort('date', 'asc'), ['1', '2', '3', '4'])
    assert.deepEqual(sort('date', 'desc'), ['3', '2', '1', '4'])
    assert.deepEqual(sort('size', 'asc'), ['2', '3', '1', '4'])
    assert.deepEqual(sort('size', 'desc'), ['1', '3', '2', '4'])
    assert.deepEqual(sort('type', 'asc'), ['3', '2', '1', '4'])
    assert.deepEqual(sort('type', 'desc'), ['4', '2', '1', '3'])
})


test('folder tree reveals only expanded visible branches, and keeps personal folders reachable', () => {
    const hierarchy = [
        { id: 'notes', name: 'Noten', parent: null, kind: 'normal' },
        { id: 'audio', name: 'Audio', parent: null, kind: 'normal' },
        { id: 'piano', name: 'Klavier', parent: 'notes', kind: 'normal' },
        { id: 'pieces', name: 'Stücke', parent: 'piano', kind: 'normal' },
        { id: 'own', name: 'Eigener Ordner', parent: 'unavailable', kind: 'personal' },
        { id: 'unrelated', name: 'Noten', parent: 'audio', kind: 'normal' },
    ]
    const rows = expanded => libraryFolderTree(hierarchy, new Set(expanded), f => f.name, 'de').map(r => [r.folder.id, r.depth, r.hasChildren])
    assert.deepEqual(rows([]), [['audio', 0, true], ['own', 0, false], ['notes', 0, true]])
    assert.deepEqual(rows(['notes', 'piano']), [['audio', 0, true], ['own', 0, false], ['notes', 0, true], ['piano', 1, true], ['pieces', 2, false]])
    assert.deepEqual([...libraryScoreFolderIds(hierarchy)], ['notes', 'piano', 'pieces'])
    assert.equal(libraryScoreFolderIds(hierarchy.slice(1)).size, 0)
})


test('material picker search matches titles, extensions, decoded filenames and multiple terms', () => {
    const candidates = [
        { title: 'Für Elise', file_extension: '.pdf', composer: 'Beethoven' },
        { title: 'Sonate 1', file_url: '/media/Sonate_1.pdf' },
        { title: 'Aufnahme', file_url: '/media/F%C3%BCr_Elise.mp3' },
    ]
    const results = query => candidates.filter(item => matchesMaterialSearch(item, query)).map(item => item.title)
    assert.deepEqual(results(''), ['Für Elise', 'Sonate 1', 'Aufnahme'])
    assert.deepEqual(results('ELISE'), ['Für Elise', 'Aufnahme'])
    assert.deepEqual(results('Beethoven Elise'), ['Für Elise'])
    assert.deepEqual(results('elise.pdf'), ['Für Elise'])
    assert.deepEqual(results('Sonate_1'), ['Sonate 1'])
    assert.deepEqual(results('Für Elise.mp3'), ['Aufnahme'])
    assert.deepEqual(results('nicht vorhanden'), [])
})
