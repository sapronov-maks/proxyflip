import {endpoint} from './model.js'

export const $=id=>document.getElementById(id)

export async function call(action,args={}){
  const reply=await chrome.runtime.sendMessage({action,...args})
  if(reply.error)throw Error(reply.error)
  return reply.data
}

export function node(tag,className,text=''){
  const el=document.createElement(tag)
  el.className=className
  el.textContent=text
  return el
}

const names=new Intl.DisplayNames(['ru'],{type:'region'})
const short={US:'США',AE:'ОАЭ',GB:'Великобритания'}
export const country=code=>short[code]??names.of(code)
export const flag=code=>String.fromCodePoint(...[...code].map(c=>127397+c.charCodeAt()))

export const resultOf=(server,checks)=>{
  const result=checks['check:'+server.id]
  return result?.address===endpoint(server)?result:null
}
