import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const dir='app/dashboard/teaching-concept/'
const main=read(dir+'ConceptWorkspace.tsx'),history=read(dir+'history.ts')
const source=history.slice(history.indexOf('const dayKey='),history.indexOf('export function compareHistory'))
const fn=new Function(source.replaceAll('export function','function').replaceAll(':Appointment[]','').replaceAll(':Appointment|null','').replaceAll(':Appointment','').replaceAll('date:Date','date').replaceAll('selectedId:string','selectedId').replaceAll('l.end!','l.end')+';return planningAppointment')()
const now=new Date('2026-12-09T14:15:00+01:00')
const lesson=(id,date,end,status='scheduled',appointment_status=status)=>({id,date,end,status,appointment_status})
const current=lesson('today','2026-12-09T14:00:00+01:00','2026-12-09T14:45:00+01:00')
const next=lesson('next','2026-12-16T14:00:00+01:00','2026-12-16T14:45:00+01:00')
const earlier=lesson('earlier','2026-12-09T13:00:00+01:00','2026-12-09T13:45:00+01:00','completed')
test('current lesson wins even before tracker is started',()=>{
 assert.equal(fn([earlier,current],next,'earlier',now).id,'today')
 assert.equal(fn([current],next,'',now).id,'today')
 assert.equal(fn([current],next,'',new Date('2026-12-09T10:00:00+01:00')).id,'today')
 assert.equal(fn([earlier],next,'',now).id,'earlier')
})
test('cancelled and absent appointments excluded; next appointment fallback',()=>{
 for(const status of ['cancelled','no_show','student_cancelled','teacher_cancelled'])assert.equal(fn([{...current,status}],next,'today',now).id,'next')
 assert.equal(fn([{...current,status:'completed',appointment_status:'cancelled'}],next,'today',now).id,'next')
 assert.equal(fn([earlier],next,'earlier',new Date('2026-12-10T10:00:00+01:00')).id,'next')
 assert.equal(fn([],null,'',now),undefined)
})
test('Berlin calendar day at UTC boundary',()=>{
 const late=lesson('late','2026-12-09T23:40:00+01:00','2026-12-10T00:00:00+01:00')
 const following=lesson('following','2026-12-10T00:10:00+01:00','2026-12-10T00:45:00+01:00')
 assert.equal(fn([late],following,'late',new Date('2026-12-09T23:50:00+01:00')).id,'late')
 assert.equal(fn([late,following],following,'late',new Date('2026-12-10T00:05:00+01:00')).id,'following')
})
test('red badge derives from live unfinished plans and links to pupil planning',()=>{
 assert.match(main,/hasOpenPlan=state.plan.some\(row=>!row.done\)/)
 assert.match(main,/\{hasOpenPlan&&<Link href=\{root\+'\/planning\?student='\+encodeURIComponent\(profile.id\)\}/)
 assert.match(main,/data-open-plan-badge[^>]*bg-red-600/)
 assert.match(main,/appointment=planningAppointment\(profile.lessons,profile.next_appointment,lessonId\)/)
 for(const lang of ['de','en'])assert.ok(JSON.parse(read('messages/'+lang+'.json')).TeachingConcept.openPlanWarning)
})
