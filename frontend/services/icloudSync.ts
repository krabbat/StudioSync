import axios from 'axios'
import api from './api'
import { createICloudSyncQueue } from './icloudSyncQueue.mjs'

// Shared by the timetable and teaching list, including manual sync.
// The backend still serializes requests from all browsers and Django-Q.
export const requestICloudSync = createICloudSyncQueue({
    sync: account => api.post('/core/calendar/icloud/sync/', {expected_user: account}),
    isBusy: error => axios.isAxiosError(error)
        && error.response?.status === 409
        && error.response.data?.code === 'icloud_sync_busy',
})
