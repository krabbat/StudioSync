import test from 'node:test'
import assert from 'node:assert/strict'
import { createPreviewSession, authorizedThumbnailEtag } from './materialPreviewSession.mjs'

const setup = () => {
    const revoked = []
    let next = 0
    const cache = createPreviewSession({
        maxBytes: 12, maxEntries: 2, createUrl: () => 'blob:' + (++next),
        revokeUrl: url => revoked.push(url),
    })
    return { cache, revoked }
}

test('reuses the exact same URL after leaving and returning to a tile', () => {
    const { cache, revoked } = setup()
    const first = cache.store('user/file/v1', { size: 5 })
    first.release()
    const second = cache.acquire('user/file/v1')
    assert.equal(second.url, first.url)
    assert.deepEqual(revoked, [])
    second.release()
})

test('different account or version has no matching session preview', () => {
    const { cache } = setup()
    cache.store('alice/file/v1', { size: 5 }).release()
    assert.equal(cache.acquire('bob/file/v1'), undefined)
    assert.equal(cache.acquire('alice/file/v2'), undefined)
})

test('eviction never revokes active tiles, releases are idempotent', () => {
    const { cache, revoked } = setup()
    const a = cache.store('a', { size: 8 })
    const b = cache.store('b', { size: 8 })
    assert.deepEqual(revoked, [])
    a.release()
    a.release()
    assert.deepEqual(revoked, [a.url])
    assert.equal(cache.acquire('a'), undefined)
    b.release()
})

test('logout revokes all URLs including active leases', () => {
    const { cache, revoked } = setup()
    const a = cache.store('a', { size: 5 })
    cache.clear()
    assert.deepEqual(revoked, [a.url])
    assert.equal(cache.acquire('a'), undefined)
    a.release()
})

test('version matching is exact and absent versions cannot authorize persistent blobs', () => {
    assert.equal(authorizedThumbnailEtag({ id: 'one', thumbnail_version: 'abc' }), '"one-abc"')
    assert.equal(authorizedThumbnailEtag({ id: 'one', file_version: 'abc' }), null)
})
