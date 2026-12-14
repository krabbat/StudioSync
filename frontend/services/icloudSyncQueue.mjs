// A request arriving after a run starts belongs to the next batch; it must
// never be satisfied by a snapshot that may predate the saved appointment.
export function createICloudSyncQueue({sync, isBusy, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), retryDelay = 2000, maxBusyRetries = 150}) {
    const accounts = new Map()
    async function drain(account, state) {
        while (state.pending.length) {
            const batch = state.pending.splice(0)
            try {
                let retries = 0
                let result
                for (;;) {
                    try {
                        result = await sync(account)
                        break
                    } catch (error) {
                        if (!isBusy(error) || retries >= maxBusyRetries) throw error
                        retries++
                        await wait(retryDelay)
                        // No sync ran when the server returned busy. Include
                        // additional saved edits in the retry, not another run.
                        batch.push(...state.pending.splice(0))
                    }
                }
                for (const waiter of batch) waiter.resolve(result)
            } catch (error) {
                for (const waiter of batch) waiter.reject(error)
            }
        }
        accounts.delete(account)
    }
    return function request(account) {
        return new Promise((resolve, reject) => {
            let state = accounts.get(account)
            if (state) {
                state.pending.push({resolve, reject})
                return
            }
            state = {pending: [{resolve, reject}]}
            accounts.set(account, state)
            void drain(account, state)
        })
    }
}
