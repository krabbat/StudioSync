import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('family uses the existing material and mail workspaces',()=>{
 const route=read('app/dashboard/family/[section]/page.tsx')
 const library=read('app/dashboard/resources/ResourcesWorkspace.tsx')
 const mail=read('components/mail/StudentMailWorkspace.tsx')
 assert.match(route,/<ResourcesWorkspace family\/>/)
 assert.match(route,/<StudentMailWorkspace key=\{currentUser.id\} family\/>/)
 assert.match(library,/family\?\{\.\.\.LIBRARY_QUERY,family:'1'\}/)
 assert.match(library,/!family&&resource.can_edit/)
 assert.match(library,/!family&&resource.can_delete/)
 assert.match(mail,/endpoint='\/core\/portal-mail\/'/)
 for(const locale of ['de','en']){
  const t=JSON.parse(read('messages/'+locale+'.json')).StudentMail
  for(const key of ['familyTitle','familyNotGranted','familyReadonly'])assert.ok(t[key])
 }
})
