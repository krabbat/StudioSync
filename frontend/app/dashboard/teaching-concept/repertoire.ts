import type {ConceptState,Entry,ExistingBoardEntry,Item,ItemStatus,PiecePart} from './concept'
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
export function pieceHistory(state:ConceptState,id:string){return state.events.filter(e=>e.itemId===id).sort((a,b)=>b.date.localeCompare(a.date))}
export function pieceDates(item:Item,history:Entry[]){
 const plays=history.filter(e=>e.kind==='play')
 const whole=plays.find(e=>!e.partIds?.length)
 const start=item.startDate||[...history.filter(e=>e.kind==='play'||(e.kind==='item'&&isCurrentPiece(e.itemStatus??'planned'))).map(e=>e.date)].sort()[0]||null
 const completed=item.completionDate||history.filter(e=>e.kind==='item'&&e.itemStatus==='done').map(e=>e.date).sort()[0]||null
 return {start,completed,last:plays[0]??null,whole:whole??null}
}
export function flattenParts(parts:PiecePart[]){
 const rows:{part:PiecePart;depth:number}[]=[]
 function walk(parent:string|undefined,depth:number){for(const p of parts.filter(p=>p.parentId===parent)){rows.push({part:p,depth});walk(p.id,depth+1)}}
 walk(undefined,0);return rows
}
