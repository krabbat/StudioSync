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
 assert.match(editor,/min-h-36/)
 assert.doesNotMatch(editor,/min-h-20/)
 assert.match(editor,/await flushLatest.current\(\)&&!materialId\)\{adopt\(fresh\(\)\)/)
 assert.match(editor,/if\(recovered\?\.task\)\{/)
 assert.match(editor,/textNoteFinishShort/)
 assert.match(editor,/setNotes\(\[note\]\)/)
 assert.match(main,/key=\{profile.id\+':text-notes:'\+view\}/)
})
test('both Markdown surfaces share one editor, fullscreen and protected versioned updates',()=>{
 const editor=read('app/dashboard/teaching-concept/StudentTextNotes.tsx')
 const library=read('app/dashboard/resources/ResourcesWorkspace.tsx')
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

test('text editor fullscreen uses the existing drawing editor viewport and single-row toolbar',()=>{
 const text=read('app/dashboard/teaching-concept/StudentTextNotes.tsx')
 const drawing=read('app/dashboard/teaching-concept/DrawingPad.tsx')
 const dialogClass=code=>code.match(/<dialog ref=\{fullRoot\}[^>]*?className="([^"]+)"/)?.[1]
 assert.equal(dialogClass(text),dialogClass(drawing))
 const shell=code=>code.match(/<div className="([^"]+)">\{(?:editor|content)\}<\/div><\/dialog>,document.body/)?.[1]
 assert.equal(shell(text),shell(drawing))
 assert.ok(dialogClass(text)&&shell(text))
 assert.match(text,/createPortal\(<dialog/)
 assert.match(text,/\{!expanded&&<div className="flex shrink-0 items-center justify-between gap-2"/)
 assert.match(text,/flex h-11 min-w-0 items-center overflow-x-auto scrollbar-hide gap-3 px-3/)
 assert.match(text,/\{expanded&&exitFullscreen\}\s*\{toolbar\(t\('textHeading'\)/)
 assert.match(text,/expanded\?'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'/)
 assert.match(text,/root.style.overscrollBehavior='none'/)
 assert.match(text,/min-h-36 resize-y/)
})

test('previous text notes are collapsed by default and reuse the six-row measured scroll list',()=>{
 const editor=read('app/dashboard/teaching-concept/StudentTextNotes.tsx')
 const history=read('app/dashboard/teaching-concept/HistoryList.tsx')
 assert.match(editor,/useState\(false\),archiveId=useId\(\)/)
 assert.match(editor,/aria-expanded=\{archiveOpen\} aria-controls=\{archiveId\}/)
 assert.match(editor,/hidden=\{!archiveOpen\}/)
 assert.match(editor,/archiveOpen&&\(notes.length\?<HistoryList count=\{notes.length\} maxVisible=\{6\}/)
 assert.match(editor,/notes.map\(note=><div data-history-row/)
 assert.match(editor,/shrink-0 whitespace-nowrap text-muted-foreground tabular-nums/)
 assert.match(history,/rows\[maxVisible-1\].getBoundingClientRect\(\)/)
 assert.match(history,/maxHeight:height/)
 assert.match(history,/overflow-auto/)
 assert.match(history,/new ResizeObserver\(measure\)/)
 assert.doesNotMatch(editor,/notes.slice\(0,6\)/)
})

test('each text note has its own confirmed delete action separate from opening',()=>{
 const editor=read('app/dashboard/teaching-concept/StudentTextNotes.tsx')
 assert.match(editor,/window.confirm\(t\('deleteNoteConfirm'\)\+'\\n\\n'\+note.title\)/)
 assert.match(editor,/if\(!await flushLatest.current\(\)\)return[\s\S]*?await api.delete\(url\+note.id\+'\/',\{params:\{version:latest.version\}\}\)/)
 assert.match(editor,/<\/button><Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0 text-error"[^>]*?onClick=\{\(\)=>void removeNote\(note\)\}><Trash2/)
 assert.match(editor,/if\(current\?\.id===note.id\)\{\s*drafts.delete\(scope\);adopt\(fresh\(\)\);report\('saved'\)/)
 assert.match(editor,/setNotes\(rows=>rows.filter\(row=>row.id!==note.id\)\)/)
 assert.match(editor,/latest.updated_at!==note.updated_at/)
})


test('group review defaults to all unresolved participants and supports individual decisions',()=>{
 const review=read('app/dashboard/teaching-concept/AbsenceReview.tsx')
 const overview=read('app/dashboard/goals/TeachingBoardOverview.tsx')
 assert.match(review,/useState\(''\)/)
 assert.match(review,/participant_id:participant/)
 assert.match(review,/absenceAllParticipants/)
 assert.match(review,/absenceUncertainHint/)
 assert.match(overview,/<AbsenceReview view="board-overview"/)
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept
  for(const key of ['absenceParticipants','absenceApplyTo','absenceAllParticipants','absenceUncertainHint','absenceAwaitingCredit'])assert.ok(t[key])
 }
})
