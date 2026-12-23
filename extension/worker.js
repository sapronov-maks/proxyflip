import {registerAuth,updateAuth} from './auth.js'
registerAuth()
import {initial,validate,pac,route,domain,toggle,ruleHost} from './rules.js'
const settings=chrome.proxy.settings
const read=async()=> (await chrome.storage.local.get('config')).config||structuredClone(initial)
let queue=Promise.resolve()
function serial(fn){
  const job=queue.then(fn)
  queue=job.catch(console.warn)
  return job
}
async function apply(c,probe){
  if(c.mode==='off')return settings.clear({scope:'regular'})
  const control=(await settings.get({})).levelOfControl
  if(!['controllable_by_this_extension','controlled_by_this_extension'].includes(control))throw Error('Прокси управляется политикой Chrome или другим расширением')
  const value=c.mode==='direct'&&!probe?{mode:'direct'}:{mode:'pac_script',pacScript:{mandatory:true,data:pac(c,probe)}}
  await settings.set({value,scope:'regular'})
  if((await settings.get({})).levelOfControl!=='controlled_by_this_extension')throw Error('Chrome не разрешил смену прокси')
}
function host(url){
  try{if(/^https?:/.test(url))return domain(url)}catch{}
  return ''
}
const lost=async c=>c.mode!=='off'&&(await settings.get({})).levelOfControl!=='controlled_by_this_extension'
async function badge(tab,c,gone){
  gone??=await lost(c)
  const id=route(c,host(tab.url))
  const failed=id&&(await chrome.storage.session.get('bad')).bad?.includes(id)
  const [text,color]=gone||failed?['!','#cf3948']:id?c.mode==='all'?['ALL','#3166d8']:['ON','#09835e']:['–','#747e8c']
  const tabId=tab.id
  await Promise.all([chrome.action.setBadgeText({tabId,text}),chrome.action.setBadgeBackgroundColor({tabId,color})]).catch(()=>{})
}
async function badges(c){
  const gone=await lost(c)
  await Promise.all((await chrome.tabs.query({})).map(t=>badge(t,c,gone)))
}
async function save(c,old,changes=[]){
  validate(c)
  const {auth:stored=[]}=await chrome.storage.local.get('auth')
  const auth=updateAuth(c,stored,changes)
  try{
    await apply(c)
    await chrome.storage.local.set({config:c,auth})
    await schedule(c)
  }catch(e){await apply(old).catch(()=>{});throw e}
  if(changes.length||JSON.stringify(old.servers)!==JSON.stringify(c.servers))await chrome.storage.session.remove(['bad','good'])
  await badges(c)
  return c
}
async function check(c,id){
  if(c.mode==='off')throw Error('Сначала выберите режим работы ProxyFlip')
  if(!c.servers.some(s=>s.id===id))throw Error('Прокси не найден')
  const start=Date.now()
  let result
  try{
    probing=true
    await apply(c,id)
    try{
      const response=await fetch('https://api.ipify.org/?format=json&r='+crypto.randomUUID(),{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(6000)})
      const {ip}=await response.json()
      if(!response.ok||!/^([0-9.]+|[a-f0-9:]+)$/i.test(ip))throw Error()
      result={ip,ms:Date.now()-start}
    }catch{result={failed:true}}
  }finally{probing=false;await apply(c)}
  const bad=new Set((await chrome.storage.session.get('bad')).bad)
  if(result.failed)bad.add(id)
  else bad.delete(id)
  const good=new Set((await chrome.storage.session.get('good')).good)
  if(result.failed)good.delete(id)
  else good.add(id)
  await chrome.storage.session.set({bad:[...bad],good:[...good]})
  await badges(c)
  return result
}
async function switchServer(c){
  const i=c.servers.findIndex(s=>s.id===c.active)
  for(let n=1;n<c.servers.length;n++){
    const s=c.servers[(i+n)%c.servers.length]
    const result=await check(c,s.id)
    if(!result.failed)return save({...c,active:s.id},c)
  }
  throw Error('Нет другого прокси, прошедшего проверку')
}
chrome.runtime.onMessage.addListener((m,_,reply)=>{
  serial(async()=>{
    const c=await read()
    if(m.action==='read')return c
    if(m.action==='check')return check(c,m.id)
    if(m.action==='switch')return switchServer(c)
    if(m.action==='save'){
      if(JSON.stringify(m.base)!==JSON.stringify(c))throw Error('Настройки уже изменились. Обновите страницу.')
      return save(m.config,c,m.changes)
    }
  }).then(data=>reply({data}),e=>reply({error:e.message}))
  return true
})
chrome.commands.onCommand.addListener((cmd,tab)=>serial(async()=>{
  if(cmd!=='toggle'||!host(tab?.url))return
  const old=await read(),c=structuredClone(old)
  if(!c.servers.length)return chrome.runtime.openOptionsPage()
  toggle(c,ruleHost(c,host(tab.url)))
  await save(c,old)
  await chrome.tabs.reload(tab.id)
}))
chrome.tabs.onUpdated.addListener((id,change,t)=>{if(change.url)read().then(c=>badge(t,c))})
chrome.tabs.onActivated.addListener(({tabId})=>chrome.tabs.get(tabId).then(async t=>badge(t,await read())).catch(()=>{}))
for(const event of [chrome.runtime.onStartup,chrome.runtime.onInstalled])event.addListener(()=>serial(async()=>{
  const c=await read()
  await apply(c)
  await schedule(c)
  await badges(c)
}))
let level=''
settings.onChange.addListener(({levelOfControl})=>{
  if(levelOfControl===level)return
  level=levelOfControl
  read().then(badges)
})
let probing=false, last=0
chrome.proxy.onProxyError.addListener(e=>{
  if(probing||Date.now()-last<60000||!['net::ERR_PROXY_CONNECTION_FAILED','net::ERR_SOCKS_CONNECTION_FAILED','net::ERR_TUNNEL_CONNECTION_FAILED'].includes(e.error))return
  last=Date.now()
  serial(async()=>{
    const c=await read()
    if(['sites','all'].includes(c.mode)&&(await check(c,c.active)).failed&&c.auto)await switchServer(c)
  })
})
async function schedule(c){
  if(c.auto&&['sites','all'].includes(c.mode)){
    if(!await chrome.alarms.get('health'))await chrome.alarms.create('health',{periodInMinutes:3})
  }else await chrome.alarms.clear('health')
}
chrome.alarms.onAlarm.addListener(({name})=>{
  if(name==='health')serial(async()=>{
    const c=await read()
    if(c.auto&&['sites','all'].includes(c.mode)&&(await check(c,c.active)).failed)await switchServer(c)
  })
})
