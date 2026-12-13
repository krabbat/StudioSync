import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const read=p=>readFileSync(new URL(p,root),'utf8')
test('shared block library is mounted instead of the previous form and uses theme tokens',()=>{
 const page=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const library=read('app/dashboard/teaching-concept/BlockLibrary.tsx')
 assert.match(page,/view==='blocks'\?<BlockLibrary/)
 assert.match(page,/blocks=\{studioBlocks\}/)
 assert.doesNotMatch(page,/newBlockTitle|blockCard\(/)
 assert.match(library,/data-block-editor/)
 assert.match(library,/bg-accent text-accent-foreground/)
 assert.match(library,/api\.patch<Block>/)
 assert.match(library,/onPlan\(selected\.title/)
 assert.match(library,/scope\.length/)
})
test('new library translations have matching key trees',()=>{
 const de=JSON.parse(read('messages/de.json')).BlockLibrary
 const en=JSON.parse(read('messages/en.json')).BlockLibrary
 assert.deepEqual(Object.keys(de),Object.keys(en))
 assert.deepEqual(Object.keys(de.instruments),Object.keys(en.instruments))
 for(const k of Object.keys(de))assert.ok(de[k]&&en[k])
})

test('teaching board renders one exclusive keyed content region, not the route slot inside it',()=>{
 const page=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const layout=read('app/dashboard/teaching-concept/layout.tsx')
 const library=read('app/dashboard/teaching-concept/BlockLibrary.tsx')
 assert.equal((page.match(/<BlockLibrary\b/g)||[]).length,1)
 assert.match(page,/<div key=\{view\} data-concept-view=\{view\}/)
 assert.match(page,/view==='blocks'\?<BlockLibrary[^\n]+\/>:<>/)
 assert.doesNotMatch(page,/\{children\}<Metronome/)
 assert.match(layout,/<ConceptWorkspace key=\{currentUser.id\}\/>\{children\}/)
 assert.match(page,/if\(view==='blocks'\)navigate\(\);else void afterNoteSave\(navigate\)/)
 assert.match(library,/if\(!editing&&!deleting\)return;onPending\(true\)/)
})


test('only the library overview fills the remaining viewport and scrolls inside its panels',()=>{
 const library=read('app/dashboard/teaching-concept/BlockLibrary.tsx')
 const page=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const css=read('app/globals.css')
 assert.match(page,/<section data-teaching-concept-workspace /)
 assert.match(library,/data-block-library-list=\{!selected\?true:undefined\}/)
 assert.match(library,/if\(editor\)return <BlockEditor/)
 assert.match(library,/min-w-0 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2/)
 assert.match(library,/selected\?'max-h-\[60dvh\]':'flex-1'/)
 assert.doesNotMatch(library,/max-h-\[55dvh\]/)
 assert.match(css,/\[data-teaching-concept-workspace\]:has\(\[data-block-library-list\]\) \{\s*display: flex;\s*flex-direction: column;\s*height: 100%;/)
 assert.match(css,/\[data-teaching-concept-workspace\]:has\(\[data-block-library-list\]\) > \[data-concept-view\] \{\s*flex: 1 1 0%;\s*min-height: 0;/)
 assert.match(library,/selected\?<div className="p-3 sm:p-4 space-y-4 min-w-0">/)
})
test('block editor follows the student personal reference form groups and fields',()=>{
 const library=read('app/dashboard/teaching-concept/BlockLibrary.tsx')
 const reference=read('components/StudentPersonalFields.tsx')
 const group='rounded-design-control border border-border bg-muted p-6 space-y-4'
 assert.ok(reference.includes(group))
 assert.ok(library.includes(group))
 assert.match(library,/const editorField='[^']*rounded-design-control border border-border bg-card px-4 py-3 text-foreground'/)
 assert.match(library,/const editorLabel='block min-w-0 space-y-1 text-sm font-medium text-secondary-foreground'/)
 assert.match(library,/<form className="p-6 sm:p-8 space-y-8"/)
 assert.equal((library.match(/<section className=\{editorGroup\}>/g)||[]).length,3)
 for(const key of ['materials','libraryLinks','externalLinks'])assert.ok(library.includes("<EditorSection title={t('"+key+"')}"))
 assert.match(library,/value=\{draft.instructions\}/)
 assert.match(library,/api.patch<Block>/)
})

test('editor retains singular theme label, aligned multi-instrument dropdown and growing text fields',()=>{
 const library=read('app/dashboard/teaching-concept/BlockLibrary.tsx')
 const editor=library.slice(library.indexOf('function BlockEditor('),library.indexOf('export default function BlockLibrary'))
 assert.doesNotMatch(editor,/<Section title=\{t\('topics'\)\}>/)
 assert.match(editor,/\{t\('theme'\)\}<select/)
 assert.match(editor,/<BlockInstrumentDropdown selected=\{draft.instruments\} onToggle=\{toggleInstrument\}/)
 assert.match(library,/data-block-instrument-dropdown/)
 assert.match(library,/checked=\{selected.includes\(key\)\}/)
 assert.match(library,/checked=\{!selected.length\}/)
 assert.match(library,/text-left font-normal/)
 assert.match(editor,/GrowingEditorTextarea rows=\{1\} value=\{draft.learning_goal\}/)
 assert.match(editor,/GrowingEditorTextarea rows=\{10\} value=\{draft.instructions\}/)
 assert.match(library,/el.scrollHeight\+border/)
 assert.match(library,/resize-y leading-6/)
 assert.match(editor,/items-stretch"><label className=\{editorLabel\}>\{t\('learningGoal'\)\}/)
})
