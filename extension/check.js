import {active,endpoint} from './model.js'
import {applyRoute,pacRoute,probeRoute} from './route.js'

// Каждый сервер в пачке проверяется через свой адрес, поэтому PAC-скрипт
// отличает проверки друг от друга и не трогает остальные запросы.
const hosts=['cp.cloudflare.com','performance.radar.cloudflare.com','api.country.is','radar.cloudflare.com','speed.cloudflare.com']
const timeout=8000
const reasons=new Map()
const errors={
  ERR_PROXY_CONNECTION_FAILED:'не отвечает',
  ERR_SOCKS_CONNECTION_FAILED:'не отвечает',
  ERR_TUNNEL_CONNECTION_FAILED:'отклонил соединение',
  ERR_PROXY_CERTIFICATE_INVALID:'плохой сертификат',
  ERR_NAME_NOT_RESOLVED:'адрес не найден'
}

export function rejectCheck(url,reason){
  if(hosts.some(h=>url.startsWith('https://'+h+'/')))reasons.set(url,reason)
}

export function listenErrors(){
  chrome.webRequest.onErrorOccurred.addListener(d=>{
    const text=errors[d.error.replace('net::','')]
    if(text&&!reasons.has(d.url))reasons.set(d.url,text)
  },{urls:hosts.map(h=>'https://'+h+'/cdn-cgi/trace*')})
}

async function measure(server,host,signal){
  const key='check:'+server.id,address=endpoint(server)
  const stored=(await chrome.storage.local.get(key))[key]
  const url='https://'+host+'/cdn-cgi/trace?'+crypto.randomUUID()
  const limit=AbortSignal.timeout(timeout)
  const started=Date.now()
  let result
  try{
    const response=await fetch(url,{cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
      signal:AbortSignal.any([signal,limit])})
    const text=response.ok?await response.text():''
    const ip=/^ip=([\da-f.:]+)$/im.exec(text)?.[1]
    if(!ip)throw Error()
    const country=/^loc=([A-Z]{2})$/m.exec(text)?.[1]??''
    result={address,ip,country:['XX','T1'].includes(country)?'':country,ms:Date.now()-started,success:Date.now(),failed:false}
  }catch{
    if(signal.aborted)return
    await new Promise(r=>setTimeout(r,50))
    const error=reasons.get(url)??(limit.aborted?'нет ответа':'проверка не прошла')
    result={...(stored?.address===address?stored:{}),address,failed:true,error}
  }finally{
    reasons.delete(url)
  }
  await chrome.storage.local.set({[key]:{...result,checked:Date.now()}})
}

export async function checkServers(config,ids,signal){
  const servers=ids?config.servers.filter(s=>ids.includes(s.id)):config.servers
  if(!servers.length)return
  const primary=config.mode==='all'?active(config):null
  const setProbe=await probeRoute(config)
  const started=Date.now()
  const left=new Set(servers.map(s=>s.id))
  let changed=false
  try{
    for(let i=0;i<servers.length&&!signal.aborted;i+=hosts.length){
      const batch=servers.slice(i,i+hosts.length)
      const progress=()=>chrome.storage.session.set({progress:{ids:batch.map(s=>s.id).filter(id=>left.has(id)),left:[...left],started}})
      await progress()
      if(batch.some(s=>s!==primary)){
        changed=true
        await chrome.storage.session.set({probing:true})
        await setProbe(Object.fromEntries(batch.map((s,n)=>[hosts[n],pacRoute(s)])),Date.now()+timeout+2000)
      }
      await Promise.all(batch.map(async(s,n)=>{
        await measure(s,hosts[n],signal)
        if(signal.aborted)return
        left.delete(s.id)
        await progress()
      }))
    }
  }finally{
    if(changed)await applyRoute(config)
    await chrome.storage.session.remove(['probing','progress'])
  }
}
