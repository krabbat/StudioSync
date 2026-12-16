import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const source=readFileSync(new URL('../app/dashboard/resources/ResourcesWorkspace.tsx',import.meta.url),'utf8')
const tile=source.slice(source.indexOf('{pageResources.map(resource =>'),source.indexOf(') : <p className="py-8 text-center'))
test('material card preview and menu have separate, local stacking layers',()=>{
 assert.match(tile,/relative isolate flex min-w-0 flex-col/)
 assert.match(tile,/relative z-0 flex w-full shrink-0/)
 assert.match(tile,/view.list \? 'relative' : 'absolute right-0 top-0 z-10'/)
})
test('tile menu surface is opaque across preview and card backgrounds',()=>{
 assert.match(tile,/view.list \? undefined : 'm-1 border border-border bg-secondary text-secondary-foreground shadow-design hover:bg-accent'/)
 assert.doesNotMatch(tile,/bg-card\/90/)
})
test('list controls and menu actions retain their original behavior',()=>{
 assert.match(tile,/variant="ghost" size="icon"/)
 assert.match(tile,/onClick=\{toggleMenu\}/)
 assert.match(tile,/context=\{\(\) => setOpenMenuId\(resource.id\)\}/)
 assert.match(tile,/<MaterialPopup anchorId=/)
})
