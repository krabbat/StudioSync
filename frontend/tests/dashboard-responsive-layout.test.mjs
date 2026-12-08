import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const page=readFileSync(new URL('../app/dashboard/overview/page.tsx',import.meta.url),'utf8')
const extract=(name)=>page.match(new RegExp('function '+name+'\\([^\\n]*\\)[^\\n]*\\{([\\s\\S]*?)\\n\\}'))[1]
const columns=new Function('width',extract('getDashboardColumns'))
const key=new Function('columns',extract('dashboardLayoutKey'))
const resolve=new Function('defaults','saved',extract('resolveWidgetLayout').replace('(item): item is WidgetConfig =>','(item) =>'))
test('screen width groups have independent layout keys',()=>{
 assert.deepEqual([639,640,1194,1279,1280,1920].map(columns),[1,2,2,2,3,3])
 assert.equal(key(columns(1194)),'dashboard_layout_2')
 assert.equal(key(columns(1920)),'dashboard_layout_3')
 assert.notEqual(key(2),key(3))
 assert.match(page,/prefs\?\.\[dashboardLayoutKey\(activeColumns\)\] \?\? prefs\?\.dashboard_layout/)
 assert.match(page,/\[dashboardLayoutKey\(activeColumns\)\]: widgets/)
})
test('saved visibility and order stay independent; legacy fallback adds new widgets',()=>{
 const defaults=[{id:'a',visible:true},{id:'b',visible:true},{id:'c',visible:true}]
 const tablet=resolve(defaults,[{id:'b',visible:false},{id:'a',visible:true}])
 const pc=resolve(defaults,[{id:'a',visible:false},{id:'b',visible:true}])
 assert.deepEqual(tablet,[{id:'b',visible:false},{id:'a',visible:true},{id:'c',visible:true}])
 assert.deepEqual(pc,[{id:'a',visible:false},{id:'b',visible:true},{id:'c',visible:true}])
 assert.deepEqual(resolve(defaults,undefined),defaults)
})
