// Deliberately small, inert Markdown subset for the lesson-note editor.
// No HTML is injected. Only <u> is interpreted; all other markup is text.
export function parseBlocks(markdown){
 return markdown.replace(/\r\n?/g,'\n').split('\n').map(line=>{
  let match
  if((match=/^(#{1,6}) (.*)$/.exec(line)))return {kind:'heading',level:match[1].length,text:match[2]}
  if((match=/^[-*+] \[([ xX])\] (.*)$/.exec(line)))return {kind:'task',checked:match[1]!==' ',text:match[2]}
  if((match=/^(\d+)\. (.*)$/.exec(line)))return {kind:'numbered',number:Number(match[1]),text:match[2]}
  if((match=/^[-*+] (.*)$/.exec(line)))return {kind:'bullet',text:match[1]}
  return {kind:'paragraph',text:line}
 })
}
export function serializeBlocks(blocks){
 let number=0
 return blocks.map(block=>{
  if(block.kind==='numbered'){number=number?number+1:block.number??1;return number+'. '+block.text}
  number=0
  if(block.kind==='heading')return '#'.repeat(Math.max(1,Math.min(6,block.level??2)))+' '+block.text
  if(block.kind==='task')return '- ['+(block.checked?'x':' ')+'] '+block.text
  if(block.kind==='bullet')return '- '+block.text
  return block.text
 }).join('\n')
}
export function escapeInline(text){
 return text.replace(/[\\*_<>#\x60~\[\]]/g,'\\$&')
}
function endOf(text,delimiter,start){
 for(let i=start;i<=text.length-delimiter.length;i++){
  if(text[i]==='\\'){i++;continue}
  if(text.startsWith(delimiter,i))return i
 }
 return -1
}
export function parseInline(text,depth=0){
 if(depth>24)return [{type:'text',value:text}]
 const tokens=[]
 let plain=''
 const push=()=>{if(plain){tokens.push({type:'text',value:plain});plain=''}}
 for(let i=0;i<text.length;){
  if(text[i]==='\\'&&i+1<text.length&&/[\\*_<>#\x60~\[\]]/.test(text[i+1])){plain+=text[i+1];i+=2;continue}
  const entry=[['**','**','bold'],['<u>','</u>','underline'],['_','_','italic'],['*','*','italic']].find(([start])=>text.startsWith(start,i))
  if(entry){
   const [start,end,type]=entry,stop=endOf(text,end,i+start.length)
   if(stop>i+start.length){push();tokens.push({type,children:parseInline(text.slice(i+start.length,stop),depth+1)});i=stop+end.length;continue}
  }
  plain+=text[i++]
 }
 push();return tokens
}
export function isSimpleMarkdown(markdown){
 // Preserve documents with unsupported constructs in the source editor rather
 // than silently rewriting externally edited Markdown (tables, code, links…).
 return !markdown.split(/\r?\n/).map(line=>line.replace(/\\[\\*_<>#\x60~\[\]]/g,'x')).some(line=>/^\s{2,}\S|^\s*(?:\x60{3}|~{3}|>|---+$|\*\*\*+$|\|)|!\[|\]\(|\*{3}|_{3}|\x60|~~|<(?!(?:\/?u)>)[A-Za-z!/]/i.test(line))
}
