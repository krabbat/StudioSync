type CalendarEvent = { id: string; start_dt: string; end_dt: string }
export function allDayRange(event: CalendarEvent): { start: number; end: number } | null
export function allDayOn(event: CalendarEvent, dateKey: string): boolean
export function weekAllDayStrips<T extends CalendarEvent>(events: T[], firstDateKey: string): { event: T; start: number; end: number; lane: number }[]
