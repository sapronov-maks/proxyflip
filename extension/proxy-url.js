import {domain} from './rules.js'

export function parseProxyUrl(input,selectedType='PROXY'){
  const parts=/^(?:(https?|socks5):\/\/)?([^\s/?#\\]+)\/?$/i.exec(input.trim())
  if(!parts)throw Error('Введите ссылку HTTP, HTTPS или SOCKS5 с адресом и портом')
  const protocol=parts[1]?.toUpperCase()??selectedType
  const type=protocol==='HTTP'?'PROXY':protocol
  const authority=parts[2]
  const at=authority.lastIndexOf('@')
  const address=/^([^:%@]+):(\d{1,5})$/.exec(authority.slice(at+1))
  if(!address||+address[2]<1||+address[2]>65535)throw Error('Укажите хост и порт от 1 до 65535')
  const host=domain(address[1]),port=Number(address[2])
  const server={type,host,port,name:host+':'+port}
  if(at<0)return {server}
  if(type==='SOCKS5')throw Error('Для SOCKS5 Chrome поддерживает только подключение без логина и пароля')
  const credentials=authority.slice(0,at)
  const colon=credentials.indexOf(':')
  if(colon<1||colon===credentials.length-1)throw Error('Перед @ укажите и логин, и пароль через двоеточие')
  let username,password
  try{
    username=decodeURIComponent(credentials.slice(0,colon))
    password=decodeURIComponent(credentials.slice(colon+1))
  }catch{throw Error('Проверьте кодирование логина и пароля. Для знака % используйте %25')}
  if(!username.trim()||/[\x00-\x1f\x7f]/.test(username+password))throw Error('Недопустимые символы в логине или пароле')
  return {server,auth:{username,password}}
}
