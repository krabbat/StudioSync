import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root),'utf8')

test('work section templates are copied only for new repertoire items and preserve independent sections',()=>{
 const page=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 const model=read('app/dashboard/teaching-concept/repertoire.ts')
 assert.match(page,/isNew&&!\(draft.parts\?\.length\)&&data.section_template\?\.length/)
 assert.match(page,/instantiateSectionTemplate\(data.section_template,uid\)/)
 assert.match(page,/p.workId===item.workId&&!p.parts\?\.length/)
 assert.match(model,/new Map\(template.map\(p=>\[p.id,uid\(\)\]\)\)/)
 assert.match(model,/parentId:ids.get\(p.parentId\)/)
 assert.match(model,/status:'open',note:''/)
 assert.match(page,/section-template\/',\{itemId:item.id\}/)
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept
  for(const key of ['repTemplateSave','repTemplateUse','repTemplateMissing','repTemplateConfirm','repTemplateSaved','repTemplateFailed'])assert.ok(t[key])
 }
})
