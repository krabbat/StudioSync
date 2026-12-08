import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolutionProfile,resolveProfileLayout,withProfileLayout} from '../lib/resolutionProfile.mjs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('physical display resolution distinguishes iPadOS desktop Safari and a PC at the same width',()=>{
 const ipad=resolutionProfile({width:1194,height:834,platform:'MacIntel',maxTouchPoints:5})
 const pc=resolutionProfile({width:1194,height:834,platform:'Win32',maxTouchPoints:0})
 assert.equal(ipad,'ipad-1194x834')
 assert.equal(pc,'desktop-1194x834')
 assert.notEqual(ipad,pc)
 assert.equal(resolutionProfile({width:834,height:1194,userAgent:'iPad'}),ipad)
 assert.equal(resolutionProfile({width:1920,height:1080,platform:'Win32'}),'desktop-1920x1080')
 assert.equal(resolutionProfile({width:0,height:0}),null)
 const hook=read('hooks/useResolutionProfile.ts')
 assert.match(hook,/window.screen.width,height:window.screen.height/)
 assert.doesNotMatch(hook,/innerWidth|innerHeight/)
})
test('saving either profile preserves the other, template fallback and standard modes',()=>{
 const initial={fontSize:'medium',spacing:'normal',radius:'medium',shadow:'normal'}
 const ipad={...initial,fontSize:'small',spacing:'compact'}
 const pc={...initial,fontSize:'large',spacing:'spacious'}
 const first=withProfileLayout({},'template','ipad-1194x834',ipad)
 const both=withProfileLayout(first,'template','desktop-1920x1080',pc)
 assert.deepEqual(resolveProfileLayout(both,'template','ipad-1194x834',initial),ipad)
 assert.deepEqual(resolveProfileLayout(both,'template','desktop-1920x1080',initial),pc)
 assert.deepEqual(resolveProfileLayout(both,'template','desktop-2560x1440',initial),initial)
 assert.deepEqual(resolveProfileLayout(both,'other','desktop-1920x1080',initial),initial)
 assert.deepEqual(resolveProfileLayout(both,'template',null,initial),initial)
 const standard=withProfileLayout(both,'standard-dark','desktop-1920x1080',pc)
 assert.deepEqual(resolveProfileLayout(standard,'standard-light','desktop-1920x1080',initial),initial)
 assert.equal(Object.keys(first).length,1)
 const editor=read('components/design/DesignEditor.tsx')
 assert.match(editor,/layout:existing\?\.layout\?\?draftTarget.fallback/)
 assert.match(editor,/draftTarget.revision!==preferences.revision/)
 assert.match(editor,/withProfileLayout\(inherited,draft.id,draftTarget.profile,draft.layout\)/)
 assert.match(editor,/inherited\[draft.id\+key.slice\(draftTarget.copyFrom.length\)\]=\{\.\.\.layout\}/)
 assert.match(read('contexts/AppearanceContext.tsx'),/resolveProfileLayout\(designs.layout_profiles/)
})
test('active filter is an account preference and never a student mutation',()=>{
 const page=read('app/dashboard/students/page.tsx')
 assert.match(page,/currentUser\?\.preferences\?\.students_active_only!==false/)
 assert.match(page,/api.patch\('\/core\/users\/me\/',\{preferences:\{students_active_only:value\}\}\)/)
 assert.match(page,/include_inactive: !activeOnly/)
})
test('new admin widgets are optional and existing saved order is not rewritten',()=>{
 const page=read('app/dashboard/overview/page.tsx')
 assert.match(page,/\{ id: "lifetime_students", visible: false \}/)
 assert.match(page,/\{ id: "lifetime_lessons", visible: false \}/)
 assert.match(page,/value=\{overview.lifetime_students\?\.value \?\? "–"\}/)
 assert.match(page,/value=\{overview.lifetime_lessons\?\.value \?\? "–"\}/)
 assert.match(page,/prefs\?\.\[dashboardLayoutKey\(activeColumns\)\] \?\? prefs\?\.dashboard_layout/)
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json'))
  assert.ok(t.DesignEditor.profileHint&&t.Dashboard.lifetimeStudents&&t.Dashboard.lifetimeLessons&&t.Students.activeFilterSaveFailed)
 }
})
