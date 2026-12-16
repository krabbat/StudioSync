import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('one accessible info component opens and closes an independent dialog',()=>{
 const s=read('components/ui/gesture-info.tsx')
 assert.match(s,/<Info size=\{18\}/)
 assert.match(s,/aria-haspopup="dialog"/)
 assert.match(s,/el.showModal\(\)/)
 assert.match(s,/createPortal\(<dialog/)
 assert.match(s,/closest\('dialog'\)/)
 assert.match(s,/document.fullscreenElement/)
 assert.match(s,/onCancel=/)
 assert.match(s,/e.key==='Escape'/)
})
test('library and calendar replace old written hints, preserving their gestures',()=>{
 const library=read('app/dashboard/resources/ResourcesWorkspace.tsx'),calendar=read('components/ScheduleWorkspace.tsx')
 assert.match(library,/<GestureInfo className="ml-2" gestures=\{\['openMaterial','materialContext'\]\}/)
 assert.doesNotMatch(library,/data-material-open-hint|doubleTapOpenHint/)
 assert.match(calendar,/<GestureInfo gestures=\{familyMode\?\['calendarSwipe'\]:\['newAppointment','editAppointment','calendarSwipe'\]\}/)
 assert.doesNotMatch(calendar,/data-calendar-booking-hint|doubleTapNewBookingHint/)
 assert.equal((calendar.match(/onDoubleClick=/g)||[]).length,4)
})
test('audio, score and drawing controls describe their own supported gestures',()=>{
 const dir='app/dashboard/resources/'
 assert.match(read(dir+'MaterialAudioPlayer.tsx'),/<GestureInfo gestures=\{\['audioJump','audioToggle','audioVolume'\]\}/)
 assert.match(read(dir+'MaterialPdfViewer.tsx'),/audioControls\?\['scoreJump','scoreToggle','zoom'\]:\['zoom'\]/)
 assert.match(read(dir+'MaterialImageScore.tsx'),/<GestureInfo gestures=\{\['scoreJump','scoreToggle','zoom'\]\}/)
 const draw=read('app/dashboard/teaching-concept/DrawingPad.tsx')
 assert.match(draw,/requireActivation&&!expanded\?\['activateWriting','penChoice','undoDrawing','drawingZoom','straightLine'\]/)
 assert.match(draw,/practiceWritingButton/)
 assert.match(draw,/setActivated\(v=>!v\)/)
})
test('scope is a single click expandable selection and not a direct toggle',()=>{
 const s=read('components/LessonScopeControl.tsx')
 assert.match(s,/onClick=\{\(\)=>setExpanded\(old=>!old\)\}/)
 assert.match(s,/choices.map\(choice=>/)
 assert.match(s,/onChange\(choice.value\);setExpanded\(false\)/)
 assert.match(s,/value:'all'/)
 assert.match(s,/value:'my_lessons'/)
 assert.doesNotMatch(s,/holdTimer|clickTimer|onPointerDown=/)
})
test('lessons page has no template section or creation controls but retains bookings',()=>{
 const s=read('components/LessonsWorkspace.tsx')
 assert.doesNotMatch(s,/Lesson Plans Section|newTemplate|showPlanModal|useLessonPlans|ResourceSelector/)
 assert.match(s,/<LessonBookingDialog/)
 assert.match(s,/<LessonDeleteDialog/)
 assert.match(s,/<PageAction onClick=\{openNewLesson\}/)
})
test('all gesture help entries have both localizations and new page title',()=>{
 const de=JSON.parse(read('messages/de.json')),en=JSON.parse(read('messages/en.json'))
 assert.equal(de.Lessons.lessonsPlans,'Unterricht')
 assert.equal(en.Lessons.lessonsPlans,'Lessons')
 assert.deepEqual(Object.keys(de.GestureHelp),Object.keys(en.GestureHelp))
 for(const m of [de,en]){
  for(const key of Object.keys(m.GestureHelp).filter(k=>!['title','close'].includes(k))){
   assert.ok(m.GestureHelp[key].action&&m.GestureHelp[key].detail)
  }
  assert.ok(m.TeachingConcept.practiceWritingButton)
  assert.ok(!m.Resources.doubleTapOpenHint&&!m.Schedule.doubleTapNewBookingHint)
 }
})
