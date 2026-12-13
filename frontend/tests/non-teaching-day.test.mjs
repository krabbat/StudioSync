import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root),'utf8')
test('neutral cancellation is available in all existing cancellation dialogs',()=>{
 for(const path of ['components/LessonDeleteDialog.tsx','components/LessonBookingDialog.tsx','components/StudentLessonAccountCard.tsx']){
  assert.match(read(path),/<option value="non_teaching_day">/)
 }
 assert.match(read('app/dashboard/teaching-concept/AbsenceReview.tsx'),/'teacher_cancelled','non_teaching_day','tracking_error'/)
})
test('German and English labels are present for neutral cancellations',()=>{
 for(const lang of ['de','en']){
  const d=JSON.parse(read('messages/'+lang+'.json'))
  for(const ns of ['Schedule','LessonCancellation']){
   assert.ok(d[ns].nonTeachingDay)
   assert.ok(d[ns].nonTeachingDayQuotaNote)
  }
  assert.ok(d.Lessons.nonTeachingDay)
  assert.ok(d.TeachingConcept.absenceReason_non_teaching_day)
  assert.ok(d.TeachingConcept.appointment_non_teaching_day)
  assert.ok(d.LessonAccount.non_teaching_day)
  assert.ok(d.LessonAccount.nonTeachingDays)
 }
})

test('holiday appointments use yellow in both calendar views without changing their title',()=>{
 const calendar=read('app/dashboard/schedule/page.tsx')
 assert.equal((calendar.match(/non_teaching_day"\) \? "bg-warning-soft border-warning(?: text-warning)?"/g)||[]).length,2)
 assert.ok(!calendar.includes('tr("nonTeachingDay")} · '))
})
