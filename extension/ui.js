import {parseProxyUrl} from './proxy-url.js'
import {endpoint} from './auth.js'
const edits=new Map()
let savedAuth=[]
async function loadAuth(){
  const {auth=[]}=await chrome.storage.local.get('auth')
  savedAuth=auth.map(({id,username})=>({id,username}))
  edits.clear()
}
function authFields(s){
  const box=node('details')
  const saved=savedAuth.find(x=>x.id===s.id)
  const draft=edits.get(s.id)
  box.hidden=s.type==='SOCKS5'&&!saved&&!draft
  const summary=node('summary','Авторизация'+(draft?.remove?' · будет удалена':saved?' · сохранена':' · необязательно'))
  const fields=node('div')
  fields.className='row'
  const edit=()=>{
    edits.set(s.id,{id:s.id,key:endpoint(s),username:user.value,password:pass.value})
    summary.textContent='Авторизация · изменена'
  }
  const user=input('text',draft?.username??(draft?.remove?'':saved?.username??''),'Логин',edit)
  const pass=input('password',draft?.password??'',saved&&!draft?'Сохранён · введите для замены':'Пароль',edit)
  user.autocomplete='off'
  pass.autocomplete='new-password'
  fields.append(user,pass,button('Убрать авторизацию',()=>{
    edits.set(s.id,{id:s.id,remove:true})
    user.value=pass.value=''
    summary.textContent='Авторизация · будет удалена'
  }))
  box.append(summary,fields)
  box.open=!base.servers.some(x=>x.id===s.id)||!!draft&&!draft.remove
  return box
}
import {removeServer,validate,domain,route,match,toggle,ruleHost} from './rules.js'
const $=id=>document.getElementById(id)
function report(msg,err=false){
  const out=document.querySelector('output')
  out.textContent=msg
  out.classList.toggle('error',err)
}
async function call(action,args={}){
  const r=await chrome.runtime.sendMessage({action,...args})
  if(r.error)throw Error(r.error)
  return r.data
}
function run(fn){
  return async()=>{
    document.body.inert=true
    report('')
    try{await fn()}catch(e){report(e.message,true)}
    finally{document.body.inert=false}
  }
}
let c,base,tab,page='',h=''
function set(data){c=data;base=structuredClone(data)}
function choices(el,id,common=false){
  el.replaceChildren()
  if(common)el.add(new Option('Активный прокси',''))
  for(const s of c.servers)el.add(new Option(s.name,s.id))
  el.value=id
}
async function save(){
  set(await call('save',{config:validate(c),base,changes:[...edits.values()]}))
}
async function test(id){
  if(edits.size||JSON.stringify(c)!==JSON.stringify(base))throw Error('Сначала сохраните изменения')
  report('Проверяем выход в интернет…')
  const r=await call('check',{id})
  report(r.failed?'Нет ответа через прокси':r.ip+' · '+r.ms+' мс',!!r.failed)
}
function popup(){
  h=page&&ruleHost(c,page)
  $('mode').value=c.mode
  const empty=!c.servers.length
  $('empty').hidden=!empty
  $('selector').hidden=empty
  for(const opt of $('mode').options)if(['all','sites'].includes(opt.value))opt.disabled=empty
  choices($('active'),c.active)
  $('switch').disabled=c.servers.length<2||c.mode==='off'
  $('check').disabled=c.mode==='off'
  $('current').hidden=!h||!['sites','all'].includes(c.mode)
  if($('current').hidden)return
  if(/^(localhost|.*\.localhost|127\.\d+\.\d+\.\d+|169\.254\.\d+\.\d+)$/.test(h)){ $('current').hidden=true;return }
  $('host').textContent=h
  const all=c.mode==='all',r=match(all?c.except:c.sites,h),id=route(c,page)
  $('status').textContent=(id?'Через '+c.servers.find(s=>s.id===id).name:'Напрямую')+(r&&r.host!==h?' · правило '+r.host:'')
  $('specific').hidden=all
  choices($('pin'),r?.id||'',true)
  $('sub').checked=r?.sub??true
  $('subs').hidden=!!r&&r.host!==h
  $('toggle').textContent=r&&r.host!==h?'Изменить правило в настройках':id?'Открывать напрямую':'Открывать через прокси'
}
async function startPopup(){
  tab=(await chrome.tabs.query({active:true,currentWindow:true}))[0]
  if(/^https?:/.test(tab?.url))try{page=domain(tab.url)}catch{}
  popup()
  if(c.mode!=='off'&&(await chrome.proxy.settings.get({})).levelOfControl!=='controlled_by_this_extension')report('Прокси управляет другое расширение или политика Chrome. ProxyFlip сейчас не действует.',true)
  $('options').onclick=$('openSettings').onclick=()=>chrome.runtime.openOptionsPage()
  const reload=async()=>{
    popup()
    if(h&&(await chrome.tabs.get(tab.id)).url===tab.url)await chrome.tabs.reload(tab.id)
  }
  for(const k of ['mode','active'])$(k).onchange=run(async()=>{
    c[k]=$(k).value
    try{await save()}catch(e){set(base);popup();throw e}
    await reload()
  })
  $('check').onclick=run(()=>test(c.active))
  $('switch').onclick=run(async()=>{
    report('Ищем доступный прокси…')
    set(await call('switch'))
    report('Активный прокси — '+c.servers.find(s=>s.id===c.active).name)
    await reload()
  })
  $('toggle').onclick=run(async()=>{
    const r=match(c.mode==='all'?c.except:c.sites,h)
    if(r&&r.host!==h)return chrome.runtime.openOptionsPage()
    const old=(c.mode==='all'?c.except:c.sites).find(x=>x.host===h)
    if(old&&!old.on)Object.assign(old,{sub:$('sub').checked,id:c.mode==='all'?'':$('pin').value})
    toggle(c,h,$('sub').checked,$('pin').value)
    await save()
    await reload()
  })
  for(const k of ['pin','sub'])$(k).onchange=run(async()=>{
    const list=c.mode==='all'?c.except:c.sites
    let r=list.find(x=>x.host===h)
    if(!r?.on&&k==='sub')return
    if(!r){r={host:h};list.push(r)}
    Object.assign(r,{on:true,sub:$('sub').checked,id:c.mode==='all'?'':$('pin').value})
    await save()
    await reload()
  })
}
function node(tag,text=''){
  const el=document.createElement(tag)
  el.textContent=text
  return el
}
function button(text,fn){
  const b=node('button',text)
  b.onclick=run(fn)
  return b
}
function input(type,value,title,fn){
  const el=node('input')
  el.type=type
  el.title=title
  if(['radio','checkbox'].includes(type)){
    el.checked=value
    el.onchange=()=>fn(el.checked)
  }else{
    el.value=value
    el.placeholder=title
    el.oninput=()=>fn(el.value)
  }
  return el
}
function render(){
  $('auto').checked=c.auto
  $('servers').replaceChildren()
  $('auto').disabled=!c.servers.length
  if(!c.servers.length)$('servers').append(node('p','Список пуст. Добавьте первый прокси.'))
  for(const s of c.servers){
    const row=node('div')
    row.className='server'
    const radio=input('radio',s.id===c.active,'Активный прокси',()=>c.active=s.id)
    radio.name='active'
    const type=node('select')
    for(const t of ['SOCKS5','PROXY','HTTPS'])type.add(new Option(t==='PROXY'?'HTTP':t,t))
    type.value=s.type
    type.onchange=()=>{
      s.type=type.value
      row.querySelector('details').replaceWith(authFields(s))
    }
    const host=input('text',s.host,'Сервер',v=>{
      if(v.includes('://')||v.includes('@'))fillFromLink(v)
      else s.host=v.trim()
    })
    host.autocomplete='off'
    host.spellcheck=false
    host.onpaste=e=>{
      const text=e.clipboardData.getData('text/plain').trim()
      if(!text.includes(':')&&!text.includes('@'))return
      e.preventDefault()
      fillFromLink(text)
    }
    function fillFromLink(text){
      host.value=s.host
      try{
        const {server,auth}=parseProxyUrl(text,s.type)
        if(c.servers.some(x=>x!==s&&x.host===server.host&&x.port===server.port))throw Error('Этот адрес и порт уже есть в списке')
        const previous=edits.get(s.id)
        const hasAuth=previous?!previous.remove:savedAuth.some(x=>x.id===s.id)
        if(!auth&&hasAuth&&endpoint(server)!==endpoint(s))throw Error('Уберите прежнюю авторизацию или вставьте ссылку с новыми данными входа')
        if((!s.host&&/^Прокси [0-9]+$/.test(s.name))||s.name===s.host+':'+s.port)s.name=server.name
        Object.assign(s,{host:server.host,type:server.type,port:server.port})
        if(auth)edits.set(s.id,{id:s.id,key:endpoint(s),...auth})
        render()
        report('Поля заполнены. Нажмите «Сохранить».')
      }catch(e){report(e.message,true)}
    }
    row.append(radio,input('text',s.name,'Название',v=>{s.name=v;rules()}),type,
      host,input('number',s.port,'Порт',v=>s.port=Number(v)),
      button('Проверить',async()=>{await test(s.id);await health()}),button('Удалить',()=>{
        const pinned=c.sites.some(r=>r.id===s.id)
        removeServer(c,s.id)
        edits.delete(s.id)
        if(!c.servers.length)report('После сохранения Chrome будет открывать сайты напрямую. Правила сохранятся.')
        else if(pinned)report('После сохранения закреплённые сайты перейдут на активный прокси.')
        render()
      }))
    row.append(authFields(s))
    row.dataset.id=s.id
    $('servers').append(row)
  }
  health()
  rules()
}
async function health(){
  const {bad=[],good=[]}=await chrome.storage.session.get(['bad','good'])
  for(const row of document.querySelectorAll('.server')){
    const id=row.dataset.id
    row.classList.toggle('bad',bad.includes(id))
    row.classList.toggle('good',good.includes(id))
  }
}
function rules(){
  const key=$('list').value
  $('rules').replaceChildren()
  for(const r of c[key]){
    if(!r.host.includes($('search').value.toLowerCase()))continue
    const row=node('div')
    row.className='rule'
    row.append(node('b',r.host))
    if(key==='sites'){
      const sel=node('select')
      choices(sel,r.id,true)
      sel.onchange=()=>r.id=sel.value
      row.append(sel)
    }
    for(const [k,text] of [['sub','Поддомены'],['on','Вкл.']]){
      const label=node('label',text)
      label.prepend(input('checkbox',r[k],text,v=>r[k]=v))
      row.append(label)
    }
    row.append(button('Удалить',()=>{c[key]=c[key].filter(x=>x!==r);rules()}))
    $('rules').append(row)
  }
}
async function settings(){
  await loadAuth()
  render()
  $('auto').onchange=()=>c.auto=$('auto').checked
  $('list').onchange=$('search').oninput=rules
  $('addServer').onclick=()=>{
    const id=crypto.randomUUID()
    c.servers.push({id,name:'Прокси '+(c.servers.length+1),type:'PROXY',host:'',port:''})
    if(!c.active)c.active=id
    report('')
    render()
    $('servers').lastChild.querySelector('input[title=Сервер]').focus()
  }
  $('addSites').onclick=run(()=>{
    const list=c[$('list').value]
    const hosts=$('domains').value.split(/[\s,;]+/).filter(Boolean).map(domain)
    for(const host of hosts)if(!list.some(r=>r.host===host))list.push({host,sub:$('sub').checked,on:true,id:''})
    $('domains').value=$('search').value=''
    rules()
  })
  $('save').onclick=run(async()=>{
    await save()
    await loadAuth()
    render()
    report('Сохранено')
  })
  $('export').onclick=run(()=>{
    const a=node('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify(validate(c),null,2)],{type:'application/json'}))
    a.download='ProxyFlip.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  })
  $('import').onclick=()=>$('file').click()
  $('file').onchange=run(async()=>{
    const file=$('file').files[0]
    if(!file)return
    $('file').value=''
    const data=validate(JSON.parse(await file.text()))
    edits.clear()
    c={...data,mode:data.servers.length?c.mode:'direct'}
    render()
    report('Список заменён в форме. Проверьте адреса и сохраните.')
  })
  window.onbeforeunload=e=>{if(edits.size||JSON.stringify(base)!==JSON.stringify(c))e.preventDefault()}
}
run(async()=>{
  set(await call('read'))
  if($('mode'))await startPopup()
  else await settings()
})()
