import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseStorageConfig} from '../app/dashboard/settings/media-storage/storageConfig.mjs'

test('unconfigured or legacy empty storage response does not become the draft',()=>{
 for(const data of [null,undefined,'',{configured:false}])assert.equal(parseStorageConfig(data),null)
})
test('complete stored configuration is accepted without exposing other fields',()=>{
 const config={name:'Manitu',host:'media.example.org',port:23,username:'media',fingerprint:'SHA256:'+'A'.repeat(43),root:'/videos',gateway:'https://media.example.org/media.php',quota_gb:40,password_set:true,gateway_secret_set:true}
 assert.deepEqual(parseStorageConfig({...config,password:'secret',gateway_secret:'secret'}),config)
 assert.deepEqual(parseStorageConfig(config),config)
 for(const bad of [{},{name:'Manitu'},[],42,'not-json',{...config,host:undefined},{...config,port:'23'},{...config,password_set:undefined}])assert.throws(()=>parseStorageConfig(bad),TypeError)
})
test('settings validate both GET and PUT responses and disable writes until initial load succeeds',()=>{
 const s=readFileSync(new URL('../app/dashboard/settings/media-storage/page.tsx',import.meta.url),'utf8')
 assert.equal((s.match(/parseStorageConfig\(data\)/g)||[]).length,2)
 assert.match(s,/const ready=!!\(loaded&&/)
 assert.match(s,/setLoaded\(false\)/)
 assert.match(s,/setLoaded\(true\)/)
 assert.match(s,/disabled=\{!loaded\|\|!saved\|\|dirty\|\|busy\}/)
 assert.doesNotMatch(s,/setDraft\(data\)/)
})
