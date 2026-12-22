export function endpoint(s){
  return s.type+'://'+s.host+':'+s.port
}
export function updateAuth(c,stored,changes){
  const next=[]
  for(const s of c.servers){
    const key=endpoint(s)
    const edit=changes.find(x=>x.id===s.id)
    const previous=stored.find(x=>x.id===s.id)
    if(edit?.remove)continue
    if(previous&&previous.key!==key&&!edit)throw Error('При изменении адреса или типа введите данные заново либо удалите авторизацию')
    if(!edit&&!previous)continue
    if(s.type==='SOCKS5')throw Error('Chrome поддерживает авторизацию только для HTTP и HTTPS')
    if(c.servers.some(x=>x!==s&&x.host===s.host&&x.port===s.port))throw Error('Для авторизации оставьте один сервер с этим адресом и портом')
    if(edit){
      if(edit.key!==key||!edit.username?.trim()||!edit.password)throw Error('Проверьте адрес, логин и пароль')
      next.push({id:s.id,key,username:edit.username,password:edit.password})
    }else next.push(previous)
  }
  return next
}
const attempts=new Set()
const filter={urls:['<all_urls>']}
async function answer(d){
  const {config,auth=[]}=await chrome.storage.local.get(['config','auth'])
  const s=config?.servers.find(x=>x.type!=='SOCKS5'&&x.host===d.challenger.host.toLowerCase()&&x.port===d.challenger.port)
  if(!s)return {}
  const state=await chrome.proxy.settings.get({incognito:d.incognito})
  if(state.levelOfControl!=='controlled_by_this_extension'||state.value.mode!=='pac_script')return {}
  const entry=auth.find(x=>x.id===s.id&&x.key===endpoint(s))
  if(!entry||attempts.has(d.requestId))return {cancel:true}
  attempts.add(d.requestId)
  return {authCredentials:{username:entry.username,password:entry.password}}
}
export function registerAuth(){
  chrome.webRequest.onAuthRequired.addListener((d,reply)=>{
    if(!d.isProxy||d.statusCode!==407){reply({});return}
    answer(d).then(reply,()=>reply({cancel:true}))
  },filter,['asyncBlocking'])
  const done=d=>attempts.delete(d.requestId)
  chrome.webRequest.onCompleted.addListener(done,filter)
  chrome.webRequest.onErrorOccurred.addListener(done,filter)
}
