import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root),'utf8')
test('dedicated repertoire workspace and bilingual structural presets',()=>{
 const s=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 const main=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 assert.match(main,/view==='repertoire'&&<RepertoireWorkspace/)
 assert.match(main,/includes\(view\)&&view!=='repertoire'/)
 assert.match(s,/<WorkspaceTable/)
 assert.match(s,/<FilterGroup/)
 assert.match(s,/partIds,title:/)
 assert.match(s,/descendants\.has\(x\.part\.id\)/)
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept
  for(const key of ['repPresetIntro','repPresetVerse','repPresetChorus','repPresetMovement','repPlayed','repLastWhole','repAdopt'])assert.ok(t[key])
 }
})

test('repertoire tab always opens list; only explicit piece selection opens detail',()=>{
 const main=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const page=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 assert.match(main,/setPieceFocus\(next==='repertoire'\?pieceId:null\)/)
 assert.match(main,/go\('repertoire',undefined,undefined,piece\.id\)/)
 assert.match(main,/onChange=\{id=>go\(resolveView\(id\)\)\}/)
 assert.doesNotMatch(main,/concept-repertoire-heading/)
 assert.match(page,/data-repertoire-view=\{current\?'detail':'list'\}/)
 assert.match(page,/onBack=\{\(\)=>onSelect\(null\)\}/)
 const detail=page.slice(page.indexOf('function PieceDetail('),page.indexOf('function PartEditor('))
 assert.equal((detail.match(/<WorkspacePanel\b/g)||[]).length,1)
 assert.equal((detail.match(/<\/WorkspacePanel>/g)||[]).length,1)
 assert.match(detail,/<WorkspaceTable/)
 assert.match(page,/t\('repCompleted'\)/)
 assert.match(page,/t\('repLastWhole'\)/)
})

test('real repertoire uses the shared catalogue fields and explicit deletion controls',()=>{
 const s=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 const model=read('app/dashboard/teaching-concept/repertoire.ts')
 const deletion=read('app/dashboard/teaching-concept/deletion.ts')
 assert.match(s,/<RepertoireFields/)
 assert.match(s,/onWorkSelected=/)
 assert.match(s,/workId:data.id/)
 assert.match(model,/workId:b.work_id/)
 assert.match(model,/excludedLegacyIds/)
 assert.doesNotMatch(s,/repLegacyOriginal|dashboard\/goals\?student=/)
 assert.match(s,/removeItem\(s,item.id,item.legacyId\)/)
 assert.match(s,/removePart\(s,item.id,part.id\)/)
 assert.match(s,/removeEvent\(s,e.id\)/)
 assert.match(deletion,/state.events.filter/)
})

test('variant B uses the same group sorting as the repertoire and excludes exercises',()=>{
 const main=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const page=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 const bar=read('app/dashboard/teaching-concept/RepertoireBar.tsx')
 const model=read('app/dashboard/teaching-concept/repertoire.ts')
 assert.match(main,/d==='repertoire'\?<RepertoireBar/)
 assert.match(main,/sort=\{repertoireSort\}/)
 assert.match(page,/sortRepertoire\(items,state,sort,locale\)/)
 assert.match(model,/!p\.isExercise/)
 assert.match(model,/rating===5\?'ready'/)
 assert.match(bar,/const capacity=24/)
 assert.match(bar,/data-repertoire-bar="variant-b"/)
 assert.match(bar,/onClick=\{\(\)=>onOpen\(piece.id\)\}/)
 assert.match(page,/justify-between gap-2 whitespace-nowrap/)
 assert.match(page,/ml-auto shrink-0"><Quality/)
 assert.match(main,/<ResponsiveProfileTabs compactMenu/)
})
test('catalogue suggestions open directly at the name and title inputs',()=>{
 const fields=read('app/dashboard/goals/RepertoireFields.tsx')
 assert.match(fields,/activeField===field/)
 assert.match(fields,/onClick=\{\(\)=>selectCreator\(c\)\}/)
 assert.match(fields,/onClick=\{\(\)=>selectWork\(w\)\}/)
 assert.doesNotMatch(fields,/<select[^>]*>[^\n]*knownCreators/)
})

test('performance readiness is a whole-piece play rating, not a separate checkbox',()=>{
 const page=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 const model=read('app/dashboard/teaching-concept/repertoire.ts')
 const main=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const ratings=read('app/dashboard/teaching-concept/playRatings.ts')
 assert.match(page,/\?\[1,2,3,4,5\]:\[1,2,3,4\]/)
 assert.doesNotMatch(page,/checked=\{Boolean\(draft.performanceReady\)/)
 assert.match(model,/rating===5\?'ready'/)
 assert.doesNotMatch(model,/piece.performanceReady/)
 assert.match(ratings,/rating===5\?'repReady'/)
 assert.match(main,/e.kind==='play'\?playRatingLabel/)
})

test('repertoire uses one ordered color and label scale for sections and playing',()=>{
 const scale=read('app/dashboard/teaching-concept/playRatings.ts')
 const page=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 const bar=read('app/dashboard/teaching-concept/RepertoireBar.tsx')
 assert.match(scale,/partStatusOrder:PartStatus\[\]=\['open','difficulty','assisted','independent','secure'\]/)
 assert.match(page,/partStatusOrder\.map/)
 assert.match(page,/partStatusColor\(part.status\)/)
 assert.match(bar,/playRatingColors\[ratings\[color\]\]/)
 assert.match(bar,/\['difficulty','refresh','safe','secure','ready'/)
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept
  for(const key of ['repRating1','repRating2','repRating3','repRating4','repReady'])assert.ok(t[key])
 }
})

test('repertoire headings outrank table labels and the detail uses the dashboard scroll container',()=>{
 const page=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 const detail=page.slice(page.indexOf('function PieceDetail('),page.indexOf('function PartEditor('))
 assert.match(page,/const header=.*text-lg font-bold text-secondary-foreground/)
 assert.match(page,/const th=.*text-xs font-medium text-muted-foreground/)
 assert.match(detail,/data-repertoire-piece-detail/)
 assert.match(detail,/h-auto max-h-none overflow-visible/)
 assert.match(detail,/<summary className=\{header/)
 assert.doesNotMatch(detail,/max-h-\[22rem\]|max-h-\[20rem\]|max-h-40|overflow-y-auto|scrollIntoView/)
 assert.doesNotMatch(page,/scrollIntoView/)
 assert.match(page,/closest\('\.dashboard-main'\)/)
})

test('main header surfaces are distinct and note/history default disclosure is correct',()=>{
 const main=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const page=read('app/dashboard/teaching-concept/RepertoireWorkspace.tsx')
 assert.match(main,/bg-secondary text-secondary-foreground rounded-t-\[var\(--design-panel-radius\)\]/)
 assert.match(page,/bg-secondary text-secondary-foreground rounded-t-\[var\(--design-panel-radius\)\]/)
 assert.match(page,/const header='bg-muted\/50/)
 assert.match(page,/\[notesOpen,setNotesOpen\]=useState\(true\)/)
 assert.match(page,/<details open=\{notesOpen\}/)
 assert.match(page,/<details className="group border-t border-border"><summary[^>]*><span[^>]*>\{t\('repStatusHistory'\)\}/)
})
