// Paper coordinates are stable across embedded, full-screen and zoomed views.
export const clamp = (n, min, max) => Math.max(min, Math.min(max, n))
// Existing ink keeps its original template coordinates unless the note opts in.
export function musicSystemStarts(paper,height=450,musicHeader=false,pianoLayout){
 // Version 2 uses fixed paper coordinates, never reflows existing ink.
 if(paper==='piano'&&pianoLayout===2){
  const starts=[]
  for(let y=100;y+108+4<=height;y+=184)starts.push(y)
  return starts
 }
 const offset=musicHeader?48:0
 const piano=paper==='piano'
 const first=(piano?28:30)+offset,step=piano?210:108
 const last=piano?138:paper==='tab'?50:48
 if(!musicHeader)return Array.from({length:Math.max(1,Math.floor((height-(piano?166:82))/step)+1)},(_,i)=>first+i*step)
 const starts=[]
 for(let y=first;y+last+4<=height;y+=step)starts.push(y)
 return starts
}
export function twoFingerTap(start,end,contacts,maxMovement,cancelled){
 return !cancelled&&contacts===2&&end>=start&&end-start<=280&&maxMovement<=10
}
export function paperLines(paper, height = 450, musicHeader=false,pianoLayout) {
 const result = []
 const line = (x1,y1,x2,y2,color='#555555') => result.push({x1,y1,x2,y2,color})
 if(paper==='grid')for(let x=0;x<=1000;x+=20)line(x,0,x,height,'#dce1e5')
 if(paper==='grid'||paper==='lined')for(let y=0;y<=height;y+=20)line(0,y,1000,y,'#dce1e5')
 if(paper==='staff'||paper==='tab')for(const start of musicSystemStarts(paper,height,musicHeader)){
  for(let j=0;j<(paper==='staff'?5:6);j++){const y=start+j*(paper==='staff'?12:10);line(paper==='staff'?20:40,y,980,y)}
 }
 if(paper==='piano')for(const y of musicSystemStarts(paper,height,musicHeader,pianoLayout)){
  const compact=pianoLayout===2
  const gap=compact?9:12,lower=compact?72:90,total=lower+4*gap
  for(const start of [y,y+lower])for(let j=0;j<5;j++)line(32,start+j*gap,980,start+j*gap)
  line(32,y,32,y+total)
  const brace=compact?[[28,0],[24,3],[22,9],[22,31],[18,44],[12,54],[18,64],[22,77],[22,99],[24,105],[28,108]]:[[28,0],[24,4],[22,12],[22,40],[18,56],[12,69],[18,82],[22,98],[22,126],[24,134],[28,138]]
  for(let j=1;j<brace.length;j++)line(brace[j-1][0],y+brace[j-1][1],brace[j][0],y+brace[j][1])
 }
 return result
}
export function lineCandidate(points){
 if(points.length<2)return false
 const a=points[0],b=points.at(-1),dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)
 if(len<18)return false
 // Only approximate lines are eligible. No circles, polygons or handwriting correction.
 let previous=-Infinity
 for(const p of points){
  const progress=((p.x-a.x)*dx+(p.y-a.y)*dy)/len
  const error=Math.abs((p.x-a.x)*dy-(p.y-a.y)*dx)/len
  if(error>Math.max(4,Math.min(18,len*.13))||progress<previous-8||progress<-8||progress>len+8)return false
  previous=Math.max(previous,progress)
 }
 return true
}
export function hitStroke(stroke,p,radius=14){
 const points=stroke.points
 for(let i=0;i<points.length;i++){
  const a=points[i],b=points[Math.min(i+1,points.length-1)]
  const dx=b.x-a.x,dy=b.y-a.y
  const t=dx||dy?clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy),0,1):0
  if(Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy)<=radius+stroke.width/2)return true
 }
 return false
}
export function pressureWidth(stroke,p){
 return stroke.width*(p.pressure===undefined?1:.35+.65*p.pressure)
}
export function strokePath(stroke){
 const points=stroke.points, f=n=>Math.round(n*10)/10
 let d=''
 // Filled capsules are grouped into a single path: alpha is applied once.
 for(let i=0;i<points.length;i++){
  const a=points[i],r=pressureWidth(stroke,a)/2
  d+=`M${f(a.x-r)} ${f(a.y)}a${f(r)} ${f(r)} 0 1 1 ${f(2*r)} 0a${f(r)} ${f(r)} 0 1 1 ${f(-2*r)} 0Z`
  if(i===points.length-1)continue
  const b=points[i+1],dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy),rb=pressureWidth(stroke,b)/2
  if(l<.001)continue
  const nx=-dy/l,ny=dx/l
  d+=`M${f(a.x-nx*r)} ${f(a.y-ny*r)}L${f(b.x-nx*rb)} ${f(b.y-ny*rb)}L${f(b.x+nx*rb)} ${f(b.y+ny*rb)}L${f(a.x+nx*r)} ${f(a.y+ny*r)}Z`
 }
 return d
}
