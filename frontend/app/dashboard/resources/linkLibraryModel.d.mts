export type LibraryCategory={id:string;parentId?:string;label:string}
export type LibraryLink={id:string;kind?:'link'|'video';categoryId?:string;title:string;url:string;domain:string;tags:string[];createdAt:string;note?:string;previewUrl?:string;youtubeTitle?:string;youtubeThumbnail?:string;playbackUrl?:string;playbackExpiresAt?:number;mediaPath?:string;size?:number;duration?:number|null;width?:number|null;height?:number|null;platform?:'youtube'|'instagram'|'tiktok'|'web'}
export type LibrarySort='newest'|'oldest'|'title'
export function categoryContains(categories:LibraryCategory[],ancestor:string,child?:string):boolean
export function sortCategories(categories:LibraryCategory[],alphabetical:boolean,locale:string,manualOrder?:unknown):LibraryCategory[]
export function reorderCategories(categories:LibraryCategory[],sourceId:string,targetId:string,after?:boolean):string[]|null
export function filterLinks(entries:LibraryLink[],categories:LibraryCategory[],selected:string,query:string,sort:LibrarySort,locale:string):LibraryLink[]
export function safeExternalUrl(value:string):string|undefined

export function youtubeVideoId(value:string):string|undefined

export function isIpadDevice(userAgent:string,platform:string,maxTouchPoints:number):boolean
