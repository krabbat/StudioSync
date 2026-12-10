import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('video import scans, plays the selected candidate, saves and advances',()=>{
 const s=read('app/dashboard/resources/LinkLibraryDialogs.tsx')
 assert.match(s,/endpoint\+'scan\/'/)
 assert.match(s,/endpoint\+'playback\/',\{token:file.token\}/)
 assert.match(s,/onLoadedMetadata=/)
 assert.match(s,/token:file.token,\.\.\.metadata/)
 assert.match(s,/onSaved\(data\);next\(\)/)
 assert.match(s,/setIndex\(i=>i\+1\)/)
 assert.match(s,/t\('saveNext'\)/)
})
test('storage settings are admin-only and never prefill passwords',()=>{
 const s=read('app/dashboard/settings/media-storage/page.tsx')
 assert.match(s,/const admin=currentUser\?\.role==='admin'/)
 assert.match(s,/\[password,setPassword\]=useState\(''\),\[secret,setSecret\]=useState\(''\)/)
 assert.match(s,/api.put<Config>/)
 assert.match(s,/api.post\(endpoint\+'test\/'/)
 assert.match(read('app/dashboard/settings/page.tsx'),/href: '\/dashboard\/settings\/media-storage\/'/)
 assert.match(s,/quotaHint/)
})
test('new library and storage labels exist in both languages',()=>{
 const de=JSON.parse(read('messages/de.json')),en=JSON.parse(read('messages/en.json'))
 for(const group of ['LinkLibrary','MediaStorage'])assert.deepEqual(Object.keys(de[group]).sort(),Object.keys(en[group]).sort())
 for(const key of ['importVideo','saveNext','previewFailed','duplicate_entry','configureStorageHint'])assert.ok(de.LinkLibrary[key]&&en.LinkLibrary[key])
})
