import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {paperLines,lineCandidate,hitStroke,pressureWidth,strokePath,musicSystemStarts,twoFingerTap} from '../app/dashboard/teaching-concept/noteGeometry.mjs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('musical paper preserves five-line, piano and six-string systems',()=>{
 assert.equal(paperLines('staff').length,20)
 assert.equal(paperLines('piano').filter(l=>l.y1===l.y2&&l.x1===32).length,20)
 assert.equal(paperLines('tab').length,24)
 assert.ok(paperLines('staff',900).length>20)
 assert.equal(paperLines('blank').length,0)
})
test('only nearly straight monotone strokes are eligible for hold-to-straighten',()=>{
 assert.ok(lineCandidate([{x:1,y:2},{x:20,y:4},{x:100,y:2}]))
 assert.ok(lineCandidate([{x:12,y:4},{x:14,y:48},{x:12,y:90}]))
 assert.ok(!lineCandidate([{x:0,y:0},{x:50,y:80},{x:100,y:0}]))
 assert.ok(!lineCandidate([{x:0,y:0},{x:100,y:0},{x:40,y:0}]))
 assert.ok(!lineCandidate([{x:0,y:0},{x:5,y:0}]))
})
test('segment hit testing and pen pressure geometry',()=>{
 const stroke={width:4,points:[{x:0,y:0},{x:100,y:0}]}
 assert.ok(hitStroke(stroke,{x:50,y:10}))
 assert.ok(!hitStroke(stroke,{x:50,y:40}))
 assert.ok(pressureWidth(stroke,{pressure:.2})<pressureWidth(stroke,{pressure:.9}))
 assert.equal(pressureWidth(stroke,{}),4)
 assert.ok(strokePath({...stroke,points:[{x:0,y:0,pressure:.2},{x:20,y:10,pressure:.8}]}).length>30)
})
test('fullscreen is a separate viewport, no gallery or modal frame; save threshold and translations',()=>{
 const p=read('app/dashboard/teaching-concept/DrawingPad.tsx')
 const surface=read('app/dashboard/teaching-concept/NoteSurface.tsx')
 assert.match(p,/d\.actions>=5/)
 assert.match(p,/async function leaveFullscreen\(\)\{if\(await flush\(\)\)/)
 assert.match(p,/<dialog ref=\{fullRoot\}/)
 assert.match(p,/dialog\.showModal\(\)/)
 assert.match(p,/fixed inset-0 m-0 h-\[100dvh\] max-h-none w-full min-w-0 max-w-none overflow-hidden overscroll-none border-0 p-0/)
 assert.match(p,/if\(dialog\.open\)dialog\.close\(\)/)
 assert.match(p,/root\.style\.overflow=saved\[i\]\.overflow/)
 assert.match(p,/onCancel=\{e=>\{e\.preventDefault\(\);if\(menu\)setMenu\(null\);else void leaveFullscreen\(\)/)
 assert.doesNotMatch(p,/z-\[100\]/)
 assert.doesNotMatch(p,/DialogContent|DialogHeader/)
 assert.ok(p.indexOf('if(expanded)return')<p.indexOf('notes.map(note=>'))
 assert.match(surface,/pencilOnly\|\|gestureBlocked\.current/)
 assert.match(surface,/lineCandidate\(s\.points\)/)
 for(const lang of ['de','en']){
  const t=JSON.parse(read('messages/'+lang+'.json')).TeachingConcept
  for(const key of ['pencil','fountain','felt','marker','piano','tab','opacity','noteSaveError','noteLoadError','previousNotes'])assert.ok(t[key])
 }
})

test('area eraser records ordered paths, masks only preceding ink and shows its actual tip',()=>{
 const surface=read('app/dashboard/teaching-concept/NoteSurface.tsx')
 const pad=read('app/dashboard/teaching-concept/DrawingPad.tsx')
 assert.doesNotMatch(surface,/pendingErase|setErased|hitStroke\(/)
 assert.match(surface,/tool:'eraser',color:'#000000',width:clamp\(width,1,100\),marker:false,opacity/)
 assert.match(surface,/if\(s\.tool==='eraser'\)\{erasures\.push/)
 assert.match(surface,/applyErasures\(\)\s+run\.push/)
 assert.match(surface,/maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse"/)
 assert.match(surface,/<g mask=\{'url\(#'\+id\+'\)'\} key=\{id\}>\{before\}\{run\}<\/g>/)
 assert.match(surface,/<Paper paper=\{drawing\.paper\} height=\{height\} musicHeader=\{drawing\.musicHeader\?\?false\}\/><Ink strokes=/)
 assert.match(surface,/r=\{width\/2\} fill="none"/)
 assert.match(surface,/cursor:!interactionEnabled\?'default':disabled\?'default':tool==='eraser'\?'none'/)
 assert.match(surface,/strokes:\[\.\.\.drawing\.strokes,s\]/)
 assert.match(pad,/width=eraser\?eraserWidth:penWidth,opacity=eraser\?eraserOpacity:penOpacity/)
 assert.match(pad,/max=\{eraser\?100:10\}/)
 assert.match(pad,/setWidth=eraser\?setEraserWidth:setPenWidth/)
})

test('music headers reserve writing room without moving legacy notes',()=>{
 for(const paper of ['staff','piano','tab']){
  const old=musicSystemStarts(paper,450,false),next=musicSystemStarts(paper,450,true)
  assert.equal(next[0]-old[0],48)
  assert.ok(paperLines(paper,450,true).every(l=>Math.min(l.y1,l.y2)>=76))
  assert.ok(paperLines(paper,450,true).every(l=>Math.max(l.y1,l.y2)<=446))
  assert.deepEqual(paperLines(paper,450),paperLines(paper,450,false))
 }
 assert.deepEqual(paperLines('grid',450,true),paperLines('grid',450,false))
})
test('two-finger undo accepts only brief stationary two-contact gestures',()=>{
 assert.ok(twoFingerTap(100,300,2,4,false))
 assert.ok(!twoFingerTap(100,390,2,4,false))
 assert.ok(!twoFingerTap(100,200,2,11,false))
 assert.ok(!twoFingerTap(100,200,3,4,false))
 assert.ok(!twoFingerTap(100,200,1,4,false))
 assert.ok(!twoFingerTap(100,200,2,4,true))
 const pad=read('app/dashboard/teaching-concept/DrawingPad.tsx')
 const surface=read('app/dashboard/teaching-concept/NoteSurface.tsx')
 assert.match(pad,/onUndo=\{undoLast\}/)
 assert.match(pad,/gap-3 px-3/)
 assert.match(pad,/M3 19V17L21 5V19Z/)
 assert.match(surface,/if\(undo\)\{onUndo\(\);return\}/)
})

test('embedded reading pad is scrollable until explicitly activated, fullscreen always writes',()=>{
 const pad=read('app/dashboard/teaching-concept/DrawingPad.tsx')
 const surface=read('app/dashboard/teaching-concept/NoteSurface.tsx')
 assert.match(pad,/writingEnabled=!requireActivation\|\|expanded\|\|activated/)
 assert.match(pad,/requireActivation&&!expanded&&<button/)
 assert.match(pad,/setExpanded\(false\);setActivated\(false\)/)
 assert.match(surface,/touchAction:interactionEnabled\?'none':'pan-y'/)
 assert.match(surface,/onPointerDown=\{interactionEnabled\?down:inactiveDown\}/)
 assert.match(surface,/onPointerMove=\{interactionEnabled\?move:undefined\}/)
 assert.match(surface,/overflow-clip overscroll-auto/)
 assert.match(surface,/if\(!el\|\|!interactionEnabled\)return;const wheel/)
 assert.match(surface,/now-previous.at<=350/)
 assert.match(surface,/onDoubleClick=\{!interactionEnabled&&!disabled/)
})
