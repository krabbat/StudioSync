import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root),'utf8')
test('shared block library is mounted instead of the previous form and uses theme tokens',()=>{
 const page=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const library=read('app/dashboard/teaching-concept/BlockLibrary.tsx')
 assert.match(page,/view==='blocks'&&<BlockLibrary/)
 assert.match(page,/blocks=\{studioBlocks\}/)
 assert.doesNotMatch(page,/newBlockTitle|blockCard\(/)
 assert.match(library,/data-block-editor/)
 assert.match(library,/bg-accent text-accent-foreground/)
 assert.match(library,/api\.patch<Block>/)
 assert.match(library,/onPlan\(selected\.title/)
 assert.match(library,/scope\.length/)
})
test('new library translations have matching key trees',()=>{
 const de=JSON.parse(read('messages/de.json')).BlockLibrary
 const en=JSON.parse(read('messages/en.json')).BlockLibrary
 assert.deepEqual(Object.keys(de),Object.keys(en))
 assert.deepEqual(Object.keys(de.instruments),Object.keys(en.instruments))
 for(const k of Object.keys(de))assert.ok(de[k]&&en[k])
})
