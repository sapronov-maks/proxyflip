import {active} from './model.js'

const settings=chrome.proxy.settings
const schemes={PROXY:'http',HTTPS:'https',SOCKS5:'socks5'}
const pacNames={http:'PROXY',https:'HTTPS',socks4:'SOCKS',socks5:'SOCKS5'}

export const pacRoute=s=>s.type+' '+s.host+':'+s.port

const problems={
  controlled_by_other_extensions:'Занято другим расширением',
  not_controllable:'Прокси задан политикой Chrome'
}

export async function controlProblem(){
  return problems[(await settings.get({})).levelOfControl]??''
}

async function set(value){
  const problem=await controlProblem()
  if(problem)throw Error(problem)
  await settings.set({scope:'regular',value})
  if((await settings.get({})).levelOfControl!=='controlled_by_this_extension')throw Error('Chrome не разрешил смену прокси')
}

export async function applyRoute(config){
  if(config.mode==='off')return settings.clear({scope:'regular'})
  const {type,host,port}=active(config)
  await set({mode:'fixed_servers',rules:{singleProxy:{scheme:schemes[type],host,port}}})
}

// Маршрут для всего, кроме проверки: тот же, что действует сейчас.
// Прокси из настроек системы прочитать нельзя, для режима system остаётся DIRECT.
async function currentRoute(config){
  if(config.mode==='all')return ()=>pacRoute(active(config))
  const {mode,rules}=(await settings.get({})).value
  if(mode!=='fixed_servers')return ()=>'DIRECT'
  const text=p=>p?pacNames[p.scheme??'http']+' '+p.host+':'+(p.port??(p.scheme==='https'?443:p.scheme?.startsWith('socks')?1080:80)):null
  const fallback=text(rules.singleProxy??rules.fallbackProxy)??'DIRECT'
  return scheme=>text(scheme==='https'?rules.proxyForHttps:rules.proxyForHttp)??fallback
}

export async function probeRoute(config){
  const route=await currentRoute(config)
  const http=JSON.stringify(route('http')),https=JSON.stringify(route('https'))
  return (hosts,until)=>set({mode:'pac_script',pacScript:{mandatory:true,data:
    'var probes='+JSON.stringify(hosts)+';function FindProxyForURL(url,host){'+
    'if(probes.hasOwnProperty(host)&&Date.now()<'+until+')return probes[host];'+
    'return url.substring(0,6)==="https:"||url.substring(0,4)==="wss:"?'+https+':'+http+';}'}})
}
