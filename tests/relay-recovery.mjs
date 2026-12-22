import {createRelay} from '../relay.mjs'
import {mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
const dir=mkdtempSync(join(tmpdir(),'alexb-recovery-')),fixture=join(dir,'fixture.cjs')
writeFileSync(fixture,`
console.log("ERROR: room: simulated transport error")
console.log(JSON.stringify({public:'a'.repeat(64)}))
require("readline").createInterface({input:process.stdin}).on("line",s=>{
 if(JSON.parse(s).length){
 console.log("ERROR: room: second failure")
 console.log(JSON.stringify({seen:{['b'.repeat(64)]:123},traffic:{['b'.repeat(64)]:720}}))}
})
`)
let member=true,now=Date.now()
Date.now=()=>now
const relay=createRelay({one:q=>q.includes('select host')?{host:1,mode:"组网",port:6567,protocol:'UDP'}:member,fail:s=>{throw Error(s)},token:()=>'tmp',limit:()=>{},env:{ALEXB_HUB:process.execPath,WG_PORT:fixture}})
try{
 for(let i=0;i<50&&!relay.ready();i++)await wait(40)
 assert(relay.ready())
 const connect=()=>relay.connect('one',1,'session','b'.repeat(64))
 connect();await wait(250)
 assert.equal(relay.check('tmp').online,true)
 now+=110000;relay.sync()
 assert.equal(relay.check('tmp').online,false)
 assert.equal(relay.check('tmp').active,true)
 now+=300000;relay.sync()
 assert.equal(relay.check('tmp').active,false)
 console.log("Non-JSON logs ignored; 110s offline retained; expired lease removed")
}finally{unlinkSync(fixture);rmdirSync(dir)}
process.exit(0)
