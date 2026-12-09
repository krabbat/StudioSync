import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('absence dialog requires explicit classification, not a default',()=>{
 const review=read('app/dashboard/teaching-concept/AbsenceReview.tsx')
 const main=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 assert.match(review,/useState<Reason\|''>\(''\)/)
 assert.match(review,/setReason\(''\);setComment\(''\);setCredit\(null\)/)
 assert.match(review,/onCancel=\{e=>e.preventDefault\(\)\}/)
 assert.match(review,/setQueue\(data.pending\)/)
 assert.match(review,/reason==='other'&&\(credit===null\|\|!comment.trim\(\)\)/)
 assert.match(review,/lesson_id:current.id,reason,comment/)
 assert.match(main,/<AbsenceReview key=\{profile.id\}/)
})
test('new note starts empty; only an unsaved draft or explicit archive selection opens existing text',()=>{
 const editor=read('app/dashboard/teaching-concept/StudentTextNotes.tsx')
 const main=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 assert.doesNotMatch(editor,/selectedByStudent|data\[0\]/)
 assert.match(editor,/if\(recovered\)\{adopt\(recovered\);report\('dirty'\)/)
 assert.match(editor,/else\{adopt\(fresh\(\)\);report\('saved'\)\}/)
 assert.match(editor,/openNote\(note\)/)
 assert.match(editor,/min-h-20/)
 assert.match(editor,/await flushLatest.current\(\)&&!materialId\)\{adopt\(fresh\(\)\)/)
 assert.match(editor,/if\(recovered\?\.task\)\{/)
 assert.match(editor,/textNoteFinishShort/)
 assert.match(editor,/setNotes\(\[note\]\)/)
 assert.match(main,/key=\{profile.id\+':text-notes:'\+view\}/)
})
test('both Markdown surfaces share one editor, fullscreen and protected versioned updates',()=>{
 const editor=read('app/dashboard/teaching-concept/StudentTextNotes.tsx')
 const library=read('app/dashboard/resources/page.tsx')
 assert.match(editor,/materialUrl\?await api.patch<Note>\(materialUrl,q\):await api.post<Note>/)
 assert.match(editor,/if\(!await flushLatest.current\(\)\)return/)
 assert.match(editor,/dialog.showModal\(\)/)
 assert.match(editor,/h-\[100dvh\]/)
 assert.match(editor,/return <StudentTextNotes studentId=""/)
 assert.match(library,/endsWith\('\.md'\)[\s\S]*?<MaterialMarkdownEditor/)
 assert.match(editor,/!materialId&&status==='conflict'/)
 assert.match(editor,/window.confirm\(t\('textNoteReloadConfirm'\)\)/)
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept
  for(const key of ['absenceReviewTitle','absenceReason_other','absenceCreditTaught','textNoteFullscreen','textNoteReloadConfirm'])assert.ok(t[key])
  if(lang==='de')assert.equal(t.current,'Bisherige Unterrichtsinhalte')
 }
})
