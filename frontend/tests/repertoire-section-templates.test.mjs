import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root),'utf8')

test('section templates are automatic and have no manual save or import action',()=>{
 const page=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 const model=read('app/dashboard/teaching-concept/repertoire.ts')
 assert.match(page,/isNew&&!\(draft.parts\?\.length\)&&data.section_template\?\.length/)
 assert.match(page,/instantiateSectionTemplate\(data.section_template,uid\)/)
 assert.match(model,/new Map\(template.map\(p=>\[p.id,uid\(\)\]\)\)/)
 assert.match(model,/templateId:p.id/)
 assert.match(model,/parentId:ids.get\(p.parentId\)/)
 assert.match(model,/status:'open',note:''/)
 assert.doesNotMatch(page,/repTemplateSave|repTemplateUse|section-template\/|templateReady/)
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept
  assert.ok(t.repParts)
  assert.equal(t.repTemplateSave,undefined)
 }
})
