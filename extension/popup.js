import {active,defaults,domain,endpoint,parseLine} from './model.js'
import {$,call,country,flag,node,resultOf} from './ui.js'

const kindNames={PROXY:'HTTP',HTTPS:'HTTPS',SOCKS5:'SOCKS5'}
const form=$('edit')
let config,problem,options,progress,checks={}
let screen='list',pasted='',kind='PROXY',editing=null,removed=null

const address=s=>s.host+':'+s.port
const isBusy=id=>!!progress?.ids.includes(id)
const capital=text=>text[0].toUpperCase()+text.slice(1)

function icon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.append(document.createElementNS(svg.namespaceURI,'use'))
  svg.firstChild.setAttribute('href','#i-'+name)
  return svg
}

function say(text=''){
  $('message').textContent=text
  $('message').hidden=!text
}

const run=fn=>async e=>{
  say()
  try{await fn(e)}catch(error){say(error.message)}
}

async function save(next,{changes=[],check=[]}={}){
  config=await call('save',{config:next,base:config,changes,check})
  removed=null
}

/* Шапка */
let fix=()=>{}
function drawBand(){
  const server=config.mode==='all'?active(config):null
  const result=server&&resultOf(server,checks),busy=server&&isBusy(server.id)
  const failed=result?.failed&&!busy
  let title='Без прокси',sub='Сайты видят ваш обычный IP',action=''
  if(problem){
    title=problem
    const other=problem.includes('расширением')
    sub=other?'Выключите его, чтобы выбирать':'Изменить его может администратор'
    action=other?'Открыть':''
    fix=()=>chrome.tabs.create({url:'chrome://extensions'})
  }else if(failed){
    title=capital(result.error??'проверка не прошла')
    sub=address(server)
    const login=/пароль/.test(title)
    action=login?'Исправить':'Повторить'
    fix=()=>login?openEditor(server):call('check',{ids:[server.id]})
  }else if(result?.success){
    title=result.country?country(result.country):server.name
    sub=result.ip+' · '+result.ms+' мс'
  }else if(server){
    title=server.name
    sub=busy?'Проверяем…':'Ещё не проверен'
  }
  $('band').className=problem||failed?'bad':server?'on':''
  $('title').textContent=title
  $('sub').textContent=sub
  $('mark').replaceChildren(problem||failed?icon('alert'):result?.country?node('span','flag',flag(result.country)):icon('globe'))
  $('band').hidden=screen!=='list'
  $('fix').textContent=action
  $('fix').hidden=!action
}

/* Список */
async function pick(server){
  if(problem)throw Error(problem)
  if(!server){
    if(config.mode==='all')await save({...config,mode:'off'})
  }else{
    const result=resultOf(server,checks)
    await save({...config,mode:'all',active:server.id},{check:result?.success&&!result.failed?[]:[server.id]})
  }
  draw()
}

function makeRow(server){
  const current=!problem&&(server?config.mode==='all'&&config.active===server.id:config.mode==='off')
  const result=server&&resultOf(server,checks),busy=server&&isBusy(server.id),failed=result?.failed&&!busy
  const row=node('div','row'+(current?server?failed?' bad':' on':' off':''))
  const button=node('button','pick')
  button.dataset.id=server?.id??''
  button.setAttribute('aria-pressed',String(current))
  button.onclick=run(()=>pick(server))
  const mark=node('span','badge')
  if(result?.country){
    mark.append(node('span','flag',flag(result.country)))
    mark.role='img'
    mark.ariaLabel=mark.title=country(result.country)
  }else{
    mark.append(server?node('span','unknown','?'):icon('globe'))
    mark.ariaHidden='true'
  }
  button.append(mark,node('span','name cut',server?.name??'Без прокси'))
  if(server){
    button.title=kindNames[server.type]+' '+address(server)
    const note=node('span','note'+(failed?' danger':busy?' spin':''),
      busy?'':failed?result.error??'ошибка':result?.success?result.ms+' мс':'не проверен')
    if(busy){note.role='img';note.ariaLabel='проверяем'}
    button.append(note)
  }
  row.append(button)
  if(server){
    const edit=node('button','edit icon')
    edit.append(icon('edit'))
    edit.title='Изменить'
    edit.ariaLabel='Изменить: '+server.name
    edit.onclick=run(()=>openEditor(server))
    row.append(edit)
  }
  return row
}

function matches(){
  const query=$('query').value.trim().toLowerCase()
  if(!query)return [null,...config.servers]
  return config.servers.filter(s=>{
    const code=resultOf(s,checks)?.country
    return [s.name,address(s),code,code&&country(code)].join(' ').toLowerCase().includes(query)
  })
}

