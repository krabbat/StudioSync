import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
test('clearable searches have an explicit accessible reset and space for the icon',()=>{
 const s=read('components/ui/search-input.tsx')
 assert.match(s,/!!value&&<ClearSearchButton/)
 assert.match(s,/aria-label=\{t\('clear'\)\}/)
 assert.match(s,/paddingInlineEnd:'2.75rem'/)
 assert.match(s,/onClear\(\);input.current\?\.focus/)
 assert.match(read('app/dashboard/lessons/page.tsx'),/onClear=\{\(\)=>\{setSearchQuery\(''\);setCurrentPage\(1\)\}\}/)
 assert.match(read('app/dashboard/resources/ResourcesWorkspace.tsx'),/onClear=\{\(\)=>\{setSearchQuery\(''\);setPage\(0\)\}\}/)
})
test('file manager shows selection controls only in selection mode and preserves drag',()=>{
 const s=read('app/dashboard/resources/MaterialPane.tsx')
 assert.match(s,/selecting: false/)
 assert.match(s,/\{pane.selecting && <label/)
 assert.match(s,/appearance-none rounded-full/)
 assert.match(s,/pane.selecting \? toggleRow\(key\) : row.kind === 'folder'/)
 assert.match(s,/selecting: !pane.selecting, selected: pane.selecting \? \[\] : pane.selected/)
 assert.match(s,/drag.begin\(event, checked \? selected.filter\(isMovable\) : \[row\]\)/)
 assert.match(s,/\{pane.selecting && <Button/)
})
test('video close control is on the left and title is right aligned',()=>{
 const s=read('app/dashboard/resources/LinkVideoPlayer.tsx')
 assert.match(s,/\{close&&<Control[^\n]*<X size=\{21\}\/><\/Control>\}\s*<span className="ml-auto[^"]*text-right/)
})
test('placeholder addresses are hidden only in directory display',()=>{
 const s=read('app/dashboard/users/page.tsx')
 assert.ok(s.includes('!/^student-[a-f0-9]+@example\\.invalid$/i.test(user.email)'))
 assert.match(s,/email: user.email,/)
})
test('new selection and search labels are localized',()=>{
 for(const lang of ['de','en']){
  const j=JSON.parse(read('messages/'+lang+'.json'))
  assert.ok(j.SearchControls.clear)
  for(const key of ['selectionStart','selectionDone','selectionClear'])assert.ok(j.Resources[key])
 }
})
