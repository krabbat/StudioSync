import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {categoryContains,filterLinks,safeExternalUrl,sortCategories,reorderCategories} from '../app/dashboard/resources/linkLibraryModel.mjs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const dir='app/dashboard/resources/'
test('materials remain default and deep links still open the material library',()=>{
 const s=read(dir+'ResourcesWorkspace.tsx'),header=read(dir+'ResourceSectionHeading.tsx')
 assert.match(s,/route.get\('view'\)==='links'&&!route.get\('folder'\)&&!route.get\('resource'\)\?<LinkLibrary\/>:<ResourceLibrary family=\{family\}\/>/)
 assert.match(s,/<ResourceSectionHeading active="materials"><GestureInfo/)
 assert.match(header,/section==='links'\?'\/dashboard\/resources\?view=links':'\/dashboard\/resources'/)
 assert.match(header,/item\('materials'\).*item\('links'\)/)
 assert.match(header,/aria-current="page"/)
})
test('link library uses shared template panels and independently scrolling columns',()=>{
 const s=read(dir+'LinkLibrary.tsx')
 assert.match(s,/useState<LibraryLink\[\]>\(\[\]\)/)
 assert.match(s,/grid-cols-\[minmax\(0,1fr\)_minmax\(0,2fr\)\]/)
 assert.equal((s.match(/<WorkspacePanel className="flex min-h-0 min-w-0 flex-col overflow-hidden">/g)||[]).length,2)
 assert.equal((s.match(/overflow-y-auto overscroll-contain/g)||[]).length,2)
 assert.match(s,/teaching-panel-header teaching-panel-header-top/)
 assert.match(s,/catalogTopics.map/)
 assert.match(s,/expanded.includes\(item.id\)/)
 assert.match(s,/disabled=\{!loaded\|\|!configured\}/)
 assert.match(s,/h-14 shrink-0 items-center/)
 assert.equal((s.match(/className=\{header\}/g)||[]).length,2)
 assert.match(s,/api.get<.*>\('\/resources\/link-library\/'/)
 assert.doesNotMatch(s,/divide-y|bg-white|bg-black|text-gray|localStorage|api\.post/)
})
test('category nesting, unsorted, keyword search and sorting work',()=>{
 const categories=[{id:'a'},{id:'b',parentId:'a'},{id:'c',parentId:'b'}]
 const entries=[{id:'1',categoryId:'c',title:'Kadenzen Klavier',url:'https://example.test/1',domain:'example.test',tags:['Harmonie'],createdAt:'2026-12-09'},{id:'2',title:'Bassschlüssel',url:'https://example.test/2',domain:'example.test',tags:['Noten'],createdAt:'2026-12-10'}]
 assert.equal(categoryContains(categories,'a','c'),true)
 assert.equal(categoryContains(categories,'unsorted',undefined),true)
 assert.equal(categoryContains(categories,'unsorted','c'),false)
 assert.equal(categoryContains([{id:'x',parentId:'y'},{id:'y',parentId:'x'}],'z','x'),false)
 assert.deepEqual(filterLinks(entries,categories,'a','klavier harmonie','newest','de').map(e=>e.id),['1'])
 assert.deepEqual(filterLinks(entries,categories,'all','','newest','de').map(e=>e.id),['2','1'])
 assert.deepEqual(filterLinks(entries,categories,'all','','oldest','de').map(e=>e.id),['1','2'])
 assert.deepEqual(filterLinks(entries,categories,'unsorted','','title','de').map(e=>e.id),['2'])
 assert.deepEqual(filterLinks(entries,categories,'all','missing','title','de'),[])
})
test('only safe external URL schemes are clickable',()=>{
 assert.equal(safeExternalUrl('javascript:alert(1)'),undefined)
 assert.equal(safeExternalUrl('file:///etc/passwd'),undefined)
 assert.equal(safeExternalUrl('https://user:pass@example.test'),undefined)
 assert.equal(safeExternalUrl('https://example.test'),'https://example.test/')
})
test('both language dictionaries cover the same UI keys and topic labels',()=>{
 const de=JSON.parse(read('messages/de.json')),en=JSON.parse(read('messages/en.json'))
 assert.deepEqual(Object.keys(de.LinkLibrary).sort(),Object.keys(en.LinkLibrary).sort())
 assert.equal(de.LinkLibrary.materials,'Materialien')
 assert.equal(de.LinkLibrary.links,'Links')
 for(const key of ['importVideo','newLink','newCategory','listView','gridView','selectedCount','empty','emptyHint','search'])assert.ok(de.LinkLibrary[key]&&en.LinkLibrary[key])
 for(const key of Object.keys(de.TeachingConcept.topic))assert.ok(en.TeachingConcept.topic[key])
})

test('alphabetical category order preserves hierarchy and original order when disabled',()=>{
 const categories=[{id:'z',label:'Zither'},{id:'a',label:'Akkordeon'},{id:'c',parentId:'z',label:'Übungen'},{id:'b',parentId:'z',label:'Anfänger'},{id:'x',parentId:'a',label:'Zwei'}]
 assert.deepEqual(sortCategories(categories,false,'de'),categories)
 const ordered=sortCategories(categories,true,'de')
 assert.deepEqual(ordered.filter(c=>!c.parentId).map(c=>c.id),['a','z'])
 assert.deepEqual(ordered.filter(c=>c.parentId==='z').map(c=>c.id),['b','c'])
 assert.deepEqual(ordered.filter(c=>c.parentId==='a').map(c=>c.id),['x'])
 assert.deepEqual(categories.map(c=>c.id),['z','a','c','b','x'])
 const s=read(dir+'LinkLibrary.tsx')
 assert.match(s,/aria-pressed=\{alphabetical\}/)
 assert.match(s,/link_library_categories_alphabetical:!alphabetical/)
 assert.match(s,/orderedCategories.filter\(c=>c.parentId===item.id\)/)
 assert.match(s,/orderedCategories.filter\(c=>!c.parentId\)/)
})

test('manual sibling order survives alphabetical mode and rejects cross-level drops',()=>{
 const categories=[{id:'z',label:'Zither'},{id:'a',label:'Akkordeon'},{id:'c',parentId:'z',label:'Übungen'},{id:'b',parentId:'z',label:'Anfänger'},{id:'x',parentId:'a',label:'Zwei'}]
 const manual=reorderCategories(categories,'b','c',false)
 assert.ok(manual)
 assert.equal(reorderCategories(categories,'b','x'),null)
 assert.equal(reorderCategories(categories,'b','a'),null)
 assert.equal(reorderCategories(categories,'c','b',false),null)
 const restored=sortCategories(categories,false,'de',manual)
 assert.deepEqual(restored.filter(c=>c.parentId==='z').map(c=>c.id),['b','c'])
 const rootOrder=reorderCategories(restored,'a','z',false)
 assert.deepEqual(sortCategories(categories,false,'de',rootOrder).filter(c=>!c.parentId).map(c=>c.id),['a','z'])
 const saved=reorderCategories(restored,'a','z',false)
 const newest=[...categories,{id:'n',parentId:'z',label:'AAA'}]
 assert.deepEqual(sortCategories(newest,true,'de',saved).filter(c=>c.parentId==='z').map(c=>c.id),['n','b','c'])
 assert.deepEqual(sortCategories(newest,false,'de',saved).filter(c=>c.parentId==='z').map(c=>c.id),['b','c','n'])
 assert.deepEqual(categories.map(c=>c.id),['z','a','c','b','x'])
 const s=read(dir+'LinkLibrary.tsx'),hook=read(dir+'useCategoryReorder.tsx')
 assert.match(s,/link_library_categories_manual_order:ids/)
 assert.match(s,/!alphabetical&&<CategoryGrip/)
 assert.match(hook,/setPointerCapture/)
 assert.match(hook,/onPointerCancel/)
 assert.match(hook,/requestAnimationFrame/)
})
