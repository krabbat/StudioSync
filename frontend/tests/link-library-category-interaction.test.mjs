import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const library=readFileSync(new URL('../app/dashboard/resources/LinkLibrary.tsx',import.meta.url),'utf8')
const dialogs=readFileSync(new URL('../app/dashboard/resources/LinkLibraryDialogs.tsx',import.meta.url),'utf8')
test('category row supports selection, expansion and contextual actions',()=>{
 const row=library.slice(library.indexOf(' function categoryRow('),library.indexOf(' return <div data-link-library'))
 assert.equal((row.match(/<button /g)||[]).length,1)
 assert.match(row,/w-full/)
 assert.match(row,/choose\(item.id\);if\(children.length\)expand\(item.id\)/)
 assert.match(row,/onContextMenu=/)
 assert.match(row,/onPointerCancel=\{clearHold\}/)
 assert.match(library,/Math.hypot/)
 assert.match(library,/setTimeout\(/)
 assert.match(library,/onClick=\{\(\)=>startCategory\(''\)\}/)
 assert.match(library,/startCategory\(categoryMenu.id\)/)
 assert.match(library,/categoryMenu.id.startsWith\('custom:'\)/)
})
test('new category uses fixed parent; both entry dialogs retain draft',()=>{
 assert.equal((library.match(/onCategoryCreated=\{categoryCreated\}/g)||[]).length,2)
 assert.equal((dialogs.match(/setDraft\(old=>\(\{\.\.\.old,categoryId:item.id\}\)\)/g)||[]).length,2)
 assert.match(dialogs,/initialCategory=\{newParent\}/)
 assert.match(dialogs,/setNewParent\(''\)/)
 assert.match(dialogs,/setNewParent\(draft.categoryId\)/)
 assert.match(dialogs,/const parent=initialCategory/)
 assert.match(dialogs,/editing\?<label/)
 assert.match(dialogs,/\},\[file,previewKey\]\)/)
})
