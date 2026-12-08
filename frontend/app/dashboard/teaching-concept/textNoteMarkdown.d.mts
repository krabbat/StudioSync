export type NoteBlock={kind:'paragraph'|'heading'|'numbered'|'bullet'|'task';text:string;level?:number;number?:number;checked?:boolean}
export type InlineToken={type:'text';value:string}|{type:'bold'|'italic'|'underline';children:InlineToken[]}
export function parseBlocks(markdown:string):NoteBlock[]
export function serializeBlocks(blocks:NoteBlock[]):string
export function escapeInline(text:string):string
export function parseInline(text:string,depth?:number):InlineToken[]
export function isSimpleMarkdown(markdown:string):boolean
