export const initial={mode:'off',active:'',servers:[]}

export function domain(input){
  let h
  if(typeof input==='string'&&!/[\s:/@?#%\\]/.test(input)){
    try{h=new URL('https://'+input).hostname.replace(/\.$/,'')}catch{}
  }
  if(!h||h.length>253||!h.split('.').every(x=>/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(x)))throw Error('Проверьте адрес сервера')
  return h
}

export function validate(data){
  if(!data||!['off','all','sites','direct'].includes(data.mode)||!Array.isArray(data.servers))throw Error('Проверьте формат настроек')
  const ids=new Set()
  const servers=data.servers.map(s=>{
    if(!s||typeof s.id!=='string'||!/^[-\w]+$/.test(s.id)||ids.has(s.id))throw Error('Некорректный идентификатор прокси')
    if(typeof s.name!=='string'||!s.name.trim())throw Error('Укажите название прокси')
    if(!['SOCKS5','PROXY','HTTPS'].includes(s.type))throw Error('Выберите тип прокси')
    const host=domain(s.host)
    if(!Number.isInteger(s.port)||s.port<1||s.port>65535)throw Error('Укажите порт от 1 до 65535')
    ids.add(s.id)
    return {id:s.id,name:s.name.trim(),type:s.type,host,port:s.port}
  })
  if(servers.length&&!ids.has(data.active))throw Error('Выберите активный прокси')
  return {mode:servers.length&&data.mode==='all'?'all':'off',active:servers.length?data.active:'',servers}
}

export function endpoint(s){
  return s.type+'://'+s.host+':'+s.port
}

export const active=c=>c.servers.find(s=>s.id===c.active)

export function updateAuth(c,stored,changes){
  const next=[]
  for(const s of c.servers){
    const key=endpoint(s)
    const edit=changes.find(x=>x.id===s.id)
    const previous=stored.find(x=>x.id===s.id)
    if(edit?.remove)continue
    if(!edit&&previous?.key!==key)continue
    if(s.type==='SOCKS5')throw Error('Chrome не умеет SOCKS5 с паролем')
    if(c.servers.some(x=>x!==s&&x.host===s.host&&x.port===s.port))throw Error('Для авторизации оставьте один сервер с этим адресом и портом')
    if(edit){
      if(edit.key!==key||!edit.username?.trim()||!edit.password)throw Error('Введите и логин, и пароль')
      next.push({id:s.id,key,username:edit.username,password:edit.password})
    }else next.push(previous)
  }
  return next
}

// Одна строка из буфера: ссылка, хост:порт, хост:порт:логин:пароль или логин:пароль:хост:порт.
export function parseLine(line,kind='PROXY'){
  const [,scheme,rest]=/^(?:([a-z0-9]+):\/\/)?(.*?)\/?$/i.exec(line.trim())
  const type=scheme?{http:'PROXY',https:'HTTPS',socks5:'SOCKS5'}[scheme.toLowerCase()]:kind
  if(!type)throw Error('тип не подходит')
  let address=rest,username='',password=''
  const at=rest.lastIndexOf('@')
  if(at>=0){
    address=rest.slice(at+1)
    const colon=rest.slice(0,at).indexOf(':')
    if(colon<1||colon===at-1)throw Error('нет логина или пароля')
    try{
      username=decodeURIComponent(rest.slice(0,colon))
      password=decodeURIComponent(rest.slice(colon+1,at))
    }catch{
      username=rest.slice(0,colon)
      password=rest.slice(colon+1,at)
    }
  }else{
    const before=/^([^:]+):(\d{1,5}):([^:]+):(.+)$/.exec(rest)
    const after=/^([^:]+):(.+):([^:]+):(\d{1,5})$/.exec(rest)
    if(before)[,,,username,password]=before
    else if(after)[,username,password]=after
    if(before)address=before[1]+':'+before[2]
    else if(after)address=after[3]+':'+after[4]
  }
  const parts=/^([^:]+)(?::(\d{1,5}))?$/.exec(address)
  if(!parts)throw Error('не похоже на прокси')
  if(!parts[2])throw Error('нет порта')
  const port=Number(parts[2])
  if(port<1||port>65535)throw Error('неверный порт')
  let host
  try{host=domain(parts[1])}catch{throw Error('неверный адрес')}
  if(type==='SOCKS5'&&username)throw Error('SOCKS5 с паролем нельзя')
  return {type,host,port,username,password}
}

export const defaults={reload:false,probe:true,country:true,rtc:true}
