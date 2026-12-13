const DAY = 86400000

// The existing ICS importer stores date-only events at UTC midnight.
// Interpret those as calendar dates, not local clock times (including DST).
export function allDayRange(event) {
    const start = Date.parse(event.start_dt)
    const end = Date.parse(event.end_dt)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start % DAY !== 0 || end % DAY !== 0 || end < start) return null
    return { start, end: end === start ? start + DAY : end }
}

export function allDayOn(event, dateKey) {
    const range = allDayRange(event)
    const day = Date.parse(dateKey + 'T00:00:00Z')
    return Boolean(range && range.start <= day && day < range.end)
}

// Clip to the visible week, then pack overlapping strips into separate rows.
// End dates are exclusive, as in iCalendar.
export function weekAllDayStrips(events, firstDateKey) {
    const first = Date.parse(firstDateKey + 'T00:00:00Z')
    const spans = events.flatMap(event => {
        const range = allDayRange(event)
        if (!range) return []
        const start = Math.max(0, (range.start - first) / DAY)
        const end = Math.min(7, (range.end - first) / DAY)
        return start < end ? [{ event, start, end }] : []
    }).sort((a, b) => a.start - b.start || b.end - a.end || a.event.id.localeCompare(b.event.id))
    const laneEnds = []
    return spans.map(span => {
        let lane = laneEnds.findIndex(end => end <= span.start)
        if (lane === -1) lane = laneEnds.length
        laneEnds[lane] = span.end
        return { ...span, lane }
    })
}
