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
export function sortCategories(categories, alphabetical, locale){
 if(!alphabetical)return categories
 const collator=new Intl.Collator(locale,{sensitivity:'base',numeric:true})
 return [...categories].sort((a,b)=>collator.compare(a.label,b.label))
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
