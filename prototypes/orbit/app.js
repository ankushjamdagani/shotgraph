const $ = id => document.getElementById(id)
const icon = name => icons[name]
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon))
const photo = n => '<img draggable="false" alt="" src="frames/'+n+'.jpg">'
const star = '<i class="star">'+icon('Star')+'</i>'
const film = [
 ['Idea','Lightbulb',['Varanasi',1,'A photographer chasing the perfect sunrise loses his camera to a monkey with an eye for composition.']],
 ['Treatment','Palette',['Golden hour',5,'Warm light, painted textures and playful physical comedy.'],['Street life',6,'Follow the chase at street level through the narrow lanes of Varanasi.']],
 ['Story','BookOpen',['The chase',4,'A stolen camera leads our photographer from a quiet courtyard to a rooftop truce.'],['The portrait',2,'The photographer becomes the subject of a very unexpected portrait.'],['The trade',9,'A banana becomes a bargaining chip in a rooftop negotiation.']],
 ['Script','FileText',['Silent chase',12,'A wordless comedy told through exchanged glances and one very long leap.'],['Double act',3,'A meditating stranger joins the chase and offers some questionable advice.']],
 ['Scenes','Clapperboard',['The alley',7,'Marigolds burst into the air as the photographer races through the market, one turn behind the monkey.',6,11],['Rooftops',8,'Above the city, the monkey stops to consider an offer.',9,10],['The return',13,'A reunion with the camera reveals a surprising final frame.',14,15],['First light',1,'The photographer waits for the sun to clear the river.',2,3],['The theft',5,'A monkey reaches for the camera beneath the temple bell.',4,12]]
]
function workspace(data){
 const rings=data.map(([name,symbol,...items],r)=>({
   name,symbol,angle:0,active:0,items:items.map(([title,first,desc,...more],i)=>({
     title,desc,r,i,frames:[first,...more],preferred:0,offset:i*360/items.length
   }))
 }))
 return {rings,selected:rings.at(-1).items[0]}
}
const project=workspace(film)
let view=project, preview=0, step, cx,cy,animation,drag
function sceneView(scene){
 const [a,b,c]=scene.frames
 return scene.inner??=workspace([
  ['Scene','Clapperboard',[scene.title,scene.frames[scene.preferred],scene.desc]],
  ['Previs','ScanLine',['Tracking',a,'Track the movement through the frame.'],['Locked off',b,'Hold the camera steady and let the action cross the frame.']],
  ['Shots','Film',['Wide',b,'Establish the geography of the scene.'],['Detail',c,'Cut in for the reaction.'],['Action',a,'Follow the central action.']],
  ['Outputs','Layers',['Keyframe',a,'Choose the reference frame for this shot.',b,c],['Sketch',b,'Compare blocking options.',c,a],['Take',c,'Choose a take for the cut using these still previews.',a,b]]
 ])
}
function all(){return view.rings.flatMap(r=>r.items)}
function active(n){return view.rings[n.r].active===n.i}
function point(n){
 const t=(view.rings[n.r].angle+n.offset)*Math.PI/180
 return [cx+step*n.r*Math.sin(t),cy-step*n.r*Math.cos(t)]
}
function place(){
 const box=$('field'),rows=view.rings
 cx=box.clientWidth/2;cy=box.clientHeight/2
 step=Math.min(cx/(rows.length-.22),cy/(rows.length-.45))
 const w=Math.min(120,step*1.48),h=Math.min(68,step*.76)
 box.style.cssText='--w:'+w+'px;--h:'+h+'px;--diam:'+Math.min(80,step*.96)+'px'
 // Reduce only the cards that would overlap as adjacent rings rotate.
 const positions=all().map(n=>({n,xy:point(n)}))
 for(const {n,xy:[x,y]} of positions){
   let scale=1
   for(const other of positions){
     if(other.n===n)continue
     const [ox,oy]=other.xy
     const pad=step<50?4:8
     const dx=Math.abs(x-ox)/(w+pad)
     const dy=Math.abs(y-oy)/(h+pad)
     scale=Math.min(scale,Math.max(dx,dy))
   }
   n.el.style.transform='translate(-50%,-50%) scale('+scale+')' 
   n.el.style.left=x+'px';n.el.style.top=y+'px'
 }
 $('path').setAttribute('points',rows.map(r=>point(r.items[r.active]).join(',')).join(' '))
 document.querySelectorAll('[data-ring]').forEach(c=>{
  c.setAttribute('cx',cx);c.setAttribute('cy',cy);c.setAttribute('r',step*c.dataset.ring)
 })
}
function rotate(target){
 cancelAnimationFrame(animation)
 const from=view.rings.map(r=>r.angle)
 const delta=target.map((v,i)=>((v-from[i])%360+540)%360-180)
 const start=performance.now()
 function tick(now){
  const t=matchMedia('(prefers-reduced-motion: reduce)').matches?1:Math.min(1,(now-start)/480)
  view.rings.forEach((r,i)=>r.angle=from[i]+delta[i]*(1-(1-t)**3))
  place()
  if(t<1)animation=requestAnimationFrame(tick)
 }
 animation=requestAnimationFrame(tick)
}
function align(){rotate(view.rings.map(r=>-r.items[r.active].offset))}
function select(n){
 view.selected=n;preview=n.preferred
 if(n.r){
  view.rings[n.r].active=n.i
  align()
 }
 render()
}
function enter(n){
 cancelAnimationFrame(animation)
 view=sceneView(n)
 view.rings[0].items[0].frames[0]=n.frames[n.preferred]
 preview=view.selected.preferred
 render()
}
function back(){
 cancelAnimationFrame(animation)
 view=project;preview=view.selected.preferred;render()
}
function render(){
 $('crumb').textContent=view===project?'Film overview':project.selected.title
 $('focusMode').innerHTML=icon(document.body.classList.contains('wide')?'Minimize2':'Maximize2')
 $('stages').innerHTML=view.rings.map((r,i)=>'<button class="'+(i===view.selected.r?'current':'')+'">'+icon(r.symbol)+r.name+'</button>').join('')
 Array.from($('stages').children).forEach((b,i)=>b.onclick=()=>select(view.rings[i].items[view.rings[i].active]))
 $('paths').innerHTML=view.rings.slice(1).map((_,i)=>'<circle class="hit" data-ring="'+(i+1)+'"/><circle class="ring" data-ring="'+(i+1)+'"/>').join('')+'<polyline id="path" fill="none" stroke="#ffb96d" stroke-width="2" pointer-events="none"/>'
 $('nodes').replaceChildren()
 for(const n of all()){
  const stack=n.frames.length>1
  const el=n.el=document.createElement('div')
  el.className=[stack?'stack':'',n.r?'':'core',active(n)?'active':'',n===view.selected?'selected':''].join(' ')
  el.innerHTML='<button class="tile" title="'+n.title+'">'+(n.r?photo(n.frames[n.preferred])+'<span>'+n.title+'</span>':icon(view.rings[0].symbol)+view.rings[0].name)+'</button>'+(stack?'<button class="count" aria-label="Versions of '+n.title+'">'+icon('Layers')+n.frames.length+'</button>':'')
  el.firstChild.onclick=()=>select(n)
  if(stack)el.lastChild.onclick=()=>{select(n);deck()}
  $('nodes').append(el)
 }
 place();inspect()
}
function inspect(){
 const n=view.selected,ring=view.rings[n.r],stack=n.frames.length>1
 $('panel').innerHTML='<div class="row muted">'+(view===project?ring.name:'<button id="back">'+icon('ArrowLeft')+' Film overview</button>')+'<small class="gold">● Active</small></div><h2>'+n.title+'</h2><div class="heroWrap">'+photo(n.frames[preview])+'</div><p>'+n.desc+'</p>'+
 (stack?'<hr><div class="row">Versions ('+n.frames.length+')<button class="gold" id="deck">'+icon('Layers')+' View deck</button></div><div class="strip">'+cards(n)+'</div>'+preference(n):'')+
 (n.r===4?'<button class="primary" id="enter">Open scene '+icon('ArrowRight')+'</button>':'')+
 (ring.items.length>1?'<hr><div class="row"><button id="prev" aria-label="Previous">'+icon('ArrowLeft')+'</button><small>'+ring.name+' · '+(n.i+1)+' of '+ring.items.length+'</small><button id="next" aria-label="Next">'+icon('ArrowRight')+'</button></div>':'')
 document.querySelector('.heroWrap img').className='hero'
 if($('enter'))$('enter').onclick=()=>enter(n)
 if($('back'))$('back').onclick=back
 if(stack){
  $('deck').onclick=deck
  bindCards($('panel'),inspect)
 }
 if($('prev'))for(const [id,d] of [['prev',-1],['next',1]])$(id).onclick=()=>select(ring.items[(n.i+d+ring.items.length)%ring.items.length])
}
function cards(n){
 return n.frames.map((f,i)=>'<button data-index="'+i+'" class="'+(i===preview?'chosen':'')+'" style="--n:'+(i-1)+';--lift:'+Math.abs(i-1)+'">'+photo(f)+'<span>V'+(i+1)+'</span>'+(i===n.preferred?star:'')+'</button>').join('')
}
function preference(n){
 return preview===n.preferred?'<small class="gold">★ V'+(preview+1)+' is preferred</small>':'<button class="secondary prefer">'+icon('Star')+' Make V'+(preview+1)+' preferred</button>'
}
function bindCards(root,refresh){
 root.querySelectorAll('[data-index]').forEach(b=>b.onclick=()=>{preview=Number(b.dataset.index);refresh()})
 const prefer=root.querySelector('.prefer')
 if(prefer)prefer.onclick=()=>{view.selected.preferred=preview;render();if($('modal').open)deck()}
}
function show(title,content){
 const m=$('modal')
 m.innerHTML='<div class="row"><b>'+title+'</b><button id="close" aria-label="Close">'+icon('X')+'</button></div>'+content
 $('close').onclick=()=>m.close()
 if(!m.open)m.showModal()
}
function deck(){
 const n=view.selected
 show(n.title+' · Versions','<div class="fan">'+cards(n)+'</div>'+photo(n.frames[preview])+'<div style="margin-top:14px">'+preference(n)+'</div>')
 const hero=document.querySelector('#modal > img')
 hero.className='hero'
 document.querySelectorAll('.fan button').forEach((b,i)=>{
  b.onmouseenter=()=>hero.src='frames/'+n.frames[i]+'.jpg'
  b.onmouseleave=()=>hero.src='frames/'+n.frames[preview]+'.jpg'
 })
 bindCards($('modal'),deck)
}
$('modal').onclose=()=>{preview=view.selected.preferred;inspect()}
$('help').onclick=()=>show('Using Orbit','<p>Drag a ring between cards to rotate it. Align path brings the active cards to the top. Reset restores their original positions.</p><p>Select a card to activate that option on its ring. Use the stage names to inspect the active path.</p><p>Click a stack count to fan out versions. Hover to preview, then click a card and choose Make preferred.</p><p>Open a scene from the inspector. Escape returns to the film. This sample resets on reload.</p>')
$('home').onclick=back
$('align').onclick=align
$('reset').onclick=()=>rotate(view.rings.map(()=>0))
$('focusMode').onclick=()=>{document.body.classList.toggle('wide');render()}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('modal').open)back()})
const field=$('field')
function angle(e){
 const rect=field.getBoundingClientRect()
 return Math.atan2(e.clientY-rect.top-cy,e.clientX-rect.left-cx)*180/Math.PI
}
field.onpointerdown=e=>{
 if(!e.target.dataset.ring)return
 cancelAnimationFrame(animation)
 drag={ring:view.rings[e.target.dataset.ring],last:angle(e)}
 field.setPointerCapture(e.pointerId)
}
field.onpointermove=e=>{
 if(!drag)return
 const next=angle(e)
 drag.ring.angle+=next-drag.last;drag.last=next;place()
}
field.onlostpointercapture=()=>drag=null
render()
new ResizeObserver(place).observe(field)
