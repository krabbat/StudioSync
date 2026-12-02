import test from 'node:test'
import assert from 'node:assert/strict'
import { createPdfPageCache, createPdfRenderQueue } from './materialPdfPageCache.mjs'

test('retains a rendered page when leaving and returning', () => {
    let next = 0
    const revoked = []
    const cache = createPdfPageCache({maxBytes: 20, createUrl: () => String(++next), revokeUrl: url => revoked.push(url)})
    const first = cache.put('1:2048', {size: 5})
    first.release()
    const hit = cache.get('1:2048')
    assert.equal(hit.url, first.url)
    assert.deepEqual(revoked, [])
    assert.equal(cache.get('1:4096'), undefined)
    hit.release()
    cache.clear()
    assert.deepEqual(revoked, [first.url])
})

test('cache eviction only removes released images', () => {
    let next = 0
    const revoked = []
    const cache = createPdfPageCache({maxBytes: 10, createUrl: () => String(++next), revokeUrl: url => revoked.push(url)})
    const a = cache.put('a', {size: 8})
    const b = cache.put('b', {size: 8})
    assert.deepEqual(revoked, [])
    a.release()
    assert.deepEqual(revoked, [a.url])
    b.release()
})

test('renders sequentially, skips canceled work and continues after errors', async () => {
    const schedule = createPdfRenderQueue()
    const order = []
    const a = schedule(async () => { order.push('a start'); await Promise.resolve(); order.push('a end') })
    const b = schedule(() => { order.push('canceled') }, () => true)
    const c = schedule(() => { order.push('error'); throw Error('render') })
    const d = schedule(() => { order.push('d') })
    await Promise.all([a, b, c.catch(() => {}), d])
    assert.deepEqual(order, ['a start', 'a end', 'error', 'd'])
})
