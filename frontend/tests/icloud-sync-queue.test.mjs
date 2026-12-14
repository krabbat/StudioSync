import test from 'node:test'
import assert from 'node:assert/strict'
import { createICloudSyncQueue } from '../services/icloudSyncQueue.mjs'

const deferred = () => {
    let resolve, reject
    const promise = new Promise((res, rej) => {resolve = res; reject = rej})
    return {promise, resolve, reject}
}
const busy = new Error('busy')
const tick = () => Promise.resolve()

test('rapid saves during a sync coalesce into exactly one subsequent run', async () => {
    const runs = []
    const request = createICloudSyncQueue({sync: account => {
        assert.equal(account, 'a')
        const run = deferred()
        runs.push(run)
        return run.promise
    }, isBusy: error => error === busy})
    const first = request('a')
    const second = request('a')
    const third = request('a')
    assert.equal(runs.length, 1)
    runs[0].resolve('first')
    assert.equal(await first, 'first')
    assert.equal(runs.length, 2)
    const fourth = request('a')
    runs[1].resolve('second')
    assert.deepEqual(await Promise.all([second, third]), ['second', 'second'])
    assert.equal(runs.length, 3)
    runs[2].resolve('third')
    assert.equal(await fourth, 'third')
})

test('server lock contention retries and includes edits saved during the delay', async () => {
    const delay = deferred()
    let runs = 0
    const request = createICloudSyncQueue({
        sync: async () => {if (++runs === 1) throw busy; return 'ok'},
        isBusy: error => error === busy,
        wait: () => delay.promise
    })
    const first = request('a')
    await tick()
    const second = request('a')
    delay.resolve()
    assert.deepEqual(await Promise.all([first, second]), ['ok', 'ok'])
    assert.equal(runs, 2)
})

test('real failures are not retried and pending saves are still processed', async () => {
    const error = new Error('network')
    const run = deferred()
    let calls = 0
    const request = createICloudSyncQueue({
        sync: () => ++calls === 1 ? run.promise : Promise.resolve('ok'),
        isBusy: error => error === busy
    })
    const first = request('a')
    const second = request('a')
    const failure = assert.rejects(first, /network/)
    run.reject(error)
    await failure
    assert.equal(await second, 'ok')
    assert.equal(calls, 2)
})

test('persistent busy responses have a bounded retry budget', async () => {
    let calls = 0
    const request = createICloudSyncQueue({
        sync: async () => {calls++; throw busy},
        isBusy: error => error === busy,
        wait: async () => {},
        maxBusyRetries: 2
    })
    await assert.rejects(request('a'), /busy/)
    assert.equal(calls, 3)
})
