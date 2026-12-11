import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../app/dashboard/resources/',import.meta.url)
const library=readFileSync(new URL('LinkLibrary.tsx',root),'utf8')
const dialog=readFileSync(new URL('YoutubePlaylistDialog.tsx',root),'utf8')
test('import menu remains available independent of local media storage',()=>{
 assert.match(library,/id="link-import-menu".*disabled=\{!loaded\}/)
 assert.match(library,/disabled=\{!configured\}.*setDialog\('import'\)/)
 assert.match(library,/setDialog\('youtube'\)/)
 assert.match(library,/dialog==='youtube'&&<YoutubePlaylistDialog/)
})
test('playlist import uses selection, category, tags and paginated server API',()=>{
 assert.match(dialog,/page<10/)
 assert.match(dialog,/cursor:next/)
 assert.match(dialog,/selectedItems.map\(item=>item.token\)/)
 assert.match(dialog,/categoryId:draft.categoryId,tags/)
 assert.match(dialog,/moveOnly showMoveTags/)
 assert.match(dialog,/item.imported\|\|selected.includes/)
})
test('metadata stays separate from saved library entries',()=>{
 assert.match(library,/youtube\/metadata\//)
 assert.match(library,/entry.title===entry.url\?meta.title:entry.title/)
 assert.match(library,/youtubeThumbnail:meta.thumbnail/)
 assert.match(library,/referrerPolicy="no-referrer"/)
})
