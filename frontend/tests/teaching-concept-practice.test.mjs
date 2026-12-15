import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root),'utf8')
const main=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
const practice=read('app/dashboard/teaching-concept/TopicPracticeWorkspace.tsx')
const css=read('app/globals.css')
test('all eight practice pages use the approved reading layout, not a duplicate workspace',()=>{
 assert.match(main,/domain&&chosen&&<TopicPracticeWorkspace/)
 assert.match(main,/const domain=\(domains as readonly string\[\]\).includes\(view\)&&view!=='repertoire'\?view as Domain:null/)
 assert.match(read('app/dashboard/teaching-concept/concept.ts'),/\['repertoire','reading','rhythm','harmony','technique','ear','improvisation','composition','projects'\]/)
 assert.equal((main.match(/<TopicPracticeWorkspace /g)||[]).length,1)
 assert.doesNotMatch(main,/domain==='technique'&&<div/)
 assert.match(main,/const domainTopics=domain\?topics.filter\(x=>\(!isLegacyProjectTopic\(x\)\|\|x.id===selectedTopic\)&&x.domain===domain\):\[\]/)
 assert.match(main,/view==='planning'&&<><PlanningWorkspace/)
 assert.doesNotMatch(main,/view==='planning'&&<WorkspacePanel className=\{panel\}><PanelHeading>\{t\('materials'\)\}/)
 assert.doesNotMatch(main,/domain&&view!=='reading'&&<>/)
 assert.match(practice,/items-stretch/)
 assert.match(practice,/absolute top-0 flex min-w-0 flex-col border-0 overflow-hidden/)
 assert.match(practice,/absolute inset-0 flex min-w-0 min-h-0 flex-col overflow-visible/)
 assert.match(practice,/<form className="flex shrink-0/)
 assert.match(practice,/data-practice-drawing>\{children\}/)
 assert.doesNotMatch(practice,/t\('handwriting'\)|t\('materials'\)|t\('blocks'\)/)
})
test('repeat ratings append an actual history event and plans use persistent state',()=>{
 assert.match(main,/onRate=\{value=>status\(chosen.id,value,true\)\}/)
 assert.match(main,/!recordRepeat&&stage\(id\)===value/)
 assert.match(main,/onPlan=\{\(\)=>addPlan\(topicLabel\(t,chosen\),\[chosen.id\]\)\}/)
 assert.match(main,/plan:\[\.\.\.s.plan,\{id,title,topics:ids/)
 assert.match(practice,/action&&saveStatus==='saved'/)
 assert.match(practice,/planIds.includes\(action.id\)/)
 assert.match(practice,/history.some\(entry=>entry.id===action.id&&entry.kind==='status'\)/)
 assert.match(practice,/HistoryList count=\{rows.length\}/)
 assert.match(practice,/sort\(compareHistory\)/)
 assert.match(practice,/recordedTime\(entry\)/)
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept
  for(const key of ['practiceTime','practicePlan','practicePlanAdded','practiceHint'])assert.ok(t[key])
 }
})
test('navigation measures the actual single row and calendar grid is not a list',()=>{
 const tabs=read('components/ResponsiveProfileTabs.tsx')
 const schedule=read('app/dashboard/schedule/page.tsx')
 assert.match(tabs,/getBoundingClientRect\(\).width\) > container.current.clientWidth/)
 assert.match(tabs,/flex w-max max-w-none flex-nowrap/)
 assert.match(tabs,/\{overflow && !separateCompact && dropdown\}/)
 assert.match(tabs,/overflow && separateCompact && compactTarget && createPortal\(dropdown, compactTarget\)/)
 assert.match(tabs,/separateCompact&&overflow\?"absolute inset-x-0 top-0 h-0 invisible pointer-events-none "/)
 assert.match(tabs,/textAlign:compactMenuAlign,textAlignLast:compactMenuAlign/)
 assert.match(tabs,/compactMenuAlign===\'left\'\?"text-left pl-3":"text-center pl-9"/)
 assert.match(tabs,/compactMenuAlign===\'left\'\?\{textAlign:\'left\'\}/)
 assert.match(schedule,/<table data-design-grid/)
 assert.match(schedule,/weekDays.map\(\(day,idx\)=>\s*<td/)
 assert.match(css,/table:not\(\[data-design-grid\]\) tbody/)
 assert.match(css,/table:not\(\[data-design-grid\]\) thead th/)
 assert.match(main,/view==='chronology'&&<WorkspacePanel className=\{panel\}><PanelHeading>\{t\('existingAppointments'\)\}/)
})

test('shared student details and matching topic headings',()=>{
 const navigation=main.slice(main.indexOf('data-student-board-navigation'),main.indexOf('data-concept-view'))
 assert.equal((main.match(/<ResponsiveProfileTabs\b/g)||[]).length,1)
 assert.match(navigation,/<ResponsiveProfileTabs compactMenu compactMenuAlign="left"/)
 assert.match(navigation,/aria-expanded=\{studentLinksOpen\} aria-controls="student-board-links"/)
 assert.ok(navigation.indexOf("</WorkspacePanel>")<navigation.indexOf("<ResponsiveProfileTabs"))
 assert.match(navigation,/ref=\{setCompactNavigationTarget\} className=\{compactNavigation\?"min-w-0 flex-1":"hidden"\}/)
 assert.match(navigation,/compactTarget=\{compactNavigationTarget\} onOverflowChange=\{setCompactNavigation\}/)
 assert.match(navigation,/compactNavigation\?"ml-auto ":""/)
 assert.equal(JSON.parse(read("messages/de.json")).TeachingConcept.overviewLinks,"Weitere Schülerdaten")
 assert.equal(JSON.parse(read("messages/en.json")).TeachingConcept.overviewLinks,"More student data")
 assert.match(navigation,/id="student-board-links" hidden=\{!studentLinksOpen\}/)
 assert.match(navigation,/t\('studentProfile'\)/)
 assert.match(navigation,/t\('resourceLibrary'\)/)
 assert.match(navigation,/t\('lessonContext'\)/)
 assert.match(navigation,/<\/WorkspacePanel>/)
 assert.match(main,/useEffect\(\(\)=>setStudentLinksOpen\(false\),\[view\]\)/)
 assert.match(practice,/<h2 className="text-base font-bold break-words shrink-0 flex items-center teaching-panel-header[^"]*"><button/)
 assert.match(practice,/<h2 className="text-base font-bold break-words">\{labelFor\(chosen\)\}/)
 assert.doesNotMatch(practice,/topics\.slice/)
 assert.match(practice,/topics.map\(\(topic,index\)=>/)
 assert.match(practice,/const end=row.getBoundingClientRect\(\).bottom-start/)
 assert.match(practice,/ResizeObserver/)
 const de=JSON.parse(read('messages/de.json')).TeachingConcept
 const en=JSON.parse(read('messages/en.json')).TeachingConcept
 assert.equal(de.practiceHint,'Thema auswählen, Lernstand erfassen oder für den Unterricht planen.')
 assert.match(en.practiceHint,/plan it for the lesson/)
})

test('reading ratings are momentary actions with server-confirmed feedback',()=>{
 assert.doesNotMatch(practice,/aria-pressed=\{stage\(chosen.id\)===value\}/)
 assert.match(practice,/onClick=\{\(\)=>perform\('rating',value\)\}/)
 assert.match(practice,/actionLock.current\|\|actionDisabled/)
 assert.match(practice,/setTimeout\(\(\)=>setAction\(null\),3500\)/)
 assert.match(practice,/maxVisible=\{6\}/)
 assert.match(main,/function status\(id:string,value:Status,recordRepeat=false\).*return entry.id/)
 assert.match(main,/<DrawingPad requireActivation key=/)
 assert.equal((main.match(/<DrawingPad requireActivation/g)||[]).length,1)
 for(const lang of ['de','en']){const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept;for(const k of ['practiceRatingSaved','practiceWritingActivate','practiceWritingActive'])assert.ok(t[k])}
})

test('right panel alone sets natural row height; left list fills its clipping viewport',()=>{
 const left=practice.slice(practice.indexOf('<div ref={topicBox}'),practice.indexOf('data-practice-rating-panel'))
 const right=practice.slice(practice.indexOf('data-practice-rating-panel'),practice.indexOf('data-practice-drawing'))
 assert.match(left,/<WorkspacePanel className="absolute inset-0 flex min-w-0 min-h-0 flex-col overflow-visible p-3"/)
 assert.match(left,/ref=\{slot\} className="relative min-h-0 min-w-0 flex-1 mt-1"/)
 assert.match(left,/'flex-1 overflow-hidden'/)
 assert.doesNotMatch(left,/(?:sm|md|lg|xl|2xl):(?:min-h|mt|bottom|top|gap|p)-/)
 assert.equal((left.match(/topics.map\(/g)||[]).length,1)
 assert.match(practice,/const viewport=items.getBoundingClientRect\(\)/)
 assert.match(practice,/if\(end>viewport.height\+\.1\)break/)
 assert.match(practice,/setVisibleCount\(count\)/)
 assert.doesNotMatch(right,/min-h-10|justify-between flex-col|flex-1|grow|h-full/)
 assert.match(right,/role="status" aria-live="polite" className=\{'flex items-center gap-1.5 text-xs /)
})

test('topic rows use their natural line height and rating sections use normal spacing',()=>{
 const left=practice.slice(practice.indexOf('<div ref={topicBox}'),practice.indexOf('data-practice-rating-panel'))
 const topicButton=left.slice(left.indexOf('aria-pressed={topic.id'),left.indexOf('<ChevronRight size={14}'))
 assert.doesNotMatch(topicButton,/min-h-|(?:^|\s)h-\d/)
 assert.match(left,/flex flex-col gap-0\.5 px-3/)
 assert.match(left,/flex shrink-0 items-center gap-1/)
 assert.match(left,/border-0 overflow-hidden/)
 assert.match(practice,/className="min-w-0 p-3 flex flex-col gap-3" data-practice-rating-panel/)
})

test('unused preview space is placed above the list without sacrificing a fitting row',()=>{
 const measure=practice.slice(practice.indexOf('const start=rows[0]'),practice.indexOf('\n  }\n  measure()'))
 const calculate=new Function('rows','viewport','setVisibleCount','setListOffset',measure)
 function simulate(heights,available,previousOffset=0){
  let y=100+previousOffset,count=-1,offset=-1
  const rows=heights.map(height=>{
   const top=y,bottom=y+height
   y=bottom+2
   return {getBoundingClientRect:()=>({top,bottom})}
  })
  calculate(rows,{top:100,height:available},v=>count=v,v=>offset=v)
  return [count,offset]
 }
 assert.deepEqual(simulate([20,20,20,20,20],78),[3,14])
 assert.deepEqual(simulate([20,20,20,20,20],78,14),[3,14])
 assert.deepEqual(simulate([20,20,20,20,20],86),[4,0])
 assert.deepEqual(simulate([20,20,20,20,20],99),[4,13])
 assert.deepEqual(simulate([20,20,20],99),[3,0])
 assert.deepEqual(simulate([20,25,30,20],89),[3,10])
 assert.match(practice,/ref=\{list\} style=\{\{paddingTop:listOffset\}\}/)
})

test('board dropdown releases touch and mouse focus after selecting a page without removing keyboard focus',()=>{
 const tabs=read('components/ResponsiveProfileTabs.tsx')
 assert.match(tabs,/onPointerDown=\{separateCompact\?\(\)=>\{pointerSelection.current=true\}/)
 assert.match(tabs,/onKeyDown=\{separateCompact\?\(\)=>\{pointerSelection.current=false\}/)
 assert.match(tabs,/if\(separateCompact&&pointerSelection.current\)select.blur\(\)/)
 assert.match(tabs,/separateCompact\?" focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring/)
})
