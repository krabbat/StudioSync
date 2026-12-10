import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const library=readFileSync(new URL('../app/dashboard/resources/LinkLibrary.tsx',import.meta.url),'utf8')
const dialogs=readFileSync(new URL('../app/dashboard/resources/LinkLibraryDialogs.tsx',import.meta.url),'utf8')
test('one full width category button chooses and expands; chevrons are decorative',()=>{
 const row=library.slice(library.indexOf(' function categoryRow('),library.indexOf(' return <div data-link-library'))
 assert.equal((row.match(/<button /g)||[]).length,1)
 assert.match(row,/w-full/)
 assert.match(row,/choose\(item.id\);if\(children.length\)expand\(item.id\)/)
 assert.match(row,/aria-expanded=/)
 assert.equal((row.match(/<Chevron(?:Down|Right)[^>]*aria-hidden="true"/g)||[]).length,2)
})
test('new category updates library, selection and expanded ancestors in both entry dialogs',()=>{
 assert.equal((library.match(/onCategoryCreated=\{categoryCreated\}/g)||[]).length,2)
 assert.match(library,/setCustomCategories\(old=>\[\.\.\.old.filter/)
 assert.match(library,/\.\.\.ancestors/)
 assert.equal((dialogs.match(/setDraft\(old=>\(\{\.\.\.old,categoryId:item.id\}\)\)/g)||[]).length,2)
 assert.match(dialogs,/InlineCategoryEditor categories=\{categories\} initialCategory=\{draft.categoryId\}/)
 assert.match(dialogs,/endpoint\+'categories\/',\{label,parentId:parent\}/)
 assert.match(dialogs,/value="">\{t\('rootCategory'\)\}/)
})
test('entry dialog navigation is guarded while adding a category and video loading remains file dependent',()=>{
 assert.equal((dialogs.match(/closeOnEsc=\{!busy&&!creatingCategory\}/g)||[]).length,2)
 assert.equal((dialogs.match(/disabled=\{busy\|\|creatingCategory\|\|!draft.title.trim\(\)/g)||[]).length,2)
 assert.match(dialogs,/disabled=\{busy\|\|creatingCategory\} onClick=\{\(\)=>\{setError\(''\);next\(\)\}\}/)
 assert.match(dialogs,/\},\[file,previewKey\]\)/)
})
