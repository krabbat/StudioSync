import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchAllLibraryPages, filterLibraryResources, libraryFolderIds, sortLibraryResources } from './materialLibrary.mjs'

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
