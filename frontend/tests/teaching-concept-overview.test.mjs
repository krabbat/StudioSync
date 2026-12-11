import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root),'utf8')
test('overview topic aliases cover both catalog translations without changing full labels',()=>{
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept
  assert.deepEqual(Object.keys(t.overviewAlias).sort(),Object.keys(t.topic).sort())
  for(const name of Object.values(t.overviewAlias))assert.ok(name.length&& !name.includes('\n'))
 }
})
test('overview contains bounded lists and single-line topic controls',()=>{
 const s=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 assert.match(s,/h-\[8\.5rem\] min-h-0 shrink-0 overflow-y-auto/)
 assert.match(s,/flex flex-nowrap gap-1/)
 assert.match(s,/whitespace-nowrap">\{overviewAlias\(x\)\}/)
 assert.match(s,/overviewAlias\.'\+topic\.labelKey/)
})
test('current pieces use recorded start or actual play, never board creation dates',()=>{
 const s=read('app/dashboard/teaching-concept/OverviewPieces.tsx')
 const model=read('app/dashboard/teaching-concept/repertoire.ts')
 assert.match(s,/pieceDates\(i,pieceHistory\(state,i.id\)\)/)
 assert.match(model,/item\.startDate\|\|/)
 assert.doesNotMatch(s+model,/b\.created|b\.updated/)
})

test('overview uses the lesson planning group styles and matching scroll heights',()=>{
 const s=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const p=read('app/dashboard/teaching-concept/OverviewPieces.tsx')
 assert.match(s,/bg-foreground text-background/)
 assert.match(s,/overviewFixedList='h-\[8\.5rem\] min-h-0 shrink-0 overflow-y-auto/)
 assert.equal((s.match(/className=\{overviewFixedList\}/g)||[]).length,2)
 const a=s.indexOf("{view==='overview'&&<>")
 const b=s.indexOf('<OverviewPieces',a)
 const group=s.slice(a,b)
 assert.ok(group.indexOf("aria-label={t('current')}")<group.indexOf("aria-label={t('problems')}"))
 assert.match(group,/<h3 className="text-secondary-foreground[^"]*">\{t\(d\)\}:<\/h3>/)
 assert.doesNotMatch(group,/<h3 className="[^"]*bg-muted/)
 assert.match(p,/<FilterGroup className="shrink-0" role="group"/)
 assert.match(p,/workspace-filter px-2 text-design-10 font-black uppercase tracking-wide/)
})

test('today appointment and time-bearing events use the shared history functions',()=>{
 const s=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 assert.match(s,/useState\(\(\)=>todayAppointment\(profile.lessons\)\?\.id/)
 assert.match(s,/recordedAt:new Date\(\).toISOString\(\)/)
 assert.match(s,/historyDateLabel\(e,locale\)/)
 assert.match(s,/sort\(compareHistory\)/)
 assert.doesNotMatch(s,/divide-y divide-border/)
})
