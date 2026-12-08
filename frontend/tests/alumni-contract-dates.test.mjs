import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('repairing imported pupils does not mutate the review workspace',()=>{
 const page=read('app/dashboard/settings/alumni-import/page.tsx')
 const action=page.slice(page.indexOf('async function repairDates()'),page.indexOf('async function transfer()'))
 assert.match(action,/action:'repair_dates'/)
 assert.doesNotMatch(action,/setRows|setHidden|setScope|setRevision|setVersion|setSort|setSearch|query\(/)
 assert.match(page,/onClick=\{\(\)=>void repairDates\(\)\}/)
})
test('historical dates do not require financial terms',()=>{
 const card=read('components/TeachingContractCard.tsx')
 assert.match(card,/setDatesOnly\(archive\)/)
 assert.match(card,/datesOnly \? await api.patch\(endpoint, dates\)/)
 assert.match(card,/contract_end_date: end \|\| null/)
 assert.match(card,/!datesOnly && !form.lesson_minutes/)
 assert.match(card,/!datesOnly && amount === null/)
 assert.match(card,/value=\{form.contract_end_date\}/)
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json'))
  assert.ok(t.TeachingContract.contractEnd&&t.TeachingContract.saveDates&&t.AlumniImport.repairDates)
 }
})
