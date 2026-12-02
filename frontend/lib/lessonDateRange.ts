import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'

export type LessonDateRange = { start: string; end: string }
export const LESSON_TIME_ZONE = 'Europe/Berlin'

export function calendarDate(day: string): Date {
    return new Date(day + 'T12:00:00Z')
}

export function dayKey(date: Date): string {
    return date.toISOString().slice(0, 10)
}

export function shiftDay(day: string, count: number): string {
    const date = calendarDate(day)
    date.setUTCDate(date.getUTCDate() + count)
    return dayKey(date)
}

export function berlinToday(now = new Date()): string {
    return formatInTimeZone(now, LESSON_TIME_ZONE, 'yyyy-MM-dd')
}

export function currentLessonWeek(now = new Date()): LessonDateRange {
    const today = berlinToday(now)
    const monday = shiftDay(today, -((calendarDate(today).getUTCDay() + 6) % 7))
    return { start: monday, end: shiftDay(monday, 6) }
}

export function orderedRange(first: string, second: string): LessonDateRange {
    return first <= second ? { start: first, end: second } : { start: second, end: first }
}

export function lessonRangeParams(range: LessonDateRange) {
    return {
        start_date: fromZonedTime(range.start + 'T00:00:00', LESSON_TIME_ZONE).toISOString(),
        start_before: fromZonedTime(shiftDay(range.end, 1) + 'T00:00:00', LESSON_TIME_ZONE).toISOString(),
    }
}

export function monthKey(day: string): string {
    return day.slice(0, 7) + '-01'
}

export function shiftMonth(month: string, count: number): string {
    const date = calendarDate(monthKey(month))
    date.setUTCMonth(date.getUTCMonth() + count)
    return dayKey(date)
}

export function calendarDays(month: string): string[] {
    const first = monthKey(month)
    const monday = shiftDay(first, -((calendarDate(first).getUTCDay() + 6) % 7))
    return Array.from({ length: 42 }, (_, index) => shiftDay(monday, index))
}
