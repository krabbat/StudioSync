import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseBlocks,serializeBlocks,parseInline,escapeInline,isSimpleMarkdown} from '../app/dashboard/teaching-concept/textNoteMarkdown.mjs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('Markdown round-trips headings, formatting, numbered lists and checked tasks',()=>{
 const markdown='# Notenlesen\n\n**Fett** _kursiv_ <u>Unterstrichen</u>\n\n1. Eins\n2. Zwei\n\n- [ ] Offen\n- [x] Fertig'
 const blocks=parseBlocks(markdown)
 assert.equal(serializeBlocks(blocks),markdown)
 assert.deepEqual(blocks.filter(b=>b.kind==='task').map(b=>b.checked),[false,true])
 assert.deepEqual(parseInline('**_Fett und kursiv_**'),[{type:'bold',children:[{type:'italic',children:[{type:'text',value:'Fett und kursiv'}]}]}])
 assert.deepEqual(parseInline('<u>Text</u>'),[{type:'underline',children:[{type:'text',value:'Text'}]}])
 assert.ok(isSimpleMarkdown(markdown))
})
test('untrusted markup is inert and unsupported external Markdown is preserved in source mode',()=>{
 const text='<script>alert(1)</script> **literal** <u>literal</u>'
 assert.deepEqual(parseInline(escapeInline(text)),[{type:'text',value:text}])
 assert.ok(isSimpleMarkdown(escapeInline(text)))
 for(const unsupported of ['<script>x</script>','[Link](https://example.test)','| A | B |','\x60\x60\x60js\nx\n\x60\x60\x60','***both***','~~deleted~~'])assert.ok(!isSimpleMarkdown(unsupported))
 const editor=read('app/dashboard/teaching-concept/StudentTextNotes.tsx')
 assert.doesNotMatch(editor,/dangerouslySetInnerHTML|\.innerHTML\s*=/)
 assert.match(editor,/document.createTextNode/)
 assert.match(editor,/setRaw\(!isSimpleMarkdown\(next.markdown\)\)/)
})
test('notes are scoped to a pupil and share one archive across the requested pages',()=>{
 const main=read('app/dashboard/teaching-concept/ConceptWorkspace.tsx')
 const pad=read('app/dashboard/teaching-concept/DrawingPad.tsx')
 const reading=read('app/dashboard/teaching-concept/TopicPracticeWorkspace.tsx')
 const editor=read('app/dashboard/teaching-concept/StudentTextNotes.tsx')
 assert.match(main,/topicId="student:shared"/)
 assert.match(main,/legacyDrawings=\{Object.entries\(state.drawings\)/)
 assert.match(pad,/params:\{all:'1'\}/)
 assert.match(pad,/params:\{topic:note.topic\}/)
 assert.match(pad,/topic:d.topic\?\?topicId/)
 assert.match(main,/<StudentTextNotes key=\{profile.id\+':text-notes'\}/)
 assert.match(main,/textNotes=\{sharedText\}/)
 assert.match(reading,/data-practice-drawing>\{children\}<\/WorkspacePanel>\s+\{textNotes\}/)
 const overview=main.slice(main.indexOf("{view==='overview'&&<>"),main.indexOf("{view==='chronology'&&"))
 assert.ok(overview.indexOf("t('profile')")<overview.indexOf('{sharedNotes}'))
 const chronology=main.slice(main.indexOf("{view==='chronology'&&"),main.indexOf("{view==='reading'&&chosen&&"))
 assert.ok(chronology.indexOf('</table>')<chronology.indexOf('{sharedNotes}'))
 const domains=main.slice(main.indexOf("{domain&&view!=='reading'&&<>"),main.indexOf("{view==='planning'&&"))
 assert.ok(domains.indexOf('{sharedNotes}')<domains.indexOf("t('exercises')"))
 const planning=main.slice(main.indexOf("{view==='planning'&&"),main.indexOf("{view==='repertoire'&&<><RepertoireWorkspace"))
 assert.doesNotMatch(planning,/\{sharedNotes\}|<StudentTextNotes|<DrawingPad/)
 assert.match(main,/<RepertoireWorkspace[^\n]+\/>\{sharedNotes\}/)
 assert.match(editor,/endpoint\+studentId\+'\/text-notes\/'/)
 assert.match(editor,/drafts.set\(scope,d\)/)
 assert.match(editor,/api.post<Note>\(url,\{id:d.id,\.\.\.q\}\)/)
 assert.match(editor,/status===409\?'conflict':'error'/)
 assert.match(editor,/onChange=\{e=>apply\(blocks.map/)
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept
  for(const key of ['sharedTextNotes','newTextNote','textHeading','textBold','textItalic','textUnderline','textChecklist','textNumbered','practiceLastRating'])assert.ok(t[key])
 }
})
test('last assessment uses actual assessment events rather than default status',()=>{
 const practice=read('app/dashboard/teaching-concept/TopicPracticeWorkspace.tsx')
 const history=read('app/dashboard/teaching-concept/history.ts')
 assert.match(practice,/lastTopicRating\(history,chosen.id\)/)
 assert.match(practice,/\{lastRating&&<span/)
 assert.match(practice,/statusClass\[lastRating\]/)
 assert.match(history,/e.kind==='status'&&e.topics.includes\(topic\)/)
 assert.match(history,/e.recordedAt\?\?e.date/)
 assert.doesNotMatch(practice,/aria-pressed=\{stage\(chosen.id\)===value\}/)
})
