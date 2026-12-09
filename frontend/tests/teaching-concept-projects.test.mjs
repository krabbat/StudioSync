import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const dir='app/dashboard/teaching-concept/'
const main=read(dir+'ConceptWorkspace.tsx'),practice=read(dir+'TopicPracticeWorkspace.tsx'),model=read(dir+'concept.ts'),ideas=read(dir+'ProjectIdeas.tsx')
test('projects use exactly eight new topics and keep legacy references',()=>{
 const keys=['projectInterest','projectDevelopIdea','projectInitiative','projectFindWish','projectPossibilities','projectSpecify','projectDecide','projectMotivation']
 assert.ok(model.includes('projects:'+JSON.stringify(keys).replaceAll('"',"'")))
 assert.match(model,/legacyProjectTopics/)
 assert.match(main,/visibleTopics=topics.filter\(x=>!isLegacyProjectTopic\(x\)\)/)
 const de=JSON.parse(read('messages/de.json')).TeachingConcept
 assert.deepEqual(keys.map(k=>de.topic[k]),['Interesse','Idee entwickeln','Eigeninitiative','Wunschfindung','Möglichkeiten','Konkretisieren','Entscheiden','Motivation'])
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json'))
  assert.deepEqual(Object.keys(t.TeachingConcept.topic).sort(),Object.keys(t.TeachingConcept.overviewAlias).sort())
  assert.equal(Object.keys(t.ProjectIdeas.category).length,7)
  assert.equal(Object.keys(t.ProjectIdeas.stage).length,4)
 }
})
test('only projects replace drawing and generic works block; rating and shared notes stay',()=>{
 assert.match(main,/projectIdeas=\{domain==='projects'\?<ProjectIdeas/)
 assert.match(main,/\{domain!=='projects'&&sharedDrawing\}/)
 assert.match(practice,/projectIdeas\?\?<WorkspacePanel[^>]*data-practice-drawing/)
 assert.match(main,/\(\['composition','improvisation'\] as Domain\[\]\)/)
 assert.match(main,/textNotes=\{sharedText\}/)
 assert.match(main,/onRate=\{value=>status\(chosen.id,value,true\)\}/)
})
test('ideas use compact two-line rows and persistent pupil data',()=>{
 assert.match(ideas,/data-project-ideas/)
 assert.match(ideas,/categoryLabel\(item.projectCategory\)/)
 assert.match(ideas,/projectTone\[projectStage\(item.status\)\]/)
 assert.match(ideas,/projectCategories:custom\?/)
 assert.match(ideas,/items:existing\?old.items.map/)
 assert.match(ideas,/events:!existing\|\|projectStage/)
 assert.match(ideas,/DialogHeader title=/)
 assert.doesNotMatch(ideas,/divide-y|data-practice-drawing/)
})
