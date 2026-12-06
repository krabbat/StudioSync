import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root),'utf8')
test('dedicated repertoire workspace and bilingual structural presets',()=>{
 const s=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 const main=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 assert.match(main,/view==='repertoire'&&<RepertoireWorkspace/)
 assert.match(main,/includes\(view\)&&view!=='repertoire'/)
 assert.match(s,/<WorkspaceTable/)
 assert.match(s,/<FilterGroup/)
 assert.match(s,/partIds,title:/)
 assert.match(s,/descendants\.has\(x\.part\.id\)/)
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept
  for(const key of ['repPresetIntro','repPresetVerse','repPresetChorus','repPresetMovement','repPlayed','repLastWhole','repAdopt'])assert.ok(t[key])
 }
})

test('repertoire tab always opens list; only explicit piece selection opens detail',()=>{
 const main=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const page=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 assert.match(main,/setPieceFocus\(next==='repertoire'\?pieceId:null\)/)
 assert.match(main,/go\('repertoire',undefined,undefined,piece\.id\)/)
 assert.match(main,/onChange=\{id=>go\(resolveView\(id\)\)\}/)
 assert.doesNotMatch(main,/concept-repertoire-heading/)
 assert.match(page,/data-repertoire-view=\{current\?'detail':'list'\}/)
 assert.match(page,/onBack=\{\(\)=>onSelect\(null\)\}/)
 const detail=page.slice(page.indexOf('function PieceDetail('),page.indexOf('function PartEditor('))
 assert.equal((detail.match(/<WorkspacePanel\b/g)||[]).length,1)
 assert.equal((detail.match(/<\/WorkspacePanel>/g)||[]).length,1)
 assert.match(detail,/<WorkspaceTable/)
 assert.match(page,/t\('repCompleted'\)/)
 assert.match(page,/t\('repLastWhole'\)/)
})

test('real repertoire uses the shared catalogue fields and explicit deletion controls',()=>{
 const s=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 const model=read('app/dashboard/teaching-concept/repertoire.ts')
 const deletion=read('app/dashboard/teaching-concept/deletion.ts')
 assert.match(s,/<RepertoireFields/)
 assert.match(s,/onWorkSelected=/)
 assert.match(s,/workId:data.id/)
 assert.match(model,/workId:b.work_id/)
 assert.match(model,/excludedLegacyIds/)
 assert.doesNotMatch(s,/repLegacyOriginal|dashboard\/goals\?student=/)
 assert.match(s,/removeItem\(s,item.id,item.legacyId\)/)
 assert.match(s,/removePart\(s,item.id,part.id\)/)
 assert.match(s,/removeEvent\(s,e.id\)/)
 assert.match(deletion,/state.events.filter/)
})
