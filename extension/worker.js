import {active,defaults,endpoint,initial,updateAuth,validate} from './model.js'
import {applyRoute,controlProblem} from './route.js'
import {listenAuth,loadLogins,setLogins} from './auth.js'
import {checkServers,listenErrors,rejectCheck} from './check.js'
import {setIcon} from './icon.js'

let queue=Promise.resolve()
let job=null
function serial(fn){
  const result=queue.then(fn)
  queue=result.catch(()=>{})
  return result
}

async function load(){
  const {config,auth=[]}=await chrome.storage.local.get(['config','auth'])
  return {config:validate(config??initial),auth}
}

async function loadOptions(){
  return {...defaults,...(await chrome.storage.local.get('options')).options}
}

async function status(){
  const {config}=await load()
  if(config.mode==='off')return ['off','','ProxyFlip: без прокси']
  const problem=await controlProblem()
  if(problem)return ['bad','!','ProxyFlip: '+problem.toLowerCase()]
  const server=active(config),key='check:'+server.id
  const saved=(await chrome.storage.local.get(key))[key]
  const result=saved?.address===endpoint(server)?saved:null
  const text=(await loadOptions()).country&&result?.country||'ON'
  return [result?.failed?'bad':'on',text,'ProxyFlip: '+server.name+(result?.failed?', '+result.error:'')]
}

// Chrome сообщает о смене прокси раньше, чем сохранены настройки: показываем только самый поздний ответ.
let latest=0
async function showStatus(){
  const turn=++latest
  const look=await status()
  if(turn===latest)await setIcon(...look)
}

// Без прокси скрывать нечего, поэтому защита действует только вместе с ним.
async function protectCalls(config){
  const policy=chrome.privacy.network.webRTCIPHandlingPolicy
  if(config.mode==='all'&&(await loadOptions()).rtc)await policy.set({scope:'regular',value:'disable_non_proxied_udp'})
  else await policy.clear({scope:'regular'})
}

async function reloadTab(){
  const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true})
  if(tab&&/^https?:/.test(tab.url??''))await chrome.tabs.reload(tab.id)
}

async function save(m){
  const {config:old,auth}=await load()
  if(JSON.stringify(validate(m.base))!==JSON.stringify(old))throw Error('Настройки изменились в другом окне. Обновите страницу.')
  const config=validate(m.config)
  const next=updateAuth(config,auth,m.changes??[])
  const changed=config.mode!==old.mode||config.mode==='all'&&endpoint(active(config))!==endpoint(active(old))
  // Сначала логины, потом маршрут: к первому запросу через прокси ответ уже готов.
  await loadLogins()
  setLogins(config,next)
  if(changed)await applyRoute(config)
  try{
    await chrome.storage.local.set({config,auth:next})
  }catch(e){
    setLogins(old,auth)
    if(changed)await applyRoute(old)
    throw e
  }
  const expired=old.servers.filter(s=>!config.servers.some(x=>x.id===s.id&&endpoint(x)===endpoint(s))||
    m.changes?.some(edit=>edit.id===s.id))
  if(expired.length)await chrome.storage.local.remove(expired.map(s=>'check:'+s.id))
  await protectCalls(config)
  await showStatus()
  if(changed&&(await loadOptions()).reload)await reloadTab()
  return config
}

async function restore(){
  const {config}=await chrome.storage.local.get('config')
  const c=validate(config??initial)
  if(config&&JSON.stringify(config)!==JSON.stringify(c)){
    const update={config:c}
    if(config.sites?.length||config.except?.length)update.previousRules={sites:config.sites,except:config.except}
    await chrome.storage.local.set(update)
  }
  await protectCalls(c)
  try{await applyRoute(c)}finally{await showStatus()}
}

async function check(ids){
  job?.abort()
  const controller=job=new AbortController()
  try{
    await serial(async()=>{
      if(controller.signal.aborted)return
      const {config}=await load()
      await loadLogins()
      await checkServers(config,ids,controller.signal)
    })
  }finally{
    if(job===controller)job=null
    await showStatus()
  }
}

const actions={
  read:async()=>({config:(await load()).config,problem:await controlProblem()}),
  login:async m=>{
    const entry=(await load()).auth.find(a=>a.id===m.id)
    return entry?{username:entry.username,password:entry.password}:null
  },
  check:m=>check(m.ids),
  stop:async()=>{job?.abort()},
  options:async m=>{
    await chrome.storage.local.set({options:{...await loadOptions(),...m.options}})
    await protectCalls((await load()).config)
    await showStatus()
  },
  // Сохранение прерывает проверку, поэтому непроверенные серверы проверяются после него.
  save:async m=>{
    const progress=job?(await chrome.storage.session.get('progress')).progress:null
    job?.abort()
    const ids=new Set([...m.check??[],...progress?.left??[]])
    try{return await serial(()=>save(m))}
    finally{if(ids.size)check([...ids]).catch(console.warn)}
  }
}

listenAuth(rejectCheck)
listenErrors()
chrome.runtime.onMessage.addListener((m,_,reply)=>{
  const action=Object.hasOwn(actions,m.action)?actions[m.action]:async()=>{throw Error('Неизвестная команда')}
  action(m).then(data=>reply({data}),e=>reply({error:e.message}))
  return true
})
chrome.proxy.settings.onChange.addListener(()=>showStatus().catch(console.warn))
for(const event of [chrome.runtime.onStartup,chrome.runtime.onInstalled])event.addListener(()=>serial(restore).catch(console.warn))

// Chrome мог остановить фоновый процесс посреди проверки: вернуть обычный маршрут.
serial(async()=>{
  if((await chrome.storage.session.get('probing')).probing){
    await applyRoute((await load()).config)
    await chrome.storage.session.remove(['probing','progress'])
  }
  await showStatus()
}).catch(console.warn)
