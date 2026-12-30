import {defaults,initial,validate} from './model.js'
import {$,call} from './ui.js'

const run=fn=>async()=>{
  $('result').textContent=''
  try{$('result').textContent=await fn()??''}catch(error){$('result').textContent=error.message}
}

let options
async function draw(){
  options={...defaults,...(await chrome.storage.local.get('options')).options}
  for(const button of document.querySelectorAll('[data-option]')){
    const on=options[button.dataset.option]
    button.setAttribute('aria-checked',String(on))
  }
  const {config}=await call('read')
  $('export').disabled=$('clear').disabled=!config.servers.length
  const allowed=await chrome.extension.isAllowedIncognitoAccess()
  $('incognito').textContent=allowed?'Инкогнито разрешено':'Инкогнито не разрешено'
  $('incognitoText').textContent=allowed?'Прокси и пароли работают и в окнах инкогнито.':'Без разрешения Chrome сам спросит там пароль прокси.'
}

for(const button of document.querySelectorAll('[data-option]'))button.onclick=run(async()=>{
  const key=button.dataset.option
  await call('options',{options:{[key]:!options[key]}})
  await draw()
})

$('allow').onclick=()=>chrome.tabs.create({url:'chrome://extensions/?id='+chrome.runtime.id})

$('export').onclick=run(async()=>{
  const {config}=await call('read')
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([JSON.stringify(config,null,2)],{type:'application/json'}))
  link.download='ProxyFlip.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
})

$('import').onclick=()=>$('file').click()
$('file').onchange=run(async()=>{
  const [file]=$('file').files
  if(!file)return
  let data
  try{data=validate(JSON.parse(await file.text()))}catch{throw Error('Это не файл ProxyFlip или он повреждён')}
  finally{$('file').value=''}
  const {config}=await call('read')
  if(config.servers.length&&!confirm('Заменить список? Сейчас прокси: '+config.servers.length+', в файле: '+data.servers.length+'.'))return
  // Включённый прокси остаётся включённым, только если он есть и в файле.
  const same=config.mode==='all'&&data.servers.some(s=>s.id===config.active)
  await call('save',{base:config,config:{...data,mode:same?'all':'off',active:same?config.active:data.active}})
  await draw()
  return 'Загружено прокси: '+data.servers.length
})

$('clear').onclick=run(async()=>{
  const {config}=await call('read')
  if(!confirm('Удалить все прокси и пароли? Вернуть их будет нельзя.'))return
  await call('save',{base:config,config:initial})
  await draw()
  return 'Список очищен'
})

chrome.storage.onChanged.addListener((_,area)=>{if(area==='local')draw()})
window.addEventListener('focus',draw)
run(draw)()
