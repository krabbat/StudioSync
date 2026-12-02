'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import api from '@/services/api'
import { lessonRangeParams, type LessonDateRange } from '@/lib/lessonDateRange'

export function useLessonDateRange(range: LessonDateRange) {
    const t = useTranslations('Lessons')
    const { start_date, start_before } = lessonRangeParams(range)
    const key = start_date + '/' + start_before
    const activeKey = useRef<string | null>(null)
    const sequence = useRef(0)
    const [result, setResult] = useState<{ key: string; lessons: any[]; failed: boolean } | null>(null)
    const refetch = useCallback(async () => {
        if (activeKey.current !== key) return
        const request = ++sequence.current
        try {
            const response = await api.get('/lessons/', { params: { start_date, start_before } })
            if (activeKey.current !== key || sequence.current !== request) return
            const data = response.data
            if (!Array.isArray(data)) throw new Error('Expected complete date range')
            setResult({ key, lessons: data, failed: false })
        } catch {
            if (activeKey.current === key && sequence.current === request) {
                setResult(old => ({ key, lessons: old?.key === key ? old.lessons : [], failed: true }))
            }
        }
    }, [key, start_date, start_before])

    useEffect(() => {
        activeKey.current = key
        void refetch()
        const timer = window.setInterval(() => {
            if (!document.hidden) void refetch()
        }, 120000)
        return () => {
            activeKey.current = null
            sequence.current++
            window.clearInterval(timer)
        }
    }, [key, refetch])

    return {
        lessons: result?.key === key ? result.lessons : [],
        loading: result?.key !== key,
        error: result?.key === key && result.failed ? t('rangeLoadFailed') : '',
        refetch,
    }
}
