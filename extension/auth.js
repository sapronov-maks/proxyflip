const address=(host,port)=>host.toLowerCase()+':'+port
const known=new Map()
const answered=new Map()
let ready

// Старые записи остаются до перезапуска фонового процесса: запросы, начатые
// до переключения или удаления сервера, тоже получают ответ без окна Chrome.
export function setLogins(config,auth=[]){
  for(const s of config?.servers??[]){
    const entry=auth.find(a=>a.id===s.id)
    known.set(address(s.host,s.port),entry?{username:entry.username,password:entry.password}:null)
  }
}

export function loadLogins(){
  return ready??=chrome.storage.local.get(['config','auth']).then(({config,auth})=>setLogins(config,auth))
}

function answer(d,onReject){
  const key=address(d.challenger.host,d.challenger.port)
  if(!known.has(key))return {}
  const login=known.get(key)
  if(!login||answered.get(d.requestId)?.login===login){
    onReject(d.url,login?'неверный пароль':'нужен пароль')
    return {cancel:true}
  }
  const now=Date.now()
  for(const [id,{time}] of answered)if(now-time>60000)answered.delete(id)
  answered.set(d.requestId,{login,time:now})
  return {authCredentials:login}
}

export function listenAuth(onReject){
  chrome.webRequest.onAuthRequired.addListener((d,reply)=>{
    if(!d.isProxy){reply({});return}
    loadLogins().then(()=>reply(answer(d,onReject)),()=>reply({cancel:true}))
  },{urls:['<all_urls>']},['asyncBlocking'])
}
