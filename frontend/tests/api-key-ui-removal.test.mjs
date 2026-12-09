import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root),'utf8')
test('retired API key administration routes are absent',()=>{
 for(const path of ['app/dashboard/settings/api-keys/page.tsx','app/[studio]/settings/api-keys/page.tsx'])assert.equal(existsSync(new URL(path,root)),false)
})
test('settings navigation has no API key links and retains other settings',()=>{
 for(const path of ['app/dashboard/settings/page.tsx','components/Sidebar.tsx','lib/dashboardLocation.ts','components/CommandPalette.tsx'])assert.doesNotMatch(read(path),/sectionApiKeys|\/settings\/api-keys|['"]api-keys['"]/)
 assert.match(read('app/dashboard/settings/page.tsx'),/sectionSecurity/)
 assert.match(read('app/dashboard/settings/page.tsx'),/sectionTechnical/)
})
test('obsolete translations are removed without changing other settings',()=>{
 for(const lang of ['de','en']){
  const m=JSON.parse(read('messages/'+lang+'.json'))
  assert.ok(!m.ApiKeys&&!m.StudioApiKeys&&!m.SettingsHub.sectionApiKeys&&!m.SettingsHub.sectionApiKeysDescription)
  assert.ok(m.SettingsHub.sectionSecurity&&m.SettingsHub.sectionTechnical)
 }
})
