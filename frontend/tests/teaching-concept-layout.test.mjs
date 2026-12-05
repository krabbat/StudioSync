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
test('pupil persistence is scoped and retains repeated exercise events',()=>{
 const page=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const storage=read('app/dashboard/teaching-concept/useConceptPersistence.ts')
 assert.match(storage,/api\.put<Snapshot>\(endpoint\+studentId/)
 assert.match(storage,/revision:revision\.current/)
 assert.match(storage,/while\(active\.current&&latest\.current!==saved\.current\)/)
 assert.doesNotMatch(page+storage,/localStorage|sessionStorage/)
 assert.match(page,/events:\[entry,\.\.\.s\.events\]/)
 assert.match(page,/key=\{selected\+':'\+retryToken\+':'\+mode\}/)
})

test('example mode uses its own endpoint and does not create shared blocks',()=>{
 const page=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const storage=read('app/dashboard/teaching-concept/useConceptPersistence.ts')
 assert.match(storage,/generation\?'\/demo\/'/)
 assert.match(page,/if\(demo\)\{const block=\{\.\.\.payload,id:uid\(\)\};setState/)
 assert.match(page,/api\.delete\(url,\{data:\{generation,revision\}\}\)/)
 assert.match(page,/demo\?'demo:':''/)
 assert.match(page,/view==='repertoire'&&<RepertoireWorkspace/)
})
