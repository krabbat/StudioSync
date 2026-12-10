import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('storage configuration hint is only inside the shared clickable info dialog in the header',()=>{
 const s=read('app/dashboard/resources/LinkLibrary.tsx')
 assert.match(s,/<ResourceSectionHeading active="links">\{!configured&&loaded&&<GestureInfo title=\{t\('storageSettings'\)\}>/)
 assert.match(s,/<GestureInfo[^>]*><p[^>]*>\{t\('configureStorageHint'\)\}.*currentUser\?\.role==='admin'.*href="\/dashboard\/settings\/media-storage\/".*<\/GestureInfo>/)
 assert.equal((s.match(/configureStorageHint/g)||[]).length,1)
 assert.match(s,/disabled=\{!loaded\|\|!configured\}/)
})
test('shared info dialog accepts explanatory content and preserves gesture lists',()=>{
 const s=read('components/ui/gesture-info.tsx')
 assert.match(s,/<Info size=\{18\}/)
 assert.match(s,/const heading=title\?\?t\('title'\)/)
 assert.match(s,/gestures\.length>0&&<dl/)
 assert.match(s,/\{children\}\s*<\/div>\s*<\/dialog>/)
 assert.match(s,/el.showModal\(\)/)
 assert.match(s,/aria-haspopup="dialog"/)
})
