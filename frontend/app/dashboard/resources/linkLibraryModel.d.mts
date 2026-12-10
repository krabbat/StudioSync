export type LibraryCategory={id:string;parentId?:string;label:string}
export type LibraryLink={id:string;categoryId?:string;title:string;url:string;domain:string;tags:string[];createdAt:string;note?:string;previewUrl?:string;platform?:'youtube'|'instagram'|'tiktok'|'web'}
export type LibrarySort='newest'|'oldest'|'title'
export function categoryContains(categories:LibraryCategory[],ancestor:string,child?:string):boolean
export function filterLinks(entries:LibraryLink[],categories:LibraryCategory[],selected:string,query:string,sort:LibrarySort,locale:string):LibraryLink[]
export function safeExternalUrl(value:string):string|undefined
