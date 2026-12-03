import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
const source = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')
test('prospects have dedicated add and management surfaces',()=>{
    assert.match(source('app/dashboard/students/add/page.tsx'), /StudentProspects/)
    assert.match(source('app/dashboard/students/page.tsx'), /studentStats\?\.trial_students/)
    assert.match(source('components/StudentProspects.tsx'), /url \+ 'convert\/'/)
})
test('repertoire fields and suggestions are optional for historical entries',()=>{
    assert.match(source('app/dashboard/goals/BoardEntryEditor.tsx'), /Boolean\(detail\?\.repertoire\) \|\| !detail/)
    assert.match(source('app/dashboard/goals/RepertoireFields.tsx'), /repertoire-materials/)
})
test('student mail uses isolated endpoints and never the admin SMTP route',()=>{
    const page=source('components/mail/StudentMailWorkspace.tsx')
    assert.match(page,/\/core\/student-mail\//)
    assert.doesNotMatch(page,/\/core\/mail\//)
    assert.doesNotMatch(page,/api\.post\(/)
    assert.match(source('app/dashboard/messages/page.tsx'),/currentUser\.role === 'student'/)
})
test('new translation namespaces have parity',()=>{
    const de=JSON.parse(source('messages/de.json')), en=JSON.parse(source('messages/en.json'))
    for(const key of ['Prospects','Repertoire','StudentMail']){
        assert.deepEqual(Object.keys(de[key]).sort(),Object.keys(en[key]).sort())
        assert.ok(Object.values(de[key]).every(v=>typeof v==='string'&&v.length))
    }
})
