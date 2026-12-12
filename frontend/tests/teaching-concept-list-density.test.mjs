import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const load=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const dir='app/dashboard/teaching-concept/'
const button=load('components/ui/button.tsx')
const topics=load(dir+'TopicPracticeWorkspace.tsx')
const concept=load(dir+'ConceptWorkspace.tsx')
const repertoire=load(dir+'RepertoireWorkspace.tsx')
const notes=load(dir+'StudentTextNotes.tsx')

test('compact list action is separate from regular toolbar buttons',()=>{
 assert.match(button,/icon: "h-10 w-10"/)
 assert.match(button,/"list-icon": "h-6 w-8 shrink-0"/)
})
test('custom topic deletion does not impose a taller row',()=>{
 const row=topics.slice(topics.indexOf('data-topic-row role="listitem"'),topics.indexOf('{open&&<form'))
 assert.match(row,/gap-1 text-sm/)
 assert.match(row,/size="list-icon" className=\{'h-\[1lh\] leading-\[inherit\] text-error/)
 assert.doesNotMatch(row,/size="icon"/)
 assert.match(topics,/flex flex-col gap-0\.5 px-3/)
})
test('shared overview and exercise history use compact row controls',()=>{
 const events=concept.slice(concept.indexOf('function eventList('),concept.indexOf('const startWeek=',concept.indexOf('function eventList(')))
 assert.match(events,/py-1 flex flex-wrap items-center/)
 assert.doesNotMatch(events,/size="icon"|space-y-1|py-2 flex/)
 const rows=topics.slice(topics.indexOf('{rows.map(entry=><tr'))
 assert.doesNotMatch(rows,/size="icon"|py-2/)
 assert.match(rows,/size="list-icon"/)
})
test('repertoire rows and note archive use compact actions without shrinking framed controls',()=>{
 assert.match(repertoire,/size=\{framed\|\|!compact\?'icon':'list-icon'\}/)
 assert.match(repertoire,/const actionsCell='px-3 py-1/)
 const archive=notes.slice(notes.indexOf('{archiveOpen&&'))
 assert.match(archive,/flex min-h-6/)
 assert.match(archive,/size="list-icon"/)
 assert.match(notes,/size="icon" variant="outline" aria-label=\{t\('textNoteFullscreen'\)\}/)
})
