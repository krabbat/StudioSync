import test from 'node:test'
import assert from 'node:assert/strict'
import { allDayRange, allDayOn, weekAllDayStrips } from '../lib/externalCalendarDays.mjs'

const event = (id, start, end) => ({id, start_dt:start, end_dt:end})
const christmas = event('ferien','2026-12-23T00:00:00Z','2027-01-03T00:00:00Z')
const eve = event('heiligabend','2026-12-24T00:00:00Z','2026-12-25T00:00:00Z')
const lesson = event('timed','2026-12-24T15:00:00Z','2026-12-24T16:00:00Z')

test('date-only events span every day, with exclusive end and no timezone shift',()=>{
    assert.equal(allDayOn(christmas,'2026-12-22'),false)
    assert.equal(allDayOn(christmas,'2026-12-23'),true)
    assert.equal(allDayOn(christmas,'2027-01-02'),true)
    assert.equal(allDayOn(christmas,'2027-01-03'),false)
    assert.equal(allDayOn(eve,'2026-12-24'),true)
    assert.equal(allDayOn(eve,'2026-12-25'),false)
    assert.equal(allDayRange(lesson),null)
    assert.equal(allDayOn(event('summer','2027-07-01T00:00:00Z','2027-07-02T00:00:00Z'),'2027-07-01'),true)
})
test('continuous bars are clipped at week boundaries and overlapping bars get separate lanes',()=>{
    const first = weekAllDayStrips([eve,christmas,lesson],'2026-12-21')
    assert.deepEqual(first.map(({event,start,end,lane})=>[event.id,start,end,lane]),[['ferien',2,7,0],['heiligabend',3,4,1]])
    const next = weekAllDayStrips([christmas],'2026-12-28')
    assert.deepEqual(next.map(({start,end,lane})=>[start,end,lane]),[[0,6,0]])
})
test('cached date-only events without DTEND occupy one day',()=>{
    const noEnd = event('single','2026-12-24T00:00:00Z','2026-12-24T00:00:00Z')
    assert.equal(allDayOn(noEnd,'2026-12-24'),true)
    assert.equal(allDayOn(noEnd,'2026-12-25'),false)
})
