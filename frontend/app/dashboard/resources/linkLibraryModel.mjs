// UI-only data contract. The studio-scoped API will supply the collections in phase 2.
export function categoryContains(categories, ancestor, child) {
 if(ancestor==='all')return true
 if(ancestor==='unsorted')return !child
 const parents=new Map(categories.map(c=>[c.id,c.parentId]))
 const visited=new Set()
 while(child&&!visited.has(child)){
  if(child===ancestor)return true
  visited.add(child);child=parents.get(child)
 }
 return false
}
export function sortCategories(categories, alphabetical, locale, manualOrder){
 if(alphabetical){
  const collator=new Intl.Collator(locale,{sensitivity:'base',numeric:true})
  return [...categories].sort((a,b)=>collator.compare(a.label,b.label))
 }
 if(!Array.isArray(manualOrder))return categories
 const rank=new Map(manualOrder.filter(id=>typeof id==='string').map((id,i)=>[id,i]))
 return [...categories].sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity))
}
// Only reorder siblings. Never change parentId, even when dropping over a different level.
export function reorderCategories(categories,sourceId,targetId,after=false){
 const source=categories.find(c=>c.id===sourceId),target=categories.find(c=>c.id===targetId)
 if(!source||!target||sourceId===targetId||(source.parentId||'')!==(target.parentId||''))return null
 const ids=categories.map(c=>c.id).filter(id=>id!==sourceId)
 const position=ids.indexOf(targetId)
 ids.splice(position+(after?1:0),0,sourceId)
 const siblings=categories.filter(c=>(c.parentId||'')===(source.parentId||'')).map(c=>c.id)
 const siblingSet=new Set(siblings)
 if(ids.filter(id=>siblingSet.has(id)).every((id,i)=>id===siblings[i]))return null
 return ids
}
export function filterLinks(entries,categories,selected,query,sort,locale){
 const terms=query.trim().toLocaleLowerCase(locale).split(/\s+/).filter(Boolean)
 return entries.filter(e=>categoryContains(categories,selected,e.categoryId)&&terms.every(term=>
  [e.title,e.url,e.domain,e.note,...e.tags].filter(Boolean).join(' ').toLocaleLowerCase(locale).includes(term)
 )).sort((a,b)=>sort==='title'?a.title.localeCompare(b.title,locale):sort==='oldest'?a.createdAt.localeCompare(b.createdAt):b.createdAt.localeCompare(a.createdAt))
}
export function safeExternalUrl(value){
 try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:undefined}catch{return undefined}
}

export function youtubeVideoId(value){
 try{
  const url=new URL(value)
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port)return undefined
  const host=url.hostname
  const parts=url.pathname.split('/').filter(Boolean)
  let id
  if(host==='youtu.be'&&parts.length===1)id=parts[0]
  else if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com'].includes(host)){
   if(url.pathname==='/watch')id=url.searchParams.get('v')
   else if(parts.length===2&&['shorts','live','embed','v'].includes(parts[0]))id=parts[1]
  }
  return typeof id==='string'&&/^[A-Za-z0-9_-]{11}$/.test(id)?id:undefined
 }catch{return undefined}
}


// iPadOS can report a desktop Safari user agent, unlike a regular Mac.
export function isIpadDevice(userAgent,platform,maxTouchPoints){
 return /iPad/i.test(userAgent)||(/Mac/i.test(platform)&&maxTouchPoints>1)
}
