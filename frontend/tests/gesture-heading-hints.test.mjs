import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('material opening hint is visible next to the library title',()=>{
 assert.match(read('app/dashboard/resources/page.tsx'),/<PageHeading title=\{<>\{t\('resourcesLibrary'\)\}<span data-material-open-hint[^>]*>\{t\('doubleTapOpenHint'\)\}/)
})
test('new appointment hint is visible in the period header in both calendar views',()=>{
 const source=read('app/dashboard/schedule/page.tsx')
 const header=source.slice(source.indexOf('{/* Period Navigation */}'),source.indexOf('{/* Print Header */}'))
 assert.match(header,/data-calendar-booking-hint[^>]*>\{tr\('doubleTapNewBookingHint'\)\}/)
 assert.equal((source.match(/onDoubleClick=/g)||[]).length,4)
})
test('both hints are translated',()=>{
 const de=JSON.parse(read('messages/de.json')),en=JSON.parse(read('messages/en.json'))
 assert.equal(de.Resources.doubleTapOpenHint,'Doppeltipp zum Öffnen')
 assert.equal(de.Schedule.doubleTapNewBookingHint,'Doppeltipp neuer Termin')
 assert.ok(en.Resources.doubleTapOpenHint)
 assert.ok(en.Schedule.doubleTapNewBookingHint)
})
