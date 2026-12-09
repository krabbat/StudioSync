import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('the reference circle and label share template colors and hover/focus styling',()=>{
 const source=read('components/ui/back-navigation.tsx')
 assert.match(source,/w-8 h-8 shrink-0 rounded-full bg-card border border-border/)
 assert.match(source,/group-hover:bg-primary group-hover:border-primary/)
 assert.match(source,/group-focus-visible:bg-primary/)
 assert.match(source,/group-hover:text-primary-foreground/)
 assert.match(source,/uppercase tracking-\[0\.2em\]/)
 assert.match(source,/group-hover:text-foreground/)
 assert.match(source,/export function BackButton/)
 assert.match(source,/export function BackLink/)
 assert.match(source,/type="button"/)
 assert.match(source,/aria-label=\{iconOnly/)
 assert.doesNotMatch(source,/bg-foreground text-background/)
})
test('student pages preserve their original return destinations',()=>{
 const edit=read('app/dashboard/students/[id]/edit/page.tsx')
 const detail=read('app/dashboard/students/[id]/page.tsx')
 const create=read('app/dashboard/students/add/page.tsx')
 assert.match(edit,/<BackButton className="mb-4" onClick=\{\(\) => router.back\(\)\}>/)
 assert.match(detail,/<BackButton onClick=\{\(\) => router.push\('\/dashboard\/students'\)\}>/)
 assert.match(create,/<BackButton className="mb-4" onClick=\{\(\) => router.back\(\)\}>/)
})
test('all migrated return controls use the common navigation components',()=>{
 const paths=[
 'app/dashboard/bands/[bandId]/page.tsx','app/dashboard/settings/general/page.tsx','app/dashboard/settings/api-keys/page.tsx',
 'app/dashboard/settings/gig-venues/page.tsx','app/dashboard/settings/alumni-import/page.tsx','app/dashboard/teaching-concept/ConceptWorkspace.tsx',
 'app/dashboard/teaching-concept/RepertoireWorkspace.tsx','app/dashboard/goals/BoardProfile.tsx','components/FamilyManagement.tsx',
 'app/dashboard/resources/MaterialPane.tsx','app/forgot-password/page.tsx','app/payment/cancel/page.tsx','app/payment/success/page.tsx']
 for(const p of paths){
  const source=read(p)
  assert.match(source,/from '@\/components\/ui\/back-navigation'/,p)
  assert.match(source,/<Back(?:Button|Link)\b/,p)
 }
})
test('previous page and period controls are not replaced with page-level back buttons',()=>{
 const concept=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 assert.match(concept,/aria-label=\{t\('previous'\)\}[^\n]*?><ChevronLeft/)
 assert.match(read('app/dashboard/resources/MaterialPdfViewer.tsx'),/aria-label=\{t\('previousPage'\)\}[^\n]*?><ChevronLeft/)
 assert.match(read('app/dashboard/resources/MaterialPane.tsx'),/disabled=\{!pane.history.length\} onClick=\{back\}/)
})
