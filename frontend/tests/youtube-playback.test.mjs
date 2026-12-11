import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {youtubeVideoId} from '../app/dashboard/resources/linkLibraryModel.mjs'
const root=new URL('../app/dashboard/resources/',import.meta.url)
const library=readFileSync(new URL('LinkLibrary.tsx',root),'utf8')
const dialog=readFileSync(new URL('YoutubePlaybackDialog.tsx',root),'utf8')
test('recognized YouTube video URLs are embedded, other links stay external',()=>{
 for(const url of [
  'https://www.youtube.com/watch?v=abcdefghijk&list=PLabc',
  'https://youtu.be/abcdefghijk?si=share',
  'https://m.youtube.com/shorts/abcdefghijk',
  'https://youtube.com/live/abcdefghijk',
  'https://www.youtube.com/embed/abcdefghijk'
 ])assert.equal(youtubeVideoId(url),'abcdefghijk')
 for(const url of [
  'https://www.youtube.com/playlist?list=PLabc',
  'https://youtube.com.evil.example/watch?v=abcdefghijk',
  'https://www.youtube.com@evil.example/watch?v=abcdefghijk',
  'https://evil.example/abcdefghijk',
  'https://www.youtube.com/watch?v=bad',
  'javascript:alert(1)'
 ])assert.equal(youtubeVideoId(url),undefined)
 assert.match(library,/const playable=entry.kind==='video'\|\|!!youtubeVideoId\(entry.url\)/)
 assert.match(library,/if\(entry.kind!=='video'\)\{\s+const videoId=youtubeVideoId/)
 assert.match(library,/\{youtubePlaying&&<YoutubePlaybackDialog/)
 assert.match(library,/\{playing&&<VideoPlaybackDialog/)
})
test('official YouTube iframe with standard controls and explicit fallback',()=>{
 assert.match(dialog,/https:\/\/www.youtube-nocookie.com\/embed\//)
 assert.match(dialog,/autoplay=1&playsinline=1&controls=1&fs=1/)
 assert.match(dialog,/allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/)
 assert.match(dialog,/t\('openOnYoutube'\)/)
 assert.match(dialog,/element.showModal\(\)/)
 assert.doesNotMatch(dialog,/LinkVideoPlayer|<video\b/)
})

test('YouTube context menu offers direct external playback without changing ordinary playback',()=>{
 const menu=library.slice(library.indexOf('{entryMenu&&<MaterialPopup'),library.indexOf('{editingEntry&&<LinkEntryDialog'))
 assert.match(menu,/entryMenu.kind!=='video'&&youtubeVideoId\(entryMenu.url\)/)
 assert.match(menu,/href=\{'https:\/\/www.youtube.com\/watch\?v='\+youtubeVideoId\(entryMenu.url\)\}/)
 assert.match(menu,/target="_blank" rel="noopener noreferrer"/)
 assert.match(menu,/onClick=\{\(\)=>setEntryMenu\(null\)\}/)
 assert.match(menu,/t\('openOnYoutube'\)/)
 assert.match(library,/onClick=\{play\}/)
 assert.match(library,/\{youtubePlaying&&<YoutubePlaybackDialog/)
})
