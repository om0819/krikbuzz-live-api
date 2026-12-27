// Read-only check against your own final deployment. Run from a clock-synced host.
import assert from 'node:assert/strict'
const url=new URL(process.argv[2]||'http://localhost:4000')
const get=async path=>{
const res=await fetch(new URL(path,url),{signal:AbortSignal.timeout(15000)})
assert.ok(res.ok,path+' HTTP '+res.status)
return res.json()
}
assert.deepEqual(await get('/api/health'),{status:'ok'})
const head=async()=>(await get('/api/matches')).matches.find(m=>m.id==='demo')
const demo=await head()
assert.equal(demo?.status,'LIVE')
const clients=[]
const open=(since,count)=>new Promise((resolve,reject)=>{
const endpoint=new URL('/ws',url)
endpoint.protocol=url.protocol==='https:'?'wss:':'ws:'
endpoint.search=new URLSearchParams({matchId:'demo',since})
const ws=new WebSocket(endpoint)
clients.push(ws)
const rows=[]
const timer=setTimeout(()=>reject(Error('Incomplete stream')),25000)
ws.onmessage=({data})=>{
const event=JSON.parse(data)
if(event.type!=='ball'||rows.length>=count)return
if(event.seq!==since+rows.length+1)return reject(Error('Missing or duplicate delivery'))
rows.push({seq:event.seq,stamp:Date.parse(event.occurredAt),lag:Date.now()-Date.parse(event.occurredAt)})
if(rows.length===count){clearTimeout(timer);resolve(rows)}
}
ws.onerror=()=>reject(Error('WebSocket connection failed'))
})
try{
const streams=await Promise.all(Array.from({length:50},()=>open(demo.lastSeq,6)))
const lags=streams.flatMap(s=>s.slice(2).map(r=>r.lag))
const maximum=Math.max(...lags)
const gaps=streams[0].slice(1).map((r,j)=>r.stamp-streams[0][j].stamp)
console.log({fans:50,maxDelayMs:maximum,maxBallIntervalMs:Math.max(...gaps)})
const cursor=streams[0][3].seq
const replay=await open(cursor,3)
const history=await get('/api/matches/demo/balls?since='+cursor)
assert.deepEqual(replay.map(r=>r.seq),history.balls.slice(0,3).map(b=>b.seq))
assert.ok(maximum<1000&&Math.min(...lags)>=0,'Verify clock sync and delivery latency')
assert.ok(Math.max(...gaps)<=3000,'Simulator interval exceeded')
console.log('Live checks passed')
}finally{for(const ws of clients)ws.close()}
