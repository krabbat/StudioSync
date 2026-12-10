import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const root=new URL('../app/dashboard/resources/',import.meta.url)
const player=readFileSync(new URL('LinkVideoPlayer.tsx',root),'utf8')
const dialogs=readFileSync(new URL('LinkLibraryDialogs.tsx',root),'utf8')
test('link library video playback and import do not expose native video controls or native fullscreen',()=>{
 assert.match(player,/<video ref=\{video\} src=\{url\} playsInline/)
 assert.doesNotMatch(player,/\bcontrols(?:=|\s|\/>)/)
 assert.doesNotMatch(player+dialogs,/requestFullscreen|webkitEnterFullscreen/)
 assert.doesNotMatch(dialogs,/<video\b/)
 assert.match(dialogs,/<LinkVideoPlayer key=\{playback\} url=\{playback\} preview/)
})
test('fullscreen keeps a single player instance and uses black contained video',()=>{
 assert.match(dialogs,/<LinkVideoPlayer key=\{url\} url=\{url\} fullscreen=\{fullscreen\}/)
 assert.match(dialogs,/h-dvh w-full max-h-none max-w-none/)
 assert.match(player,/object-contain bg-black/)
 assert.match(player,/onTouchStart=\{touchStart\}/)
 assert.match(player,/onTouchEnd=\{touchEnd\}/)
 assert.match(player,/if \(start.count === 2\).*toggle\(\)/)
})
