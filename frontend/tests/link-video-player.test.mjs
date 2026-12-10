import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const root=new URL('../app/dashboard/resources/',import.meta.url)
const player=readFileSync(new URL('LinkVideoPlayer.tsx',root),'utf8')
const dialogs=readFileSync(new URL('LinkLibraryDialogs.tsx',root),'utf8')
const library=readFileSync(new URL('LinkLibrary.tsx',root),'utf8')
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

test('video fills both surfaces with temporary gradient controls and a separate settings menu',()=>{
 assert.match(player,/absolute inset-0 flex items-center justify-center bg-black/)
 assert.match(player,/absolute inset-x-0 bottom-0/)
 assert.match(player,/absolute inset-x-0 top-0/)
 assert.match(player,/setTimeout\(\(\)=>setOverlay\(false\),2800\)/)
 assert.match(player,/inert=\{!visible\}/)
 assert.match(player,/menu&&<div className="absolute bottom-16/)
 assert.doesNotMatch(player,/bg-media-panel|bg-primary|<Button/)
 assert.doesNotMatch(dialogs.slice(dialogs.indexOf('export function VideoPlaybackDialog')),/<header/)
})
test('opening a video uses the existing signed ticket in the original click',()=>{
 assert.match(library,/playbackExpiresAt\)>Date.now\(\)\/1000\+120/)
 assert.match(library,/flushSync\(\(\)=>\{setInitialPlaybackUrl\(url\);setPlaying\(entry\)\}\)/)
 assert.match(library,/if\(url\)void playerElement.current\?\.play\(\)/)
 assert.match(dialogs,/useState\(initialUrl\)/)
 assert.match(dialogs,/videoElementRef=\{videoElementRef\}/)
 assert.match(player,/NotAllowedError/)
})
