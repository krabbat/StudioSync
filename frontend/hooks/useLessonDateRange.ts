'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import api from '@/services/api'
import { lessonRangeParams, shiftDay, type LessonDateRange } from '@/lib/lessonDateRange'

export function useLessonDateRange(range: LessonDateRange, family=false, userId='') {
    const t = useTranslations('Lessons')
    const { start_date, start_before } = lessonRangeParams(range)
    const key = JSON.stringify([start_date,start_before,family,userId])
    const rangeStart=range.start, rangeEnd=range.end
    const activeKey = useRef<string | null>(null)
    const sequence = useRef(0)
    const [result, setResult] = useState<{ key: string; lessons: any[]; failed: boolean } | null>(null)
    const refetch = useCallback(async () => {
        if (activeKey.current !== key) return
        const request = ++sequence.current
        try {
            let data: any[]
            if(family){
                // The calendar endpoint accepts at most 62 days per request.
                // Preserve the full inclusive date range selected in the overview.
                const end=shiftDay(rangeEnd,1)
                const rows=new Map<string,any>()
                for(let start=rangeStart;start<end;){
                    const next=shiftDay(start,62)
                    const upper=next<end?next:end
                    const response=await api.get('/lessons/family-calendar/',{params:{start_date:start,end_date:upper}})
                    if(activeKey.current!==key||sequence.current!==request)return
                    if(!Array.isArray(response.data?.lessons))throw new Error('Expected family calendar')
                    for(const row of response.data.lessons)rows.set(row.id,row)
                    start=upper
                }
                data=[...rows.values()].sort((a,b)=>a.scheduled_start.localeCompare(b.scheduled_start))
            }else{
                const response = await api.get('/lessons/', { params: { start_date, start_before } })
                data=response.data
            }
            if (activeKey.current !== key || sequence.current !== request) return
            if (!Array.isArray(data)) throw new Error('Expected complete date range')
            setResult({ key, lessons: data, failed: false })
        } catch {
            if (activeKey.current === key && sequence.current === request) {
                setResult(old => ({ key, lessons: !family && old?.key === key ? old.lessons : [], failed: true }))
            }
        }
    }, [key, start_date, start_before, family, rangeStart, rangeEnd])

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
