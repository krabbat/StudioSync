import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const card=readFileSync(new URL('../components/TeachingContractCard.tsx',import.meta.url),'utf8')
test('price kind and compact monthly amount share the existing form grid',()=>{
 const grid=card.slice(card.indexOf('<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">'),card.indexOf('</ReferenceFormGroup>'))
 assert.match(grid,/\{t\('priceKind'\)\}[\s\S]*?<\/label>\s*<label[^>]*>\s*\{t\('monthlyAmount'\)\}/)
 assert.match(grid,/\{t\('monthlyAmount'\)\}\s*<div className="relative w-full max-w-\[12rem\]">/)
 assert.match(grid,/value=\{form.monthly_amount\}/)
 assert.match(grid,/pr-14/)
 assert.match(grid,/<\/label>\s*<\/>}\s*<\/div>\s*$/)
})
