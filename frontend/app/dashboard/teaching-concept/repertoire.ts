import {compareHistory} from './history'
import type {RepertoireSectionTemplate} from '../goals/board'
import type {ConceptState,Entry,ExistingBoardEntry,Item,ItemStatus,PiecePart,PartStatus} from './concept'
export const isCurrentPiece=(status:ItemStatus)=>status==='begun'||status==='working'
export const isLegacyPiece=(b:ExistingBoardEntry)=>Boolean(b.work_id)||['currentPieces','plannedPieces','wishes'].includes(b.category)
export function legacyItem(b:ExistingBoardEntry):Item {
 const status:ItemStatus=b.status==='achieved'?'done':b.status==='abandoned'?'abandoned':b.archived||b.status==='paused'?'paused':b.status==='planned'||b.category==='plannedPieces'||b.category==='wishes'?'planned':'working'
 return {id:'legacy:'+b.id,legacyId:b.id,domain:'repertoire',title:b.work_title??b.title,composer:b.composer??'',...(b.work_id?{workId:b.work_id}:{}),status,note:'',...(b.achieved_date?{completionDate:b.achieved_date}:{})}
}
export function repertoireItems(state:ConceptState,board:ExistingBoardEntry[]){
 const pieces=state.items.filter(i=>i.domain==='repertoire')
 return [...pieces,...board.filter(b=>isLegacyPiece(b)&&!state.excludedLegacyIds?.includes(b.id)&&!pieces.some(p=>p.legacyId===b.id)).map(legacyItem)]
}
export function pieceHistory(state:ConceptState,id:string){return state.events.filter(e=>e.itemId===id).sort(compareHistory)}
export function pieceDates(item:Item,history:Entry[]){
 const plays=history.filter(e=>e.kind==='play')
 const whole=plays.find(e=>!e.partIds?.length)
 const start=item.startDate||[...history.filter(e=>e.kind==='play'||(e.kind==='item'&&isCurrentPiece(e.itemStatus??'planned'))).map(e=>e.date)].sort()[0]||null
 const completed=item.completionDate||history.filter(e=>e.kind==='item'&&e.itemStatus==='done').map(e=>e.date).sort()[0]||null
 return {start,completed,last:plays[0]??null,whole:whole??null}
}
// A real dated section play takes precedence; legacy manual status remains a fallback.
export function lastPartPlay(id:string,history:Entry[]){
 return history.filter(e=>e.kind==='play'&&e.partIds?.includes(id)&&typeof e.rating==='number'&&e.rating>=1&&e.rating<=4).sort(compareHistory)[0]??null
}
const sectionStatus:Record<number,PartStatus>={1:'difficulty',2:'assisted',3:'independent',4:'secure'}
export function effectivePartStatus(part:PiecePart,history:Entry[]):PartStatus{
 const play=lastPartPlay(part.id,history)
 return play?.rating?sectionStatus[play.rating]??part.status:part.status
}
export function instantiateSectionTemplate(template:RepertoireSectionTemplate[],uid:()=>string):PiecePart[]{
 const ids=new Map(template.map(p=>[p.id,uid()]))
 return template.map(p=>({id:ids.get(p.id)!,templateId:p.id,title:p.title,kind:p.kind,bars:p.bars,
  ...(p.parentId?{parentId:ids.get(p.parentId)!}:{}),status:'open',note:''}))
}
export function flattenParts(parts:PiecePart[]){
 const rows:{part:PiecePart;depth:number}[]=[]
 function walk(parent:string|undefined,depth:number){for(const p of parts.filter(p=>p.parentId===parent)){rows.push({part:p,depth});walk(p.id,depth+1)}}
 walk(undefined,0);return rows
}

export type RepertoireSort='title'|'last'|'start'
export function sortRepertoire(items:Item[],state:ConceptState,sort:RepertoireSort,locale:string){
 return [...items].sort((a,b)=>{
  const ad=pieceDates(a,pieceHistory(state,a.id)),bd=pieceDates(b,pieceHistory(state,b.id))
  return (sort==='title'?0:sort==='last'?(bd.last?.date??'').localeCompare(ad.last?.date??''):(bd.start??'').localeCompare(ad.start??''))||a.title.localeCompare(b.title,locale)
 })
}
// Same group order and sorting as the unfiltered repertoire tables.
export function repertoireSegments(state:ConceptState,board:ExistingBoardEntry[],sort:RepertoireSort,locale:string){
 const pieces=repertoireItems(state,board).filter(p=>!p.isExercise&&(isCurrentPiece(p.status)||p.status==='done'||p.status==='paused'))
 const ordered=[...sortRepertoire(pieces.filter(p=>isCurrentPiece(p.status)),state,sort,locale),...sortRepertoire(pieces.filter(p=>p.status==='done'),state,sort,locale),...sortRepertoire(pieces.filter(p=>p.status==='paused'),state,sort,locale)]
 return ordered.map(piece=>{
  const history=pieceHistory(state,piece.id)
  const whole=pieceDates(piece,history).whole
  const rating=whole?.rating
  const color=rating===5?'ready':rating===4?'secure':rating===3?'safe':rating===1?'difficulty':rating===2?'refresh':piece.parts?.some(p=>effectivePartStatus(p,history)==='difficulty')?'difficulty':'unrated'
  return {piece,color} as const
 })
}
