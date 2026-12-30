const looks={off:['#6b7078','#ffffff'],on:['#0e7a54','#ffffff'],bad:['#c0362c','#ffffff']}

function draw(size,look,text){
  const canvas=new OffscreenCanvas(size,size),c=canvas.getContext('2d')
  const [back,ink]=looks[look]
  c.fillStyle=back
  c.beginPath()
  c.roundRect(0,0,size,size,size*.22)
  c.fill()
  c.fillStyle=ink
  if(!text)c.fillRect(size*.25,size*.44,size*.5,Math.max(2,size*.13))
  else{
    c.font='700 '+Math.round(size*.62)+'px "Golos Text",Arial,"Noto Sans",sans-serif'
    c.textAlign='center'
    const m=c.measureText(text)
    c.fillText(text,size/2,(size+m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2,size*.92)
  }
  return c.getImageData(0,0,size,size)
}

export function setIcon(look,text,title){
  const imageData=Object.fromEntries([16,24,32,48].map(size=>[size,draw(size,look,text)]))
  return Promise.all([chrome.action.setIcon({imageData}),chrome.action.setTitle({title}),chrome.action.setBadgeText({text:''})])
}
