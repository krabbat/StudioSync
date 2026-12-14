export function createICloudSyncQueue<T>(config: {
    sync: (account: string) => Promise<T>
    isBusy: (error: unknown) => boolean
    wait?: (ms: number) => Promise<void>
    retryDelay?: number
    maxBusyRetries?: number
}): (account: string) => Promise<T>
