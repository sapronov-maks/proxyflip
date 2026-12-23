export const initial={mode:'off',active:'',auto:false,servers:[],sites:[],except:[]}
export function removeServer(c,id){
  c.servers=c.servers.filter(s=>s.id!==id)
  for(const list of [c.sites,c.except]){
    for(const r of list)if(r.id===id)r.id=''
  }
  if(c.active===id)c.active=c.servers[0]?.id??''
  if(!c.servers.length)c.mode='direct'
}
export function domain(input){
  let h
  try { h=new URL(/^[a-z]+:\/\//i.test(input)?input:'https://'+input).hostname.replace(/\.$/,'') } catch {}
  if(!h || h.length>253 || !h.split('.').every(x=>/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(x))) throw Error('Некорректный адрес сайта или сервера')
  return h
}
export function validate(c){
  if(!['off','direct','sites','all'].includes(c.mode)||typeof c.auto!=='boolean'||!Array.isArray(c.servers)) throw Error('Проверьте настройки и список прокси')
  const ids=new Set()
  for(const s of c.servers){
    if(typeof s.id!=='string'||!/^[-\w]+$/.test(s.id)||ids.has(s.id)||typeof s.name!=='string'||!s.name.trim()||!['SOCKS5','PROXY','HTTPS'].includes(s.type)||domain(s.host)!==s.host||!Number.isInteger(s.port)||s.port<1||s.port>65535) throw Error('Проверьте имя, адрес и порт прокси')
    ids.add(s.id)
  }
  if(!ids.size){
    c.active=''
    if(c.mode!=='off')c.mode='direct'
  }else if(!ids.has(c.active)) throw Error('Выберите активный прокси')
  for(const list of [c.sites,c.except]){
    if(!Array.isArray(list)) throw Error('Неверный список сайтов')
    const seen=new Set()
    for(const r of list){
      if(domain(r.host)!==r.host||seen.has(r.host)||typeof r.sub!=='boolean'||typeof r.on!=='boolean'||(r.id!==''&&!ids.has(r.id)))throw Error('Ошибка или повтор в списке сайтов')
      seen.add(r.host)
    }
    list.sort((a,b)=>b.host.length-a.host.length)
  }
  return c
}
export function match(list,h){
  return list.find(r=>r.on&&(h===r.host||h==='www.'+r.host||r.sub&&h.endsWith('.'+r.host)))
}
export function route(c,h){
  if(!h||/^(localhost|.*\.localhost|127\.\d+\.\d+\.\d+|169\.254\.\d+\.\d+|\[::1\])$/.test(h))return ''
  if(c.mode==='all')return match(c.except,h)?'':c.active
  const r=c.mode==='sites'&&match(c.sites,h)
  return r?r.id||c.active:''
}
export function ruleHost(c,h){
  const list=c.mode==='all'?c.except:c.sites
  return list.some(r=>r.host===h)?h:h.replace(/^www\.(?=[^.]+\.)/,'')
}
export function toggle(c,h,sub=true,id=''){
  if(c.mode!=='all')c.mode='sites'
  const list=c.mode==='all'?c.except:c.sites
  const r=match(list,h)
  if(r){
    if(r.host!==h)throw Error('Действует правило '+r.host+'. Измените его в настройках.')
    r.on=false
  }else{
    const old=list.find(x=>x.host===h)
    if(old)old.on=true
    else list.push({host:h,sub,id:c.mode==='all'?'':id,on:true})
  }
}
export function pac(c,probe){
  const cfg=JSON.stringify(c).replace(/[^\x00-\x7f]/g,ch=>"\\u"+ch.charCodeAt(0).toString(16).padStart(4,"0"))
  return 'var c='+cfg+';\n'+match+'\n'+route+'\nfunction FindProxyForURL(url,host){host=host.toLowerCase().replace(/\\.$/,"");var id=route(c,host);'+
    (probe?'if(host==="api.ipify.org" && Date.now()<'+(Date.now()+12000)+')id='+JSON.stringify(probe)+';':'')+
    'if(!id)return "DIRECT";for(var i=0;i<c.servers.length;i++){var s=c.servers[i];if(s.id===id)return s.type+" "+s.host+":"+s.port;}return "PROXY 127.0.0.1:1";}'
}
