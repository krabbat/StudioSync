import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const dir='app/dashboard/teaching-concept/'
const practice=read(dir+'TopicPracticeWorkspace.tsx'),main=read(dir+'ConceptWorkspace.tsx'),css=read('app/globals.css')
test('overview and subject panels share a template-based header surface',()=>{
 assert.match(css,/\.teaching-panel-header\s*\{\s*background-color: hsl\(var\(--muted\) \/ 0\.5\)/)
 assert.match(main,/overviewGroupHeader=.*teaching-panel-header/)
 assert.match(main,/overviewSectionHeader=.*teaching-panel-header/)
 assert.equal((practice.match(/teaching-panel-header-top -mx-3 -mt-3 px-3 py-2/g)||[]).length,2)
 for(const path of ['ProjectIdeas.tsx','StudentTextNotes.tsx','RepertoireWorkspace.tsx','OverviewPieces.tsx'])assert.match(read(dir+path),/teaching-panel-header/)
})
test('first rating dot aligns with the heading without changing other buttons or the overlay',()=>{
 assert.match(practice,/data-practice-status-choices/)
 assert.match(css,/\[data-practice-rating-panel\] \[data-practice-status-choices\] > button:first-child\s*\{\s*margin-inline-start: calc\(-0\.5rem \* var\(--design-utility-density, 1\) - 1px\)/)
 assert.match(practice,/min-h-9 px-2 py-1/)
 assert.match(practice,/ml-auto shrink-0/)
 assert.match(practice,/ref=\{slot\} className="relative min-h-0 min-w-0 flex-1 mt-1"/)
})
test('planning, blocks and chronology use the same header',()=>{
 assert.match(read(dir+'PlanningWorkspace.tsx'),/headerClass='teaching-panel-header teaching-panel-header-top/)
 for(const title of ['works','existingAppointments'])assert.ok(main.includes("<PanelHeading>{t('"+title+"')}</PanelHeading>"))
 const library=read(dir+'BlockLibrary.tsx')
 assert.match(library,/header='teaching-panel-header teaching-panel-header-top/)
 assert.match(library,/data-block-editor/)
 assert.match(main,/view==='blocks'\?<BlockLibrary/)
 assert.match(main,/view==='chronology'&&<><WorkspacePanel className=\{panel\}><div className="[^"]*teaching-panel-header/)
 assert.match(main,/data-design-grid/)
})