function drawList(){
  const some=config.servers.length>0
  $('empty').hidden=some
  $('rows').hidden=!some
  $('check').hidden=!some
  $('check').querySelector('use').setAttribute('href',progress?'#i-stop':'#i-check')
  $('check').querySelector('span').textContent=progress?'Остановить, осталось '+progress.left.length:'Проверить все'
  $('removed').hidden=!removed
  const focused=document.activeElement?.dataset?.id,top=$('rows').scrollTop
  const found=matches()
  $('rows').replaceChildren(...found.map(makeRow))
  if(!found.length){
    const empty=node('p','nothing',proxies($('query').value).some(p=>p.server)?'Нажмите Enter, чтобы добавить':'Ничего не нашлось')
    $('rows').append(empty)
  }
  $('rows').scrollTop=top
  if(focused!==undefined)[...document.querySelectorAll('.pick')].find(b=>b.dataset.id===focused)?.focus()
}

/* Вставка */
function proxies(text){
  const taken=new Set(config.servers.map(address))
  return text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{
    try{
      const server=parseLine(line,kind)
      if(taken.has(address(server)))throw Error('уже есть')
      taken.add(address(server))
      return {line,server}
    }catch(error){
      // В строке может быть пароль: показываем только начало.
      return {line:line.replace(/^\w+:\/\//,'').split('@').pop().split(':').slice(0,2).join(':'),error:error.message}
    }
  })
}

function drawPaste(){
  const all=proxies(pasted),good=all.filter(p=>p.server)
  $('found').textContent=good.length===all.length?'Всё распознано':'Распознано '+good.length+' из '+all.length
  $('parsed').replaceChildren(...all.map(({line,server,error})=>{
    const row=node('div','parsed'+(error?' danger':''))
    row.append(node('span','name cut',server?address(server):line),
      node('span','note'+(error?' danger':''),error??kindNames[server.type]+(server.username?', с паролем':'')))
    return row
  }))
  $('pasteType').hidden=!pasted.split(/\r?\n/).some(line=>line.trim()&&!line.includes('://'))
  $('add').textContent=good.length>1?'Добавить '+good.length:'Добавить'
  $('add').disabled=!good.length
}

function openPaste(text){
  pasted=text
  show('paste')
}

async function addPasted(){
  const added=proxies(pasted).filter(p=>p.server).map(({server:{username,password,...s}})=>
    ({server:{...s,id:crypto.randomUUID(),name:address(s)},username,password}))
  const servers=[...added.map(a=>a.server),...config.servers]
  await save({...config,servers,active:config.active||servers[0].id},{
    changes:added.filter(a=>a.username).map(a=>({id:a.server.id,key:endpoint(a.server),username:a.username,password:a.password})),
    check:options.probe?added.map(a=>a.server.id):[]
  })
  $('query').value=''
  show('list')
}

/* Изменение */
const fields=['host','port','username','password','name']

async function openEditor(server,values){
  editing=server?.id??null
  const login=server&&!values?await call('login',{id:server.id}):null
  const source=values??{...server,...login}
  for(const key of fields)form.elements[key].value=source[key]??''
  if(!values&&server?.name===address(server??{}))form.elements.name.value=''
  kind=source.type??'PROXY'
  show('edit')
  form.elements[login||!server?'host':'name'].focus()
}

function drawEdit(){
  $('heading').textContent=editing?'Изменить':'Новый прокси'
  $('remove').hidden=!editing
  $('socks').hidden=kind!=='SOCKS5'
  for(const row of form.querySelectorAll('[data-login]'))row.hidden=kind==='SOCKS5'
  $('save').disabled=!form.elements.host.value.trim()||!form.elements.port.value.trim()
}

async function submit(){
  const get=key=>form.elements[key].value.trim()
  const server={id:editing??crypto.randomUUID(),type:kind,host:domain(get('host')),port:Number(get('port'))}
  server.name=get('name')||address(server)
  const username=kind==='SOCKS5'?'':get('username'),password=kind==='SOCKS5'?'':form.elements.password.value
  if(!username!==!password)throw Error('Введите и логин, и пароль')
  if(config.servers.some(s=>s.id!==server.id&&address(s)===address(server)))throw Error('Такой адрес и порт уже есть в списке')
  const known=config.servers.some(s=>s.id===server.id)
  const servers=known?config.servers.map(s=>s.id===server.id?server:s):[server,...config.servers]
  await save({...config,servers,active:config.active||server.id},{
    changes:[username?{id:server.id,key:endpoint(server),username,password}:{id:server.id,remove:true}],
    check:options.probe||config.mode==='all'&&config.active===server.id?[server.id]:[]
  })
  show('list')
}

async function remove(){
  const id=editing,before=config,login=await call('login',{id}),result=checks['check:'+id]
  const servers=config.servers.filter(s=>s.id!==id),was=config.active===id
  await save({mode:was?'off':config.mode,active:was?servers[0]?.id??'':config.active,servers})
  removed={config:before,id,login,result}
  show('list')
}

async function undo(){
  const {config:before,id,login,result}=removed
  const server=before.servers.find(s=>s.id===id)
  await save(before,{changes:login?[{id,key:endpoint(server),...login}]:[]})
  if(result)await chrome.storage.local.set({['check:'+id]:result})
  draw()
}

/* Экраны */
// Меню закрывается при любом нажатии мимо него, поэтому недописанное хранится до конца сеанса.
function keepDraft(){
  const draft=screen==='paste'?{screen,pasted,kind}:
    screen==='edit'?{screen,editing,values:{...Object.fromEntries(fields.map(k=>[k,form.elements[k].value])),type:kind}}:null
  return draft?chrome.storage.session.set({draft}):chrome.storage.session.remove('draft')
}

function show(next){
  screen=next
  for(const id of ['list','paste','edit'])$(id).hidden=id!==next
  $('menu').hidden=next!=='list'
  draw()
  keepDraft()
  if(next==='list')$('query').focus()
}

function draw(){
  drawBand()
  if(screen==='list')drawList()
  else if(screen==='paste')drawPaste()
  else drawEdit()
  for(const button of document.querySelectorAll('[data-kind]'))button.setAttribute('aria-pressed',String(button.dataset.kind===kind))
}

for(const group of ['pasteKinds','editKinds'])for(const [value,name] of Object.entries(kindNames)){
  const button=node('button','',name)
  button.type='button'
  button.dataset.kind=value
  button.onclick=()=>{kind=value;draw();keepDraft()}
  $(group).append(button)
}

document.addEventListener('paste',e=>{
  const text=e.clipboardData.getData('text/plain')
  if(screen==='list'&&(/\n./.test(text.trim())||proxies(text).some(p=>p.server||p.error==='уже есть'))){
    e.preventDefault()
    say()
    openPaste(text)
  }else if(screen==='edit'&&e.target.name==='host'){
    try{
      const server=parseLine(text,kind)
      e.preventDefault()
      kind=server.type
      for(const key of ['host','port'])form.elements[key].value=server[key]
      if(server.username)for(const key of ['username','password'])form.elements[key].value=server[key]
      draw()
      keepDraft()
    }catch{}
  }
})

document.addEventListener('keydown',e=>{
  if(screen!=='list'||!['ArrowDown','ArrowUp'].includes(e.key))return
  const buttons=[...document.querySelectorAll('.pick')],i=buttons.indexOf(document.activeElement)
  const next=i+(e.key==='ArrowDown'?1:-1)
  e.preventDefault()
  if(next<0)$('query').focus()
  else buttons[Math.min(next,buttons.length-1)]?.focus()
})

$('query').oninput=()=>drawList()
$('query').onkeydown=e=>{
  if(e.key!=='Enter'||!$('query').value.trim())return
  const [first]=matches()
  if(first)run(()=>pick(first))()
  else if(proxies($('query').value).some(p=>p.server))openPaste($('query').value)
}
$('fix').onclick=run(()=>fix())
$('new').onclick=run(()=>openEditor())
$('check').onclick=run(()=>progress?call('stop'):call('check'))
$('settings').onclick=()=>chrome.runtime.openOptionsPage()
$('add').onclick=run(addPasted)
$('remove').onclick=run(remove)
$('undo').onclick=run(undo)
form.oninput=()=>{drawEdit();keepDraft()}
form.onsubmit=e=>{e.preventDefault();run(submit)()}
for(const button of document.querySelectorAll('[data-back]'))button.onclick=()=>{say();show('list')}

async function start(){
  const [state,local,session]=await Promise.all([call('read'),chrome.storage.local.get(null),chrome.storage.session.get(['progress','draft'])])
  ;({config,problem}=state)
  options={...defaults,...local.options}
  checks=Object.fromEntries(Object.entries(local).filter(([key])=>key.startsWith('check:')))
  progress=session.progress
  const draft=session.draft
  if(draft?.screen==='paste'){kind=draft.kind;openPaste(draft.pasted)}
  else if(draft?.screen==='edit'&&(!draft.editing||config.servers.some(s=>s.id===draft.editing)))
    await openEditor(config.servers.find(s=>s.id===draft.editing),draft.values)
  else show('list')

  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='session'&&changes.progress)progress=changes.progress.newValue
    else if(area==='local'){
      for(const [key,{newValue}] of Object.entries(changes)){
        if(key==='config'&&newValue)config=newValue
        if(!key.startsWith('check:'))continue
        if(newValue)checks[key]=newValue
        else delete checks[key]
      }
    }else return
    if(screen==='list')draw()
    else drawBand()
  })
  chrome.proxy.settings.onChange.addListener(async()=>{
    problem=(await call('read')).problem
    draw()
  })

  // Старому ответу верить нельзя: шапка должна показывать, работает ли прокси сейчас.
  const server=config.mode==='all'&&!problem&&!progress&&active(config)
  if(server&&!(Date.now()-resultOf(server,checks)?.checked<300000))await call('check',{ids:[server.id]})
}
run(start)()
