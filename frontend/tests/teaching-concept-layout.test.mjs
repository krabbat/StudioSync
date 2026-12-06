import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root),'utf8')
test('concept has all nine domains, independent subpages and admin-only entry',()=>{
 const model=read('app/dashboard/teaching-concept/concept.ts')
 for(const d of ['repertoire','reading','rhythm','harmony','technique','ear','improvisation','composition','projects'])assert.match(model,new RegExp("'"+d+"'"))
 assert.doesNotMatch(read('components/Sidebar.tsx'),/t\('teachingConcept'\)/)
 assert.match(read('components/Sidebar.tsx'),/href === '\/dashboard\/goals' && pathname\?\.startsWith\('\/dashboard\/teaching-concept'\)/)
 assert.match(read('app/dashboard/teaching-concept/layout.tsx'),/currentUser\?\.role!=='admin'/)
 for(const lang of ['de','en']){const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept;for(const d of ['overview','chronology','repertoire','reading','rhythm','harmony','technique','ear','improvisation','composition','projects','planning','blocks'])assert.ok(t[d])}
})
test('pupil persistence is scoped and retains repeated exercise events',()=>{
 const page=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const storage=read('app/dashboard/teaching-concept/useConceptPersistence.ts')
 assert.match(storage,/api\.put<Snapshot>\(endpoint\+studentId/)
 assert.match(storage,/revision:revision\.current/)
 assert.match(storage,/while\(active\.current&&latest\.current!==saved\.current\)/)
 assert.doesNotMatch(page+storage,/localStorage|sessionStorage/)
 assert.match(page,/events:\[entry,\.\.\.s\.events\]/)
 assert.match(page,/key=\{selected\+':'\+retryToken\}/)
})

test('real pupils only and explicit history deletion',()=>{
 const page=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const storage=read('app/dashboard/teaching-concept/useConceptPersistence.ts')
 assert.doesNotMatch(page+storage,/changeDemo|demo_available|demoActive|generation\?/)
 assert.match(storage,/deletedEventIds/)
 assert.match(storage,/clearedNoteIds/)
})

test('administrator board uses the new repertoire and deep-links the selected pupil',()=>{
 const board=read('app/dashboard/goals/TeachingBoardOverview.tsx')
 const route=read('app/dashboard/goals/page.tsx')
 const profile=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const repertoire=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 assert.match(route,/currentUser\?\.role === 'admin' \? <TeachingBoardOverview \/> : <LessonBoard \/>/)
 assert.match(board,/endpoint\+'board-overview\/'/)
 assert.match(board,/profileHref\(selected\)/)
 assert.match(board,/profileHref\(row.student,'repertoire',row.id\)/)
 assert.match(profile,/params.get\('student'\)/)
 assert.match(profile,/new URLSearchParams\(\{student:profile.id\}\)/)
 assert.match(profile,/router.push\('\/dashboard\/goals'\)/)
 assert.match(repertoire,/openNew&&!consumedNew.current/)
})
