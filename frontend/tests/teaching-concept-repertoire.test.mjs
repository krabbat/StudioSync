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
