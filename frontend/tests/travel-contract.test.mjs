import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {travelPreview,parseTravelNumber} from '../lib/travelContract.mjs'
test('return trip and monthly allowance, using integer cent arithmetic',()=>{
 assert.deepEqual(travelPreview(true,'0,30','6'),{trip:360,annual:15840,monthly:1320})
 assert.deepEqual(travelPreview(false,'0.30','6'),{trip:0,annual:0,monthly:0})
 assert.equal(travelPreview(true,'0.25','0.01').trip,1)
 assert.equal(parseTravelNumber('6,25'),625)
 assert.equal(parseTravelNumber('-1'),null)
 assert.equal(parseTravelNumber('1.234'),null)
})
test('travel form is separate and compact, uses its own endpoint',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
 const card=read('components/TeachingContractCard.tsx')
 const travel=read('components/TravelContractCard.tsx')
 assert.match(card,/<\/section>\s*\{!loading && !error && contract && <TravelContractCard/)
 assert.match(travel,/contract-travel\//)
 assert.match(travel,/max-w-\[10rem\]/)
 assert.match(travel,/<form onSubmit=\{save\}/)
 assert.match(travel,/api.put<Settings>\(url/)
})
