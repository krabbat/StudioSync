import type {ConceptState} from './concept'

export function removeEvent(state:ConceptState,id:string):ConceptState{
 const event=state.events.find(e=>e.id===id)
 if(!event)return state
 const events=state.events.filter(e=>e.id!==id)
 const statuses={...state.statuses}
 let items=state.items
 if(event.kind==='status'){
  const topic=event.topics[0]
  if(state.events.find(e=>e.kind==='status'&&e.topics[0]===topic)?.id===id){
   const previous=events.find(e=>e.kind==='status'&&e.topics[0]===topic)
   if(previous?.status&&previous.status!=='assisted'&&previous.status!=='independent')statuses[topic]=previous.status
   else delete statuses[topic]
  }
 }
 if(event.kind==='item'&&event.itemId&&state.events.find(e=>e.kind==='item'&&e.itemId===event.itemId)?.id===id){
  const previous=events.find(e=>e.kind==='item'&&e.itemId===event.itemId)
  items=items.map(i=>i.id===event.itemId?{...i,status:previous?.itemStatus??'planned'}:i)
 }
 if(event.kind==='part'&&event.itemId){
  const partId=event.partIds?.[0]
  if(state.events.find(e=>e.kind==='part'&&e.itemId===event.itemId&&e.partIds?.[0]===partId)?.id===id){
   const previous=events.find(e=>e.kind==='part'&&e.itemId===event.itemId&&e.partIds?.[0]===partId)
   items=items.map(i=>i.id===event.itemId?{...i,parts:i.parts?.map(p=>p.id===partId?{...p,status:previous?.status??'open'}:p)}:i)
  }
 }
 return {...state,events,statuses,items}
}
export function removeItem(state:ConceptState,id:string,legacyId?:string):ConceptState{
 const legacy=legacyId??state.items.find(i=>i.id===id)?.legacyId
 return {...state,items:state.items.filter(i=>i.id!==id),events:state.events.filter(e=>e.itemId!==id),...(legacy?{excludedLegacyIds:[...new Set([...(state.excludedLegacyIds??[]),legacy])]}:{})}
}
export function removePart(state:ConceptState,itemId:string,partId:string):ConceptState{
 const item=state.items.find(i=>i.id===itemId)
 if(!item)return state
 const removed=new Set([partId])
 for(let i=0;i<(item.parts??[]).length;i++)for(const p of item.parts??[])if(p.parentId&&removed.has(p.parentId))removed.add(p.id)
 return {...state,items:state.items.map(i=>i.id===itemId?{...i,parts:i.parts?.filter(p=>!removed.has(p.id))}:i),events:state.events.filter(e=>e.itemId!==itemId||!e.partIds?.some(id=>removed.has(id)))}
}
export function removeTopic(state:ConceptState,id:string):ConceptState{
 const statuses={...state.statuses},drawings={...state.drawings}
 delete statuses[id];delete drawings[id]
 return {...state,topics:state.topics.filter(t=>t.id!==id),statuses,drawings,events:state.events.filter(e=>!e.topics.includes(id)),plan:state.plan.filter(p=>!p.topics.includes(id)),blocks:state.blocks.filter(b=>!b.topics.includes(id))}
}
