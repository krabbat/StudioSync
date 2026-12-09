import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const dir='app/dashboard/teaching-concept/'
const main=read(dir+'ConceptWorkspace.tsx'),planning=read(dir+'PlanningWorkspace.tsx')
const select=read('components/InstrumentMultiSelect.tsx'),edit=read('app/dashboard/students/[id]/edit/page.tsx')
test('all pupil content feeds the shared plan and notes replace old planning boxes',()=>{
 assert.match(planning,/domains.map\(domain=>/)
 assert.match(planning,/topics.filter\(x=>x.domain===domain&&!isLegacyProjectTopic/)
 assert.match(planning,/repertoireItems\(state,profile.board\)/)
 assert.match(planning,/pieceGroups.filter/)
 assert.match(planning,/expanded.includes\(domain\)/)
 assert.match(planning,/statusClass\[value\]/)
 assert.match(planning,/plannedTopic/)
 assert.match(planning,/plannedPiece/)
 assert.match(main,/view==='planning'&&<><PlanningWorkspace[^>]+/)
 assert.match(main,/onAdd=\{addPlan\}/)
 assert.match(main,/PlanningWorkspace.*\/>\{sharedText\}/)
 assert.doesNotMatch(main,/\(view==='chronology'\|\|view==='planning'\)/)
 assert.doesNotMatch(main,/view==='planning'&&<WorkspacePanel/)
 assert.match(planning,/grid grid-cols-2/)
 assert.match(planning,/overflow-y-auto overscroll-y-contain/)
 assert.match(planning,/aria-label=\{t\('finished'\)/)
})
test('reordering retains ids, completion and linked lessons',()=>{
 const source=planning.slice(planning.indexOf('export function movePlan'),planning.indexOf('export function PlanningWorkspace'))
 const functions=new Function(source.replaceAll('export function','function').replace('plan:PlanItem[],id:string,delta:number):PlanItem[]','plan,id,delta)').replace('pieces:Item[],id?:string','pieces,id')+';return {movePlan,findPlannedPiece}')()
 const a={id:'a',done:false,lessonId:'lesson'},b={id:'b',done:true,pieceId:'legacy:x'},c={id:'c',done:false}
 const original=[a,b,c]
 assert.deepEqual(functions.movePlan(original,'b',-1),[b,a,c])
 assert.deepEqual(original,[a,b,c])
 assert.equal(functions.movePlan(original,'a',-1),original)
 assert.equal(functions.movePlan(original,'c',1),original)
 assert.equal(functions.findPlannedPiece([{id:'new',legacyId:'x'}],'legacy:x').id,'new')
})
test('instrument dropdown loads the actual studio catalog and retains old assignments',()=>{
 assert.match(select,/api.get\('\/core\/studios\/'\+encodeURIComponent\(studioId\)\+'\/'\)/)
 assert.match(select,/data.settings\?\.instruments/)
 assert.match(select,/type="checkbox"/)
 assert.match(select,/checked=\{selected.includes\(instrument\)\}/)
 assert.match(select,/onChange=\{e=>onToggle\(instrument,e.target.checked\)\}/)
 const fn=new Function(select.slice(select.indexOf('export function instrumentOptions'),select.indexOf('export default function')).replace('export function','function').replace('catalog:string[],original:string[],selected:string[]','catalog,original,selected')+';return instrumentOptions')()
 assert.deepEqual(fn(['Klavier','Gitarre'],['Saxophon'],['Klavier']),['Klavier','Gitarre','Saxophon'])
 assert.match(edit,/selected=\{formData.instruments\}/)
 assert.match(edit,/instruments:checked\?\[\.\.\.new Set/)
 assert.match(edit,/instrument: formData.instruments\[0\]/)
 assert.match(edit,/instruments: formData.instruments/)
 assert.doesNotMatch(edit,/te\('pressEnter'\)|name="instrument"/)
})
test('both interfaces are localized',()=>{
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json'))
  for(const key of ['contents','planned','moveUp','moveDown','alreadyPlanned'])assert.ok(t.LessonPlanning[key])
  for(const key of ['choose','loading','loadError','retry','empty','legacy','close'])assert.ok(t.InstrumentSelect[key])
 }
})
