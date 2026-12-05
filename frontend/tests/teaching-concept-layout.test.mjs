import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root),'utf8')
test('concept has all nine domains, independent subpages and admin-only entry',()=>{
 const model=read('app/dashboard/teaching-concept/concept.ts')
 for(const d of ['repertoire','reading','rhythm','harmony','technique','ear','improvisation','composition','projects'])assert.match(model,new RegExp("'"+d+"'"))
 assert.match(read('components/Sidebar.tsx'),/teachingConcept[^\n]+roles: \['admin'\]/)
 assert.match(read('app/dashboard/teaching-concept/layout.tsx'),/currentUser\?\.role!=='admin'/)
 for(const lang of ['de','en']){const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept;for(const d of ['overview','chronology','repertoire','reading','rhythm','harmony','technique','ear','improvisation','composition','projects','planning','blocks'])assert.ok(t[d])}
})
test('stage one writes no production data',()=>{
 const page=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 assert.doesNotMatch(page,/api\.(post|put|patch|delete)\(/)
 assert.doesNotMatch(page,/localStorage|sessionStorage/)
 assert.match(page,/events:\[entry,\.\.\.s\.events\]/)
})
