import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export function build({ THREE:T, kit:k, seed }) {
  const world=new T.Group(), rand=k.rng(seed), M=k.mat, pi=Math.PI, Q=pi/2
  const red=0xbd241e, ivory=0xfff0ce, blue=0x103c49, black=0x191e20, gold=0xffae30
  const alu=M.paint(0xb7b9ad,{metal:.48,rough:.31}), chrome=M.metal(0xd6d9d7)
  const enamel=M.paint(red,{wear:.32}), cream=M.paint(0xebe6cd,{wear:.23})
  const tar=M.asphalt({seed:15}), cement=M.concrete({seed:33}), rubber=M.rubber()
  const glow=M.emissive(0xffb74d,2), neon=M.emissive(0xff4325,2)
  const mat=m=>typeof m==='number'?M.paint(m):m
  function add(p,obj,x=0,y=0,z=0,ry=0,id){
    p.add(k.place(obj,{x,y,z,ry,id}))
    return obj
  }
  const group=(p,id,x,y,z,r)=>add(p,new T.Group(),x,y,z,r,id)
  const b=(p,m,x,y,z,w,h,d,v=0)=>add(p,k.box(w,h,d,mat(m),{bevel:v}),x,y,z)
  function cyl(p,m,x,y,z,r,h,axis='y',n=24){
    const a=add(p,new T.Mesh(new T.CylinderGeometry(r,r,h,n),mat(m)),x,y,z)
    if(axis==='z')a.rotation.x=Q
    if(axis==='x')a.rotation.z=Q
    return a
  }
  const pipe=(p,m,r,points,n=24)=>add(p,k.tube(points,r,mat(m),{segments:n}))
  const shape=(p,m,x,y,z,points,d=.01)=>add(p,k.extrude(points,d,mat(m),{bevel:0}),x,y,z)
  const label=(p,str,x,y,z,w,h,bg=blue,fg=ivory,lit=.25,border=false,d=.012)=>
    add(p,k.sign(str,{w,h,bg,fg,lit,border,depth:d}),x,y,z+d/2)
  function print(p,x,y,z,w,h,draw,lit=.3,W=1024,H=512){
    const c=document.createElement('canvas')
    c.width=W;c.height=H
    draw(c.getContext('2d'),W,H)
    const map=new T.CanvasTexture(c)
    map.colorSpace=T.SRGBColorSpace;map.anisotropy=8
    return add(p,new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshStandardMaterial({
      map,emissiveMap:map,emissive:0xffffff,emissiveIntensity:lit,roughness:.48
    })),x,y,z)
  }
  function type(c,s,x,y,size,color,width,font='bold Arial'){
    c.fillStyle=color;c.textAlign='center';c.textBaseline='middle'
    c.font=font.replace(' ',' '+size+'px ')
    c.fillText(s,x,y,width)
  }
  // Feathered contact patches keep the small objects grounded under area lights.
  const shadowCanvas=document.createElement('canvas')
  shadowCanvas.width=shadowCanvas.height=128
  const sc=shadowCanvas.getContext('2d'),fade=sc.createRadialGradient(64,64,0,64,64,64)
  fade.addColorStop(0,'#000000aa');fade.addColorStop(.6,'#00000062');fade.addColorStop(1,'#00000000')
  sc.fillStyle=fade;sc.fillRect(0,0,128,128)
  const shade=new T.MeshBasicMaterial({map:new T.CanvasTexture(shadowCanvas),transparent:true,depthWrite:false})
  function contact(p,x,z,w,d,y=.004){
    add(p,new T.Mesh(new T.PlaneGeometry(w,d),shade),x,y,z).rotation.x=-Q
  }
  // Contact masks use black RGB with a smooth opacity falloff in metres.
  // The fade width stays constant even along a long wall or kerb.
  const masks=new Map()
  function foot(p,x,z,w,d,y=.006){
    const W=w*.65,D=d*.65,fall=Math.min(.29,D*.27)
    const key=[W,D].join(',')
    if(!masks.has(key)){
      const c=document.createElement('canvas')
      c.width=Math.min(768,Math.ceil((W+2*fall)*104))
      c.height=Math.ceil((D+2*fall)*104)
      const pen=c.getContext('2d'),pixels=pen.createImageData(c.width,c.height)
      for(let j=0;j<c.height;j++)for(let i=0;i<c.width;i++){
        const u=Math.abs((i+.5)/c.width-.5)*(W+2*fall)-W*.5
        const v=Math.abs((j+.5)/c.height-.5)*(D+2*fall)-D*.5
        const r=Math.hypot(Math.max(0,u+.045),Math.max(0,v+.045))-.045
        const alpha=Math.max(0,1-Math.max(r,0)/fall)
        pixels.data[4*(i+j*c.width)+3]=Math.round(139*alpha*alpha)
      }
      pen.putImageData(pixels,0,0)
      masks.set(key,new T.MeshBasicMaterial({color:0,map:new T.CanvasTexture(c),transparent:true,depthWrite:false,toneMapped:false}))
    }
    add(p,new T.Mesh(new T.PlaneGeometry(W+2*fall,D+2*fall),masks.get(key)),x,y,z).rotation.x=-Q
  }
  // Distant roofline and strip lights reflected in the window, indexed by view direction.
  const reflection=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`
      varying vec3 wp;
      void main(){
        wp=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
      }`,
    fragmentShader:`
      varying vec3 wp;
      void main(){
        vec3 r=reflect(normalize(wp-cameraPosition),vec3(1.,0.,0.));
        float u=atan(r.z,r.x);
        float roof=.15+.045*floor(2.+2.*sin(floor(u*4.)*3.1));
        float sky=smoothstep(roof-.01,roof+.01,r.y);
        float road=1.-smoothstep(-.11,-.06,r.y);
        float line=1.-smoothstep(.007,.015,abs(r.y-.31+.06*cos(u*4.)));
        float panes=step(.6,fract(u*27.))*step(.53,fract(r.y*11.))*step(.0,r.y)*step(r.y,roof);
        vec3 col=mix(vec3(.08,.16,.19),vec3(.47,.64,.69),sky+road*.36);
        col+=vec3(.52,.37,.18)*panes+vec3(.64,.81,.77)*line;
        gl_FragColor=vec4(col,.095+.16*pow(1.-abs(r.x),2.)+.10*line);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  function pane(p,x,y,z,w,h){
    add(p,k.panel(w,h,M.glass({opacity:.095})),x,y,z)
    add(p,k.panel(w,h,reflection),x,y,z+.0015)
    for(const j of [-1,1])b(p,rubber,x+j*(w/2-.006),y,z+.006,.012,h,.013)
    b(p,alu,x,y-h/2+.009,z+.008,w,.018,.021)
  }
  function litter(p,x,z,r){
    const a=group(p,null,x,0,z,r)
    add(a,k.bin())
    foot(a,0,0,.91,.87)
    for(const y of [.05,.714])b(a,alu,0,y,0,.536,.024,.536,.006)
    for(const j of [-1,1]){
      const f=group(a,null,0,0,0,j<0?pi:0)
      label(f,'THANK YOU',0,.569,.261,.373,.099,ivory,blue,.2,true)
      for(let i=-3;i<=3;i++)b(f,0x23392f,i*.055,.284,.261,.012,.391,.011,.004)
      label(f,'PUSH',0,.821,.281,.186,.067,black,ivory)
    }
  }
  function packageStock(rack){
    const t=new T.Matrix4()
    for(const item of [...rack.children]){
      if(!item.isInstancedMesh||!item.instanceColor)continue
      const kind=item.geometry.type
      for(let i=0;i<item.count;i++){
        item.getMatrixAt(i,t)
        const e=t.elements,x=e[12],y=e[13],z=e[14],h=e[5]
        if(z<.04)continue
        const tone=[red,blue,0x2b652e,0xc36519,0x243361][i%5]
        if(kind==='LatheGeometry'){
          cyl(rack,gold,x,y+.219*h,z,.017,.015,'y',10)
          cyl(rack,ivory,x,y+.077*h,z,.033,.067*h,'y',10)
          cyl(rack,tone,x,y+.081*h,z,.034,.029*h,'y',10)
        }else if(kind==='BoxGeometry'){
          b(rack,ivory,x,y+.108*h,z+.028,.069,.047,.002)
          if(i%3===0){
            for(let m=-1;m<=1;m++)b(rack,tone,x+.016*m,y+.109*h,z+.03,.009,.027,.002).rotation.z=-.32
          }else if(i%3===1)cyl(rack,tone,x,y+.109*h,z+.031,.019,.004,'z',10)
          else b(rack,tone,x,y+.109*h,z+.03,.047,.022,.002).rotation.z=.21
          for(let l=0;l<3;l++)b(rack,ivory,x,y+(.031+l*.011)*h,z+.028,.053,.004,.002)
        }else{
          cyl(rack,alu,x,y+.12*h,z,.033,.006,'y',12)
          cyl(rack,tone,x,y+.06*h,z,.034,.023*h,'y',12)
        }
      }
    }
  }
  function brand(p,x,y,z,s){
    const a=group(p,null,x,y,z);a.scale.setScalar(s)
    cyl(a,alu,0,0,0,.51,.045,'z',48)
    cyl(a,cream,0,0,.025,.48,.02,'z',48)
    cyl(a,enamel,0,0,.04,.426,.015,'z',48)
    shape(a,ivory,0,0,.048,[[-.36,-.2],[-.16,.26],[0,.05],[.16,.26],[.36,-.2],[.18,-.2],[.11,-.04],[0,-.2],[-.11,-.04],[-.18,-.2]])
    for(let i=0;i<3;i++)for(const j of [-1,1])
      b(a,ivory,j*(.76-i*.05),.12-i*.11,0,.59-i*.1,.07,.04)
  }

  // Shop local +Z points east, local x runs from -5.3 at the yard to +4.2 at the street.
  function shop(){
    const p=group(world,'shop',0,0,1.2,Q), wall=M.stucco(0xd6ceb3)
    b(p,cement,-.55,.045,-3.5,9.5,.09,7)
    b(p,wall,-.55,1.55,-6.9,9.5,3.1,.2)
    for(const x of [-5.2,4.1]){
      b(p,wall,x,1.55,-3.4,.2,3.1,6.8)
      for(const y of [.35,.54,2.8])b(p,y===.54?gold:red,x+(x<0?-.103:.103),y,-3.4,.01,y===.54?.045:.27,6.8)
    }
    b(p,cream,-.55,3.1,-3.5,9.66,.2,7.12)
    b(p,tar,-.55,3.21,-3.5,9.5,.02,7)
    for(let i=0;i<15;i++)b(p,alu,-5+i*.63,3.23,-3.5,.025,.022,7)
    b(p,alu,-.55,3.12,-7.09,9.7,.15,.1)
    pipe(p,alu,.05,[[-4.95,3.11,-7.1],[-4.95,2.9,-7.1],[-4.95,.26,-7.1],[-4.95,.14,-7.35]])
    vent(p,-3,3.22,-4)
    const panes=[-5.1,-3.56,-2.04,-.54,.54,2.25,4]
    for(const x of panes){
      b(p,alu,x,1.34,0,.077,2.5,.115,.006)
      b(p,black,x,1.34,.059,.014,2.49,.004)
    }
    for(let i=0;i<6;i++){
      const w=panes[i+1]-panes[i]-.078,x=panes[i]+w/2+.039
      if(i!==3){
        b(p,blue,x,.214,-.039,w,.25,.16)
        b(p,alu,x,.365,0,w,.055,.12)
        pane(p,x,1.301,0,w,1.817)
      }
      b(p,alu,x,2.235,0,w,.05,.12)
      add(p,k.panel(w,.3,M.glass({opacity:.22})),x,2.41,0)
    }
    const door=group(p,'shop.door',0,.09,-.084)
    pane(door,0,1.107,0,.89,1.94)
    for(const j of [-1,1]){
      b(door,alu,j*.47,1.07,0,.06,2.14,.074,.005)
      b(door,alu,j*.432,.97,.074,.039,.044,.098,.005)
      b(p,alu,j*.5,1.16,-.04,.012,2.15,.16)
    }
    b(door,alu,0,.074,0,.88,.148,.07)
    b(door,alu,0,2.107,0,.88,.065,.07)
    cyl(door,chrome,0,.97,.125,.023,.87,'x')
    b(door,alu,0,.007,.085,1,.014,.23)
    for(let i=0;i<5;i++)b(door,rubber,0,.016,.04+.032*i,.97,.005,.01)
    cyl(door,alu,0,1.89,.015,.015,.032,'z')
    pipe(door,black,.003,[[-.19,1.53,.022],[0,1.89,.028],[.19,1.53,.022]])
    label(door,'OPEN',0,1.446,.014,.548,.214,red,ivory,.85,true)
    // Bronze door stops, rubber glazing channels and hydraulic return.
    for(const j of [-1,1]){
      b(door,blue,j*.473,1.08,.039,.042,2.105,.009,.003)
      b(door,rubber,j*.442,1.108,.02,.012,1.926,.019)
      cyl(door,alu,j*.421,.97,.125,.03,.033,'x')
    }
    b(door,blue,0,2.098,.04,.92,.054,.012)
    b(door,blue,0,.088,.041,.928,.103,.012)
    b(door,alu,-.264,2.049,.061,.323,.083,.096,.009)
    pipe(door,alu,.01,[[-.279,2.09,.081],[-.15,2.13,.126],[.041,2.153,.076]],8)
    for(const y of [.264,1.128,1.975])cyl(door,alu,-.498,y,.038,.015,.138)
    cyl(door,chrome,.47,1.125,.056,.02,.033,'z')
    b(door,rubber,.47,1.125,.074,.004,.019,.003)
    cyl(door,blue,0,.97,.125,.025,.574,'x')
    b(door,cement,0,-.046,.193,1.047,.089,.222,.011)
    for(let n=0;n<4;n++)b(door,alu,0,.001,.222+n*.021,.986,.005,.011)
    label(door,'PUSH',.34,1.06,.002,.16,.059,blue,ivory,.2)
    for(const [x,y,t] of [[-.88,1.52,['HOURS','6 AM – 10 PM','EVERY DAY']],[-1.21,1.29,['HELP','WANTED']],[.83,1.42,['WE ACCEPT','MOTOR CLUB','CARDS']]]){
      label(p,t,x,y,.001,.265,.29,0xf1deb4,0x282d30,.19,false,.003)
      for(const j of [-1,1])b(p,0xc8b895,x+j*.092,y+.139,.007,.044,.017,.002).rotation.z=j*.52
    }
    b(p,enamel,-.55,2.87,.014,9.62,.62,.21,.018)
    for(const y of [2.597,3.143])b(p,ivory,-.55,y,.122,9.58,.028,.017)
    const fascia=group(p,'shop.sign',-.55,2.87,.12)
    label(fascia,'TIRES • OIL • COLD DRINKS',0,0,0,6.79,.46,red,ivory,.7)
    for(const x of [-3.99,3.99])brand(fascia,x,0,.009,.44)
    const side=group(p,null,4.204,0,-3.47,Q)
    label(side,'MERIDIAN',0,1.83,.001,3.9,.72,red,ivory,.6,true)
    for(const x of [-2.55,2.55]){
      b(side,alu,x,2,.052,.74,.49,.11)
      for(let j=0;j<7;j++)b(side,blue,x,1.83+j*.057,.114,.66,.03,.025)
    }
    interior(p)
    freezer(p)
    add(p,k.tyreStack(5),-4.77,0,.45)
    add(p,k.tyreStack(3),-4.04,0,.43)
    contact(p,-4.45,.45,2,1)
    for(const x of [-4.77,-4.04])for(let i=0;i<(x===-4.77?5:3);i++)
      for(const dy of [.07,.102,.135])cyl(p,black,x,.205*i+dy,.45,.334,.009)
    label(p,'4 PLY   $18.95',-4.77,.72,.775,.39,.135,gold,black,.3)
    oilRack(p,-2.38,0,.28)
    litter(p,-5.59,.44,.24)
    foot(p,-2.38,.28,1.27,.61)
    foot(p,-.55,-.03,11.22,.68)
    foot(p,4.14,.51,1.24,1.28)
    const rackEnd=group(p,null,-2.782,0,.28,-Q)
    label(rackEnd,['ALL','SEASON'],0,.82,.001,.318,.236,ivory,red,.28,true)
    label(rackEnd,['49¢','QT.'],0,.535,.001,.314,.27,gold,black,.23)
    for(const y of [.12,.347,.578,.803])for(const x of [-.13,.13])
      cyl(rackEnd,alu,x,y,.006,.01,.012,'z',8)
    const phone=add(p,k.payPhone(),4.14,0,.51)
    b(phone,alu,0,1.35,-.34,.66,.42,.038)
    b(phone,alu,0,1.385,-.183,.156,.191,.016)
    for(let i=0;i<3;i++)for(let j=0;j<4;j++)
      b(phone,black,(i-1)*.039,1.441-j*.037,-.171,.03,.025,.01)
    pipe(phone,rubber,.007,[[-.12,1.3,-.21],[-.157,.843,-.112],[-.05,.824,-.154],[.037,1.167,-.221]])
  }
  function mapStand(a,x,z){
    const p=group(a,null,x,0,z)
    for(const j of [-1,1])b(p,alu,j*.731,.793,0,.025,1.08,.078)
    for(let row=0;row<3;row++){
      const y=.484+row*.347
      b(p,alu,0,y,0,1.49,.028,.089)
      for(let i=0;i<8;i++){
        const u=-.641+i*.183
        b(p,ivory,u,y+.149,.012,.164,.272,.045)
        const tone=[red,blue,0x21725b,0xbc621d][(row+i)%4]
        b(p,tone,u,y+.236,.036,.161,.087,.004)
        b(p,tone,u,y+.115,.036,.022,.169,.003).rotation.z=i%2?.51:-.37
        b(p,0x7a9362,u+.037,y+.136,.038,.049,.057,.002)
        b(p,red,u-.022,y+.128,.039,.095,.005,.002).rotation.z=-.26
        for(let n=0;n<3;n++)b(p,black,u,y+.059+n*.009,.039,.104,.003,.002)
      }
      cyl(p,alu,0,y+.091,.046,.008,1.48,'x')
      for(let n=0;n<9;n++)cyl(p,alu,-.732+n*.183,y+.046,.046,.006,.092)
    }
  }
  function interior(p){
    const a=group(p,'shop.shelves',0,.09,0)
    for(let i=0;i<5;i++)add(a,k.shelf(1.67,1.96,.48,{rows:5,seed:i+31}),-4.15+1.76*i,0,-6.51)
    for(const x of [-3.93,-2.22,2.63]){
      packageStock(add(a,k.shelf(1.56,1.36,.42,{kinds:x>0?['bottle','bottle','can']:x<-3?['box']:['can','box','can'],seed:Math.floor(500+x*18)}),x,0,-1.08))
      add(a,k.shelf(1.56,1.55,.42,{seed:Math.floor(300+x*18)}),x>0?2.22:x,0,-3.49)
      b(a,blue,x,1.44,-.949,1.56,.166,.098)
      for(let row=0;row<4;row++){
        const y=.155+row*1.04/3
        b(a,red,x,y,-.862,1.545,.034,.016)
        for(let j=-3;j<=3;j++){
          b(a,ivory,x+j*.205,y,-.851,.085,.031,.006)
          for(let t=-1;t<=1;t++)b(a,black,x+j*.205+t*.013,y,-.847,.006,.017,.002)
        }
      }
      label(a,x>0?'COLD POP   15¢':x<-3?'ROAD MAPS':'MOTOR OIL',x,1.44,-.9,1.48,.165,blue,ivory,.38)
    }
    mapStand(a,-3.93,-.836)
    // A rubber-edged wall board and adjacent paper route sheets.
    const wallBoard=group(a,null,-5.095,0,-2.36,Q)
    b(wallBoard,M.wood(),0,1.721,.041,1.845,1.053,.085)
    b(wallBoard,0x926545,0,1.721,.089,1.711,.921,.018)
    label(wallBoard,'LOCAL  SERVICES',0,2.036,.099,1.648,.216,blue,ivory,.28)
    for(let j=0;j<5;j++){
      const note=group(wallBoard,null,(j-2)*.327,1.612,.099)
      note.rotation.z=.066*Math.sin(j+2)
      b(note,ivory,0,0,.002,.278,.466,.004)
      b(note,red,0,.14,.006,.224,.046,.003)
      for(let i=0;i<8;i++)b(note,black,0,.078-i*.033,.006,.205,.007,.003)
      cyl(note,black,0,.206,.012,.011,.019,'z',8)
    }
    for(const x of [-4,-.63,2.7])for(const z of [-1.57,-4.75])
      add(a,k.tubeLight(2.1,{intensity:15,color:0xfff6dc}),x,2.91,z)
    const till=group(a,null,-1.59,0,-1.55)
    b(till,M.wood(),-.14,.48,-3.09,2.43,.96,.71)
    b(till,blue,-.14,.135,-2.731,2.41,.18,.022)
    b(till,alu,-.14,.846,-2.721,2.433,.044,.041)
    for(let i=0;i<4;i++)b(till,alu,-1.31+i*.781,.534,-2.726,.012,.609,.021)
    b(till,cream,-.14,.986,-3.09,2.55,.055,.8,.015)
    b(till,alu,.53,1.15,-3.09,.45,.27,.41,.025)
    label(till,'0 0 0',.53,1.215,-2.88,.31,.091,black,ivory)
    for(const x of [-4.7,-1.2,2.1]){
      b(a,blue,x,2.35,-6.735,.84,.55,.13)
      label(a,x< -2?'BATTERIES':x<0?'ALIGNMENT':'SERVICE',x,2.35,-6.67,.81,.51,red,ivory,.35)
    }
    const clock=group(a,null,.25,2.36,-6.754)
    cyl(clock,red,0,0,0,.36,.1,'z',48)
    cyl(clock,M.emissive(ivory,.45),0,0,.052,.33,.01,'z',48)
    for(let i=1;i<=12;i++){
      const t=i*pi/6
      print(clock,.209*Math.sin(t),.209*Math.cos(t),.059,.102,.085,(c,w,h)=>{
        c.fillStyle='#fff0ce';c.fillRect(0,0,w,h)
        type(c,String(i),w/2,h/2,67,'#20252b',93)
      },.45,102,85)
    }
    cyl(clock,red,0,0,.08,.022,.019,'z')
    for(let i=0;i<60;i++){
      const t=group(clock);t.rotation.z=i*pi/30
      b(t,black,0,.29,.061,i%5?.004:.018,i%5?.018:.05,.006)
    }
    for(const [r,l] of [[1.85,.16],[-2.38,.249]]){
      const h=group(clock);h.rotation.z=r;b(h,black,0,l/2,.07,.022,l,.012)
    }
    // Tiled shop floor, side-wall advertising, refrigerated case and entry mat
    for(let i=-10;i<=7;i++)for(let j=0;j<13;j++)
      b(a,(i+j)%2?0xb1a58a:0xddd2b7,i*.5+.25,.002,-.26-j*.5,.494,.004,.494)
    b(a,rubber,0,.012,-.58,1.28,.016,.89)
    for(let j=0;j<24;j++)b(a,0x49423b,0,.023,-.967+j*.033,1.21,.006,.015)
    const end=group(a,null,4,0,-3.28,-Q)
    b(end,blue,0,.18,.014,6.54,.36,.028)
    for(const y of [1.1,1.19,2.63])b(end,y===1.19?gold:red,0,y,.012,6.54,.064,.024)
    b(end,red,.12,1.117,.409,2.43,2.225,.775,.043)
    label(end,'FROST COLA',.12,2.015,.797,2.31,.355,red,ivory,1,true)
    for(const j of [-1,1]){
      const x=.12+j*.565
      b(end,alu,x,1.039,.802,1.098,1.48,.052)
      b(end,blue,x,1.039,.83,1.02,1.396,.01)
      for(let r=0;r<4;r++){
        b(end,ivory,x,.392+r*.334,.873,1,.022,.105)
        for(let t=-5;t<=5;t++){
          const u=x+t*.087,v=.403+r*.334
          if((r===1&&t===-2&&j===1)||(r===2&&t===3&&j===-1)||(r===3&&t===-4))continue
          cyl(end,r%2?0x38582a:0x542c19,u,v+.089,.877,.034,.178,'y',10)
          cyl(end,ivory,u,v+.106,.877,.0346,.079,'y',10)
          cyl(end,ivory,u,v+.106,.911,.015,.005,'z',8)
          cyl(end,gold,u,v+.231,.877,.018,.013,'y',10)
          cyl(end,ivory,u,v+.201,.877,.016,.049,'y',10)
          cyl(end,[red,blue,0xda681b,red][r],u,v+.106,.877,.035,.058,'y',10)
        }
      }
      add(end,k.panel(1.03,1.394,M.glass({opacity:.24})),x,1.04,.929)
      b(end,alu,x-j*.487,1.08,.891,.037,.391,.144)
    }
    label(end,['COOL OFF','15¢'],1.974,1.92,.002,1.01,.911,red,ivory,.47,true)
    label(end,['BAIT','& TACKLE'],-1.97,1.92,.002,1.002,.76,blue,ivory,.28,true)
    const sign=group(a,null,-2.6,2.02,-1.17)
    for(const j of [-1,1])cyl(sign,alu,j*.444,.541,0,.008,.7)
    label(sign,['SAVE 10¢','ON EVERY QUART'],0,0,-.018,1.28,.389,gold,black,.42,true,.036)
  }
  function freezer(p){
    const a=group(p,'shop.freezer',2.8,0,.55)
    foot(a,0,0,2.49,1.53)
    b(a,black,0,.075,0,1.43,.15,.8)
    b(a,cream,0,.735,0,1.57,1.25,.955,.044)
    b(a,alu,0,1.368,0,1.61,.052,.99,.015)
    for(const j of [-1,1]){
      b(a,rubber,j*.37,.761,.479,.69,1.01,.021,.01)
      b(a,0xe7ebdf,j*.37,.761,.5,.655,.976,.041,.018)
      label(a,'ICE',j*.37,.843,.521,.51,.38,0xe7ebdf,0x18759c,.25)
      for(const y of [.385,1.13])b(a,alu,j*.688,y,.528,.085,.061,.028,.004)
      b(a,chrome,j*.1,.694,.544,.045,.205,.054,.01)
      const end=group(a,null,j*.786,0,0,j*Q)
      label(end,['ICE','10 LB.  35¢'],0,.892,0,.74,.58,0x137497,ivory,.45,true)
      b(end,0x3c494b,0,.339,.001,.64,.289,.005)
      for(let i=0;i<8;i++)b(end,alu,0,.21+i*.036,.012,.63,.023,.023).rotation.x=.29
      for(const u of [-1,1])for(const v of [-1,1])
        cyl(end,alu,u*.332,.339+v*.125,.003,.007,.009,'z',8)
      cyl(a,alu,j*.1,.561,.533,.021,.027,'z')
      b(a,rubber,j*.1,.561,.548,.004,.022,.004)
      for(const y of [.385,1.13])cyl(a,chrome,j*.704,y,.546,.013,.079)
    }
  }
  function oilRack(p,x,y,z){
    const a=group(p,null,x,y,z)
    for(const j of [-1,1])b(a,red,j*.385,.532,0,.034,1.064,.346)
    for(let i=0;i<4;i++){
      b(a,alu,0,.119+i*.229,0,.75,.024,.34)
      b(a,red,0,.137+i*.229,.175,.77,.054,.019)
      for(let j=-3;j<=3;j++)for(let l=0;l<2;l++){
        if(rand()<.11)continue
        const can=add(a,k.oilCan(i%2?gold:red),j*.109,.131+i*.229,.103-l*.125)
        cyl(can,i%2?blue:ivory,0,.081,0,.053,.063)
        if(!l){
          b(can,i%2?ivory:red,0,.081,.053,.041,.022,.002).rotation.z=.35
          for(const y of [.041,.12])cyl(can,ivory,0,y,0,.053,.006,'y',16)
          for(const y of [.023,.031])b(can,black,0,y,.052,.049,.003,.002)
        }
      }
    }
    label(a,'MERIDIAN   •   SAE 30',0,1.026,.172,.81,.12,red,ivory,.36)
  }
  function vent(p,x,y,z){
    b(p,alu,x,y+.33,z,1.52,.66,1.1,.025)
    for(let i=0;i<9;i++)b(p,black,x,y+.128+i*.052,z+.556,1.32,.024,.02)
    cyl(p,black,x,y+.675,z,.4,.03)
    for(let j=-4;j<=4;j++)b(p,alu,x+j*.08,y+.695,z,.014,.016,.76)
  }

  // Reflected strip lights on the meter cover. The specular line shifts as
  // the camera passes. Keep the reflection dim enough to read the counters.
  const meterCover=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`
      varying vec3 eye;
      varying vec2 st;
      void main(){
        st=uv;
        eye=cameraPosition-(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 eye;
      varying vec2 st;
      void main(){
        vec3 v=normalize(eye);
        vec2 slope=v.xy/max(.15,abs(v.z));
        float u=slope.x+.26*slope.y;
        float strip=1.-smoothstep(.006,.026,abs(abs(u)-.245));
        float glow=1.-smoothstep(.02,.28,abs(u+.39));
        float rim=1.-smoothstep(0.,.023,min(min(st.x,st.y),min(1.-st.x,1.-st.y)));
        float a=.018+.035*glow+.047*strip+.079*rim;
        gl_FragColor=vec4(.71,.89,.83,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  function register(p,values,price){
    b(p,rubber,0,1.323,.304,.84,.579,.017,.008)
    b(p,alu,0,1.323,.318,.823,.562,.021,.01)
    const dial=print(p,0,1.323,.329,.791,.529,(c,w,h)=>{
      c.fillStyle='#efe9ce';c.fillRect(0,0,w,h)
      c.fillStyle='#143836';c.fillRect(0,0,w,77)
      type(c,'M E R I D I A N     •     PRECISION    METER',512,42,36,'#fff4cb',926)
      for(let i=0;i<2;i++){
        const y=178+186*i
        type(c,i?'GALLONS':'THIS SALE',206,y-21,51,'#192323',324)
        type(c,i?'U.S.  MEASURE':'TAX  INCLUDED',204,y+34,25,'#4c514b',288)
        c.fillStyle='#867e69';c.fillRect(388,y-77,588,154)
        c.fillStyle='#171c1b';c.fillRect(396,y-70,572,140)
        for(let j=0;j<5;j++){
          const x=456+j*112
          const grad=c.createLinearGradient(0,y-64,0,y+64)
          for(const [t,col] of [[0,'#161616'],[.46,'#383934'],[1,'#090905']])grad.addColorStop(t,col)
          c.fillStyle=grad;c.fillRect(x-52,y-64,104,128)
          type(c,values[i][j],x,y+4,116,'#fffcec',88,'bold monospace')
        }
        c.fillStyle='#ffad64'
        c.beginPath();c.arc(i?624:736,y+48,8,0,2*pi);c.fill()
      }
      c.fillStyle='#233632';c.fillRect(0,470,w,214)
      type(c,'PRICE PER',204,545,40,'#fff9db',312)
      type(c,'GALLON',204,596,40,'#fff9db',312)
      c.fillStyle='#e8dfc4';c.fillRect(397,494,571,159)
      type(c,price+'  9/10 ¢',681,581,117,'#241e18',535,'bold monospace')
      type(c,'M-74     •     SERIES    600',204,441,17,'#585c50',304)
      type(c,'PAT.  3187',946,43,14,'#d6c8a3',112)
      const dust=k.rng(6123)
      for(let t=0;t<6700;t++){
        c.fillStyle=t%2?'#371f1112':'#fffcdd0c'
        c.fillRect(dust()*w,dust()*h,1+dust(),1)
      }
      const sheen=c.createLinearGradient(0,0,186,h)
      sheen.addColorStop(0,'#d6fffe18')
      sheen.addColorStop(.27,'#d6fffe02')
      sheen.addColorStop(.28,'#d6fffe0e')
      sheen.addColorStop(.39,'#d6fffe00')
      c.fillStyle=sheen;c.fillRect(0,0,w,h)
      for(const x of [0,w]){
        const g=c.createLinearGradient(x,0,x?980:44,0)
        g.addColorStop(0,'#39240d66');g.addColorStop(1,'#39240d00')
        c.fillStyle=g;c.fillRect(x?980:0,0,44,h)
      }
    },.54,1024,684)
    // Reuse the face artwork on curved number bands within the stamped bezels.
    const sx=.791/1024,sy=.529/684
    for(const row of [178,364]){
      const y=1.323+(342-row)*sy
      for(let i=0;i<5;i++){
        const cx=456+112*i
        const roll=new T.PlaneGeometry(104*sx,128*sy,1,16)
        const {position,uv}=roll.attributes
        for(let j=0;j<uv.count;j++){
          const v=uv.getY(j)
          position.setZ(j,.005*Math.sin(pi*v))
          uv.setXY(j,(cx-52+104*uv.getX(j))/1024,1-(row+64-128*v)/684)
        }
        roll.computeVertexNormals()
        add(p,new T.Mesh(roll,dial.material),(cx-512)*sx,y,.3296)
      }
      for(const j of [-1,1]){
        b(p,alu,170*sx,y+j*76*sy,.332,590*sx,.006,.007,.002)
        b(p,alu,(170+j*294)*sx,y,.332,.006,152*sy,.007,.002)
      }
    }
    for(const x of [-.381,.381])for(const y of [1.078,1.563]){
      cyl(p,alu,x,y,.332,.007,.005,'z',12)
      b(p,black,x,y,.335,.009,.0015,.001).rotation.z=y*4
    }
    add(p,k.panel(.795,.533,M.glass({opacity:.042})),0,1.323,.337)
    add(p,new T.Mesh(new T.PlaneGeometry(.795,.533),meterCover),0,1.323,.338)
    for(const j of [-1,1]){
      b(p,rubber,j*.397,1.323,.335,.006,.536,.012,.002)
      b(p,rubber,0,1.323+j*.266,.335,.789,.006,.012,.002)
    }
    for(const j of [-1,1]){
      b(p,chrome,j*.406,1.323,.333,.013,.548,.014,.004)
      b(p,chrome,0,1.323+j*.274,.333,.82,.012,.014,.004)
    }
  }
  function pump(id,x,z,no,premium,values){
    const p=group(world,id,x,.15,z)
    foot(p,0,0,1.65,1.043,.005)
    b(p,rubber,0,.055,0,.921,.11,.561,.019)
    b(p,alu,0,.113,0,.932,.042,.582,.009)
    b(p,enamel,0,.502,0,.887,.747,.532,.035)
    b(p,black,0,.881,0,.904,.047,.571,.014)
    b(p,cream,0,1.296,0,.95,.81,.60,.048)
    b(p,alu,0,1.682,0,.955,.025,.606,.009)
    b(p,enamel,0,1.72,0,.959,.063,.605,.024)
    for(const j of [-1,1]){
      const f=group(p,null,0,0,0,j<0?pi:0)
      b(f,black,0,.497,.266,.801,.692,.007,.003)
      b(f,enamel,0,.497,.273,.791,.68,.013,.006)
      brand(f,0,.57,.285,.31)
      label(f,premium?'SUPER  98':'REGULAR',0,.257,.281,.69,.134,premium?gold:ivory,premium?black:red,.29)
      register(f,values,premium?'59':'53')
      label(f,'CONTAINS LEAD',0,.966,.301,.35,.066,ivory,black,.15)
      for(const u of [-1,1]){
        cyl(f,alu,u*.287,.969,.305,.046,.013,'z')
        cyl(f,u<0?0x512927:0x234d44,u*.287,.969,.318,.035,.017,'z')
        for(const y of [.188,.805,1.039,1.61]){
          const xx=u*(y<1?.369:.432)
          cyl(f,alu,xx,y,y<1?.282:.303,.009,.007,'z',12)
          b(f,black,xx,y,y<1?.286:.307,.012,.002,.001).rotation.z=u*y
        }
      }
      cyl(f,chrome,0,.791,.288,.024,.019,'z')
      b(f,black,0,.791,.299,.004,.023,.003)
      const s=group(p,null,0,0,0,j*Q)
      for(let i=0;i<10;i++){
        b(s,0x461914,0,.266+i*.035,.445,.33,.016,.006)
        b(s,enamel,0,.276+i*.035,.451,.34,.009,.016,.003)
      }
      label(s,String(no),0,1.534,.476,.235,.219,blue,ivory,.22,true)
      label(s,['STOP ENGINE','NO SMOKING'],0,.721,.444,.365,.138,ivory,red,.19,true)
      for(const u of [-1,1])b(s,alu,u*.237,1.283,.476,.014,.716,.008)
      if(j<0){
        cyl(s,chrome,0,1.25,.507,.068,.067,'z')
        b(s,alu,.074,1.25,.554,.194,.038,.029,.009)
        cyl(s,rubber,.155,1.25,.604,.026,.09,'z')
        for(let t=0;t<7;t++)cyl(s,0x353736,.155,1.25,.571+t*.011,.0275,.003,'z')
        cyl(s,alu,.155,1.25,.651,.018,.006,'z')
        cyl(s,black,.155,1.25,.656,.008,.006,'z',6)
        for(let t=0;t<4;t++)cyl(s,alu,.048*Math.sin(t*Q),1.25+.048*Math.cos(t*Q),.545,.006,.009,'z',6)
        label(s,'RESET',0,1.119,.476,.162,.057,blue,ivory)
      }
    }
    // Swivel, hose and trigger assembly on the east cheek.
    const a=group(p,null,0,0,0,Q)
    cyl(a,chrome,.154,1.285,.514,.055,.091,'z',8)
    pipe(a,alu,.031,[[.154,1.285,.549],[.154,1.277,.638],[.154,1.197,.659]])
    cyl(a,black,.154,1.16,.659,.039,.108)
    pipe(a,rubber,.023,[[.154,1.136,.659],[.181,.87,.701],[.224,.31,.746],[.174,.124,.743],[-.055,.082,.72],[-.203,.203,.696],[-.194,.496,.658],[-.163,.699,.63],[-.151,.78,.619],[-.144,.862,.613]],64)
    for(let i=0;i<8;i++)cyl(a,black,.154,1.112+i*.012,.659,.041,.005)
    b(a,rubber,-.117,1.159,.49,.193,.446,.036,.016)
    b(a,alu,-.117,.974,.542,.184,.039,.142,.009)
    pipe(a,chrome,.019,[[-.117,1.332,.503],[-.117,1.32,.57],[-.117,1.23,.643]])
    b(a,premium?gold:red,-.117,1.186,.648,.105,.157,.11,.026)
    pipe(a,rubber,.037,[[-.117,1.145,.657],[-.138,1.022,.654],[-.144,.898,.615]])
    pipe(a,alu,.012,[[-.117,1.15,.603],[-.117,1.05,.535],[-.136,.963,.548],[-.144,.934,.611]])
    pipe(a,alu,.009,[[-.117,1.13,.617],[-.134,1.059,.595],[-.141,.985,.584]])
    cyl(a,chrome,-.144,.887,.615,.036,.081,'y',8)
    // Cast valve, retaining clip, pivot pin and the spring at the hose ferrule.
    cyl(a,alu,-.117,1.184,.649,.047,.114,'x')
    for(const j of [-1,1]){
      cyl(a,rubber,-.117+j*.058,1.184,.649,.035,.009,'x')
      cyl(a,alu,-.117+j*.064,1.184,.649,.022,.009,'x',6)
      cyl(a,alu,-.117+j*.071,1.352,.511,.009,.012,'z',6)
      b(a,alu,-.117+j*.062,1.301,.553,.019,.091,.103,.009)
    }
    cyl(a,black,-.117,1.331,.524,.043,.044,'z')
    cyl(a,alu,-.117,1.331,.548,.035,.011,'z')
    cyl(a,black,-.144,.855,.615,.039,.012)
    cyl(a,alu,-.144,.837,.615,.031,.027)
    const spring=[]
    const path=new T.CatmullRomCurve3([new T.Vector3(-.144,.833,.615),new T.Vector3(-.151,.78,.619),new T.Vector3(-.163,.699,.63)])
    for(let i=0;i<=144;i++){
      const t=i/144,q=path.getPoint(t)
      spring.push([q.x+.029*Math.cos(24*pi*t),q.y,q.z+.029*Math.sin(24*pi*t)])
    }
    pipe(a,alu,.003,spring,180)
    cyl(a,alu,.154,1.104,.659,.036,.015)
    cyl(a,alu,.154,1.214,.659,.039,.014)
  }
  function islands(){
    const p=group(world,'islands')
    for(const [x,z,w] of [[6.4,5.6,2.63],[6.5,-1.4,4.05]]){
      foot(p,x,z,w*1.47,1.96)
      b(p,cement,x,.075,z,w,.15,1.14,.067)
      for(const j of [-1,1]){
        b(p,0xc99232,x,.077,z+j*.571,w-.17,.07,.006)
        b(p,0xc99232,x+j*(w/2+.001),.077,z,.005,.07,.96)
      }
      const a=group(p,null,x-w/2+.344,.15,z)
      cyl(a,blue,0,.189,0,.155,.378)
      cyl(a,black,0,.38,0,.17,.039)
      cyl(a,0x243533,0,.401,0,.139,.006)
      pipe(a,alu,.013,[[0,.4,0],[.089,.79,.062]])
      b(a,rubber,.089,.79,.062,.281,.04,.053,.007)
      for(const j of [-1,1])cyl(a,alu,j*.154,.329,0,.019,.017,'x')
      pipe(a,alu,.005,[[-.16,.33,0],[-.154,.211,.095],[0,.136,.166],[.154,.211,.095],[.16,.33,0]])
      b(a,alu,.089,.8,.083,.262,.034,.019,.004)
      b(a,0xb38c48,.089,.795,.022,.249,.049,.032,.009)
      label(a,'WASH',0,.245,.153,.17,.073,ivory,blue)
    }
    litter(p,10.44,-2.55,.28)
    pump('pump.near',6.4,5.6,3,false,['00684','12690'])
    pump('pump.far.1',5.6,-1.4,1,false,['00402','07458'])
    pump('pump.far.2',7.4,-1.4,2,true,['00930','15526'])
  }
  function roofDrainage(p){
    const flashing=M.paint(0x707b7e,{metal:.31,rough:.6})
    for(const j of [-1,1]){
      b(p,flashing,0,.451,j*6.39,11.04,.078,.138)
      b(p,flashing,j*5.437,.451,0,.135,.078,12.64)
      for(let i=-4;i<=4;i++)b(p,alu,i*1.184,.495,j*6.39,.036,.014,.147)
    }
    for(let i=-5;i<=5;i++)b(p,0x454c50,i*.923,.426,0,.035,.011,12.647)
    for(let j=-2;j<=2;j++)b(p,0x41474d,0,.427,j*2.37,10.736,.009,.034)
    // Strainers align with the column drains.
    for(const x of [-2.35,3.85])for(const z of [-5.1,5.9]){
      cyl(p,flashing,x,.438,z,.24,.024)
      cyl(p,black,x,.456,z,.153,.019)
      for(let i=-3;i<=3;i++)b(p,alu,x+i*.04,.475,z,.014,.023,.295-i*i*.012)
      cyl(p,flashing,x-.059,-1.714,z-.193,.053,3.428)
      for(const y of [-.43,-1.87,-3.091])b(p,alu,x-.059,y,z-.187,.129,.036,.134,.006)
    }
    // Weatherproof wiring box and conduits for the three banks of lamps.
    b(p,flashing,-2.35,.514,4.36,.73,.181,.51,.012)
    b(p,alu,-2.35,.608,4.36,.779,.037,.559,.01)
    for(const [i,x] of [-3.98,-.71,2.43].entries()){
      const z=4.2+i*.145
      pipe(p,flashing,.022,[[-2.35,.504,z],[(x-2.35)/2,.504,z],[x,.49,z],[x,.43,z+.087]])
      cyl(p,alu,x,.447,z+.087,.089,.05)
      for(let k=1;k<Math.ceil(Math.abs(x+2.35));k++)
        b(p,alu,-2.35+k*Math.sign(x+2.35),.46,z,.048,.082,.084)
    }
  }
  function canopy(){
    const p=group(world,'canopy',5.95,3.6,2.5)
    const soffit=cream.clone()
    soffit.emissive.setHex(0x99cbbd)
    soffit.emissiveIntensity=.152
    b(p,soffit,0,.205,0,11.06,.41,12.96)
    b(p,tar,0,.416,0,11.04,.012,12.94)
    roofDrainage(p)
    for(let i=-10;i<=10;i++)b(p,alu,0,-.009,i*.61,11.02,.018,.026)
    for(const j of [-1,1]){
      for(const [x,z,r,w] of [[0,6.48*j,j<0?pi:0,11.1],[5.53*j,0,j*Q,12.92]]){
        const a=group(p,null,x,0,z,r)
        b(a,enamel,0,.225,0,w,.45,.04)
        b(a,ivory,0,.086,.023,w,.047,.009)
        b(a,gold,0,.035,.024,w,.026,.01)
        b(a,alu,0,.442,.022,w,.02,.026)
        if(r!==-Q)label(a,'M E R I D I A N',0,.273,.022,3.94,.31,red,ivory,.88)
      }
    }
    for(const x of [-2.35,3.85])b(p,cream,x,-.095,0,.321,.19,12.9)
    const l=group(p,'canopy.lights')
    for(const x of [-3.98,-.71,2.43]){
      b(l,alu,x,-.018,0,.055,.036,12.41)
      for(const z of [-4.7,-1.55,1.55,4.7]){
        b(l,soffit,x,-.05,z,.34,.031,2.48,.01)
        for(const j of [-1,1]){
          b(l,M.emissive(0xcaeee0,.49),x+j*.123,-.085,z,.079,.018,2.34).rotation.z=-j*.33
          for(const t of [-1,1])b(l,alu,x+j*.151,-.086,z+t*1.066,.019,.059,.037)
        }
        add(l,k.tubeLight(2.36,{intensity:26,color:0xbfffe6}),x,-.065,z,Q)
      }
    }
    let n=0
    for(const z of [-2.6,8.4])for(const x of [3.6,9.8]){
      const a=group(world,'column.'+(++n),x,0,z)
      foot(a,0,0,1.41,1.68)
      b(a,cement,0,.087,0,.737,.174,.936,.063)
      b(a,alu,0,.198,0,.46,.049,.46,.009)
      b(a,cream,0,1.81,0,.28,3.18,.28,.014)
      for(const i of [-1,1])for(const j of [-1,1])cyl(a,chrome,i*.185,.245,j*.185,.026,.051,'y',6)
      for(const [y,h,m] of [[.52,.58,red],[.87,.034,gold],[3.31,.201,alu]])b(a,m,0,y,0,.293,h,.293,.01)
      cyl(a,alu,-.152,1.819,0,.018,3.16)
      b(a,alu,-.161,1.184,0,.079,.229,.147,.011)
      if(n<3){
        label(a,['NO','SMOKING'],0,1.6,.14,.269,.268,ivory,red,.36,true)
        for(const u of [-1,1])cyl(a,alu,0,1.6+u*.115,.156,.007,.006,'z',8)
      }
    }
  }

  function poster(p,x,second){
    b(p,blue,x,1.563,.09,1.41,2.147,.18,.023)
    b(p,gold,x,1.563,.188,1.31,2.041,.031)
    print(p,x,1.563,.207,1.23,1.952,(c,w,h)=>{
      const sky=c.createLinearGradient(0,0,0,h)
      sky.addColorStop(0,second?'#193553':'#ae2422');sky.addColorStop(.68,second?'#4ab9b5':'#ffb530')
      c.fillStyle=sky;c.fillRect(0,0,w,h)
      c.fillStyle=second?'#d6fff4':'#ffefb2';c.beginPath();c.arc(326,431,126,0,2*pi);c.fill()
      c.fillStyle='#191c29'
      for(let i=0;i<44;i++){
        const x=i*12,y=second?398+rand()*262:578+Math.sin(i/4)*47+rand()*24
        c.fillRect(x,y,14,h-y)
      }
      c.fillStyle='#eee0ad';c.beginPath();c.moveTo(210,642);c.lineTo(413,823);c.lineTo(67,823);c.fill()
      type(c,second?'MIDNIGHT':'THE LONG',256,112,91,'#fff5ce',462)
      type(c,second?'CALL':'WAY HOME',256,219,112,'#fff5ce',462)
      type(c,'A   R I V E R W A Y   P I C T U R E',256,303,17,'#fff5ce',405)
      type(c,'ELAINE WAYNE     •     ROY SHAW',256,721,25,'#fff5ce',466)
      type(c,'IN   WIDESCREEN   AND   COLOR',256,768,16,'#f8ba5d',425)
    },.75,512,820)
    label(p,second?'COMING SOON':'NOW SHOWING',x,2.754,.001,1.39,.19,blue,ivory,.95)
  }
  function cinema(){
    const p=group(world,'cinema',7,.15,-23)
    const stone=M.stucco(0xe6bd84),tile=M.paint(0x176064)
    b(p,M.brick({color:0x733d32}),0,5,-9.73,11,10,16.48)
    b(p,stone,0,6.91,-.755,11,7.82,1.51)
    b(p,cement,0,-.064,-.754,11,.128,1.51)
    for(const j of [-1,1]){
      b(p,tile,4.11*j,1.499,-.745,2.78,2.998,1.49)
      poster(p,4.076*j,j>0)
      for(let i=0;i<3;i++){
        const x=j*(4.903+i*.197)
        b(p,tile,x,6.966,.095,.163,8.233,.19)
        b(p,glow,x,7.638,.196,.035,6.24,.019)
      }
      for(let i=0;i<4;i++)b(p,tile,j*2.81,6.37+i*.314,.04,4.07,.084,.09)
      b(p,red,j*2.51,1.48,-1.421,.414,2.96,.16)
      for(let i=0;i<2;i++){
        const x=j*(.57+i*1.14)
        b(p,M.emissive(0xe38b40,.56),x,1.45,-1.478,1.131,2.9,.02)
        add(p,k.door(1.127,2.38,{frame:0x57392a}),x,0,-1.36)
        b(p,0x4e2823,x,1.426,-1.315,.944,1.611,.026)
        b(p,M.emissive(0xd7854e,.49),x,1.426,-1.297,.849,1.473,.014)
        for(const u of [-1,1])b(p,gold,x+u*.369,1.43,-1.282,.02,1.396,.019)
        b(p,red,x,1.575,-1.279,.665,.154,.027)
        print(p,x,1.575,-1.259,.641,.143,(c,w,h)=>{
          c.fillStyle='#a61e18';c.fillRect(0,0,w,h)
          type(c,'P U L L',w/2,h/2,84,'#fff1ca',392)
        },.72,448,100)
        for(const u of [-1,1])cyl(p,alu,x+u*.282,1.575,-1.254,.014,.022,'z',8)
        b(p,blue,x,2.648,-1.359,1.127,.491,.13)
        for(let k=0;k<4;k++)b(p,M.emissive(0xf5ad58,.77),x-.402+.268*k,2.647,-1.285,.239,.392,.028)
        b(p,red,x,.316,-1.278,1.013,.519,.049)
        b(p,gold,x,1.03,-1.273,1.026,.046,.075)
        label(p,'V',x,.326,-1.253,.28,.268,red,ivory,.5)
      }
      // glazed ticket booth at the edge of the recess
      b(p,tile,j*2.58,.529,-.542,.63,1.058,1.54,.047)
      b(p,alu,j*2.58,1.081,-.544,.733,.066,1.65)
      b(p,M.glass({opacity:.34}),j*2.58,1.81,.146,.61,1.398,.06)
      b(p,tile,j*2.58,2.747,-.54,.62,.5,1.54)
      label(p,['ADULTS   $1.50','KIDS     75¢'],j*2.58,.721,.229,.559,.391,blue,ivory,.7,true)
      b(p,0x81422d,j*2.58,1.794,-.323,.457,1.379,.145)
      b(p,alu,j*2.58,1.129,.138,.274,.033,.216)
      cyl(p,gold,j*2.58,1.739,.178,.112,.035,'z')
      cyl(p,black,j*2.58,1.739,.201,.084,.023,'z')
      for(let i=-2;i<=2;i++)b(p,alu,j*2.58,1.739+i*.027,.218,.141,.009,.014)
      label(p,'TICKETS',j*2.58,2.663,.233,.635,.217,blue,ivory,.84)
      b(p,gold,j*2.29,1.807,.15,.043,1.391,.065)
    }
    for(let i=0;i<3;i++)b(p,stone,0,9.96+i*.509,.093,8-i*1.72,1,.24+i*.13)
    // projecting stepped reader board
    b(p,blue,0,3.984,.503,10.24,2.01,2.097,.075)
    for(const [x,z,r,w] of [[0,1.552,0,10.23],[-5.121,.773,-Q,1.54],[5.121,.773,Q,1.54]]){
      const a=group(p,null,x,3,z,r)
      for(const y of [.061,1.321,1.917]){
        b(a,red,0,y,.067,w,.131,.151)
        b(a,neon,0,y,.146,w,.036,.014)
        for(let i=0;i<Math.floor(w/.18);i++)cyl(a,glow,-w/2+.108+i*.18,y,.166,.035,.045,'z',8)
      }
      if(r)label(a,'VESPER',0,1.622,.013,w-.073,.458,blue,ivory,1.28)
      else print(a,0,1.622,.018,5.72,.454,(c,w,h)=>{
        c.fillStyle='#103b45';c.fillRect(0,0,w,h)
        type(c,'T H E   V E S P E R',768,66,118,'#ffebad',1432)
      },1.32,1536,128)
      if(!r){
        print(a,0,.689,.009,10.12,1.104,(c,w,h)=>{
          c.fillStyle='#ffe3a2';c.fillRect(0,0,w,h)
          for(let i=1;i<=2;i++){
            c.fillStyle='#ad874f';c.fillRect(0,i*80,2048,2)
          }
          for(const [i,t] of ['NOW SHOWING','THE LONG WAY','HOME'].entries())
            type(c,t.split('').join(' '),1024,43+i*80,i?93:76,i?'#180f12':'#811711',1850)
          for(const x of [200,1848])type(c,'★',x,125,150,'#b42119',194)
        },1.1,2048,240)
      }else label(a,['THE LONG','WAY HOME'],0,.69,.005,w,1.08,ivory,black,1.1)
    }
    for(const j of [-1,1]){
      for(let i=-6;i<=6;i++){
        cyl(p,alu,i*.719,2.963,.73+j*.48,.115,.042)
        cyl(p,glow,i*.719,2.916,.73+j*.48,.087,.054)
      }
      add(p,k.tubeLight(3.71,{color:0xffbd68,intensity:32}),j*2.41,2.979,.752)
    }
    const blade=group(p,null,0,4.986,1.045)
    b(blade,blue,0,3.709,0,1.55,7.418,2.11,.08)
    for(const [x,z,r,w] of [[0,1.057,0,1.54],[-.779,0,-Q,2.1],[.779,0,Q,2.1]]){
      const a=group(blade,null,x,0,z,r)
      for(const j of [-1,1]){
        b(a,neon,j*(w/2-.068),3.714,.047,.049,7.305,.062)
        for(let i=0;i<35;i++)cyl(a,glow,j*(w/2-.161),.164+i*.207,.066,.034,.074,'z',8)
      }
      for(const [n,letter] of [...'VESPER'].entries())
        label(a,letter,0,6.67-1.187*n,.003,w-.42,1.18,0x62201d,0xffda85,1.55)
    }
    for(const j of [-1,1]){
      for(let i=0;i<3;i++)b(p,glow,j*3.93,4.517+i*.101,1.579,1.958-i*.231,.023,.065)
      for(const x of [1.85,3.41]){
        const u=j*x
        cyl(p,alu,u,.063,.973,.152,.087)
        cyl(p,gold,u,.461,.973,.035,.724)
        cyl(p,gold,u,.83,.973,.069,.085)
      }
      pipe(p,red,.037,[[j*1.85,.813,.973],[j*2.6,.584,.973],[j*3.41,.813,.973]])
    }
    vent(p,2,10,-6)
  }
  function block(){
    const p=group(world,'block',0,.15,-23)
    const names=['BELL & ROWE','FIVE AND DIME','PALM CAFE','NORTH END DRUG','HART MENSWEAR','LUCY’S BAKERY','MODEL RADIO','BAY LOANS']
    const colors=[0x824236,0xb89869,0x993e28,0xc9c2a1,0x703734,0xcea876,0x84503c,0x924630]
    let left=-28
    for(let i=0;i<8;i++){
      if(i===4)left=12.5
      const w=[8,6,7,8.5,7,6,9,7.5][i],n=[3,2,3,2,3,2,3,2][i],h=3.6+3.2*(n-1)
      const a=group(p,null,left+w/2,0,0),trim=[0xd7c19d,0x948070,0xdccdaf,0x628581][i%4]
      left+=w
      add(a,k.facade({w,storeys:n,style:i%3===0?'stucco':'brick',color:colors[i],trim,
        shop:{name:names[i],lit:i!==1,awning:i%3===1?false:{a:[blue,red,0x2c6447][i%3],b:ivory}},seed:i+811}))
      b(a,trim,0,1.455,-.49,w-.95,2.91,.15)
      b(a,blue,w*.16,.204,-.306,w*.42,.407,.22)
      b(a,trim,0,3.644,.082,w,.119,.209)
      label(a,String(118+i*2),-w*.22,2.411,-.415,.61,.27,blue,ivory,.53)
      display(a,w,i)
      const cols=Math.floor(w/2.2),gap=(w-1.2)/cols
      for(let j=0;j<cols;j++)for(let s=0;s<n-1;s++){
        const x=(j-(cols-1)/2)*gap,y=5.26+s*3.2
        b(a,trim,x,y+.946,.071,1.409,.191,.209)
        b(a,trim,x,y-.911,.081,1.31,.138,.218)
        b(a,rand()<.55?M.emissive(0xffb867,.61):0x282926,x,y,.004,.966,1.563,.006)
        if(rand()<.5)b(a,0xac906c,x,y+.569,.024,.945,.432,.019)
      }
      for(let j=0;j<w-.5;j+=.44)b(a,trim,j-w/2+.341,h-.105,.081,.17,.219,.24)
      cyl(a,alu,w/2-.245,h/2,.117,.058,h)
      b(a,colors[i],-1.9,h+.996,-5,1.062,1.59,1.22)
      b(a,black,-1.9,h+1.827,-5,1.188,.113,1.387)
      vent(a,1.41,h+.3,-2.8)
      if(i%2===0){
        cyl(a,alu,1.45,h+1.954,-6,.024,3.36)
        for(let u=0;u<5;u++)cyl(a,alu,1.45,h+3.6-u*.202,-6,.014,1.78-u*.182,'x')
      }
    }
  }

  function display(a,w,i){
    const len=w*.42,shop=group(a,null,w*.16,0,-.27)
    const base=[0x886443,0x664738,0x295854,0x245954,0x40333a,0x965233,0x344755,0x574633][i]
    const warm=M.emissive(0xfac987,.49)
    b(shop,base,0,.277,.02,len,.284,.074)
    b(shop,warm,0,1.447,-.012,len-.094,1.902,.026)
    for(const j of [-1,1]){
      const x=j*len*.25
      if(i===4){
        const suit=group(shop,null,x,.542,.055)
        cyl(suit,black,0,.395,0,.027,.79)
        shape(suit,j<0?blue:0x643126,0,0,0,[[-.257,.37],[-.209,.785],[-.332,1.07],[-.102,1.183],[.102,1.183],[.332,1.07],[.209,.785],[.257,.37]],.046)
        shape(suit,ivory,0,0,.047,[[-.118,1.177],[0,.811],[.118,1.177]],.008)
        b(suit,black,0,1.065,.061,.037,.197,.014)
        cyl(suit,0x865337,0,1.207,0,.073,.09)
      }else{
        for(let r=0;r<3;r++){
          const y=.54+r*.356
          b(shop,base,x,y,.066,len*.46,.044,.148)
          for(let t=-2;t<=2;t++){
            const u=x+t*len*.082,h=.135+rand()*.145
            if(i===5)cyl(shop,0xaa5d26,u,y+.074,.069,.099,.106,'y',12)
            else{
              b(shop,[blue,ivory,red,0x625042][Math.floor(rand()*4)],u,y+.022+h/2,.087,len*.057,h,.1)
              b(shop,gold,u,y+.08,.139,len*.045,.037,.006)
            }
          }
        }
      }
      b(shop,base,x,2.255,.035,len*.47,.281,.062)
      label(shop,[['WATCHES','REPAIRS'],['5¢','10¢'],['HOT COFFEE','LUNCH'],['SODA','PRESCRIPTIONS'],['SUITS','SHIRTS'],['HOT BREAD','PIES'],['HI-FI','REPAIR'],['CASH','CREDIT']][i][j<0?0:1],x,2.25,.067,len*.455,.26,base,ivory,.71)
    }
    for(const x of [-len*.49,0,len*.49])b(shop,black,x,1.437,.171,.046,2.03,.061)
    for(const y of [.467,2.43])b(shop,base,0,y,.159,len,.079,.084)
    add(shop,k.panel(len-.04,1.934,M.glass({opacity:.19})),0,1.447,.177)
    foot(a,0,.046,w,.671,.003)
  }
  function street(){
    const p=group(world,'street')
    b(p,tar,4,-.117,-15,200,.234,12)
    b(p,M.asphalt({seed:67,scale:1.2}),4,-.126,36,200,.252,90)
    b(p,tar,4,-.133,-65,200,.266,88)
    const yellow=M.paint(0xd29733,{wear:.8}), chalk=M.paint(0xe9dfbf,{wear:.82})
    for(let i=-40;i<40;i++){
      const x=i*2+1
      for(const j of [-1,1]){
        const cut=j===1&&i>=0&&i<=7
        if(!cut){
          b(p,cement,x,.072,-15+j*7.11,1.994,.144,1.78)
          add(p,k.kerb(1.994),x,.075,-15+j*6.11)
        }
        b(p,yellow,x,.001,-15+j*.12,1.994,.002,.092)
        b(p,cement,x,.0005,-15+j*5.86,1.994,.001,.275)
      }
      if(i%3===0)for(const z of [-11.54,-18.46])b(p,chalk,x,.002,z,2.91,.003,.087)
      if(i%6===0)for(const z of [-9.32,-20.68]){
        b(p,black,x,.004,z,.834,.007,.521)
        for(let t=-6;t<=6;t++)b(p,alu,x+t*.062,.01,z,.023,.006,.466)
      }
    }
    for(const x of [.25,15.75]){
      const edge=x<2?0:16, dir=x<2?1:-1
      shape(p,cement,edge,0,-9,[[0,0],[0,.149],[dir*.835,.014],[dir*.835,0]],1.995)
    }
    for(const x of [-10,-4,2,8,14,20,26])b(p,chalk,x,.002,-19.79,.087,.004,2.29)
    for(let i=0;i<450;i++){
      const x=rand()*72-30,z=rand()<.4?-15+(rand()-.5)*.39:-10-rand()*10
      b(p,0x373737,x,.004,z,.02+rand()*.272,.001,.004+rand()*.022).rotation.y=rand()*.35
    }
    for(const x of [-11,-8,12.5,15.4,18.3,21.2])b(p,chalk,x,.002,5.46,.086,.004,5.1)
    for(const x of [4.33,8.6])for(const z of [5.6,-1.4])b(p,chalk,x,.002,z,.093,.004,3.41)
    // Oil seeps through the aggregate in irregular lobes, with smaller satellite drops.
    const drops=k.rng(4821)
    for(const [x,z] of [[6.11,3.72],[7.13,1.03],[5.26,-3],[13.95,4.91],[1.62,2.51],[6.21,-18.94],[-3,-12]]){
      const stain=document.createElement('canvas')
      stain.width=stain.height=384
      const brush=stain.getContext('2d')
      for(let i=0;i<19;i++){
        const r=(.016+rand()**3*.21)*220
        brush.save()
        brush.translate(192+(rand()-.5)*220,192+(rand()-.5)*220)
        brush.scale(1,.42+rand()*.55)
        brush.rotate(rand()*pi)
        brush.beginPath()
        for(let t=0;t<48;t++){
          const theta=t*pi/24,radius=r*(.56+.31*drops()+.16*Math.sin(3*theta)+.107*Math.sin(7*theta))
          brush.lineTo(Math.cos(theta)*radius,Math.sin(theta)*radius)
        }
        brush.closePath()
        brush.fillStyle=i%2?'rgba(0,0,0,.43)':'rgba(0,0,0,.28)'
        brush.fill()
        brush.lineWidth=2;brush.strokeStyle='rgba(0,0,0,.14)';brush.stroke()
        for(let t=0;t<13;t++)brush.fillRect((drops()-.5)*r*3,(drops()-.5)*r*3,1+drops()*3,2)
        brush.restore()
      }
      const oil=new T.MeshBasicMaterial({map:new T.CanvasTexture(stain),color:0,transparent:true,depthWrite:false})
      add(p,new T.Mesh(new T.PlaneGeometry(1.746,1.746),oil),x,.003,z).rotation.x=-Q
    }
    for(let i=0;i<32;i++){
      let x=rand()*36-12,z=rand()*24-14,t=rand()*pi
      const pts=[],len=4+Math.floor(rand()*14)
      for(let n=0;n<len;n++){
        pts.push([x,.0006,z])
        t+=(rand()-.5)*1.6
        if(n===3)pipe(p,0x332e29,.003,[[x,.001,z],[x-.09,.001,z+.03],[x-.17,.001,z+.165]],4)
        x+=.113*Math.cos(t);z+=.113*Math.sin(t)
      }
      pipe(p,0x38332e,.003+rand()*.004,pts,len*2)
    }
    // One abrasion layer keeps overlapping wheel passes from building up opaque bands.
    const dirt=document.createElement('canvas')
    dirt.width=1536;dirt.height=1024
    const dc=dirt.getContext('2d'),noise=k.rng('paving'+seed)
    dc.scale(48,48)
    dc.translate(7,9)
    for(let i=0;i<2450;i++){
      const x=noise()*32-7,z=noise()*21-9,r=.04+noise()**4*1.64
      const spot=dc.createRadialGradient(x,z,0,x,z,r)
      spot.addColorStop(0,'rgba(0,0,0,.08)');spot.addColorStop(1,'transparent')
      dc.fillStyle=spot;dc.fillRect(x-r,z-r,2*r,2*r)
    }
    for(const x of [2.55,4.19,8.51,10.15,12.44,14.08]){
      for(let j=0;j<8;j++){
        const width=.38+rand()*.37,length=2+rand()*5,offset=x+rand()*.147
        const z=j*1.55-6.6
        dc.save()
        dc.translate(offset+Math.max(0,-z-2)**2*.063,z)
        dc.rotate(Math.max(0,-z-2)*.107)
        for(let n=0;n<46;n++){
          dc.fillStyle='rgba(0,0,0,.042)'
          dc.fillRect((noise()-.5)*width*.62,(noise()-.5)*length,.012+noise()*.036,.08+noise()*.81)
        }
        dc.restore()
      }
    }
    const dirtMat=new T.MeshBasicMaterial({map:new T.CanvasTexture(dirt),color:0,opacity:.44,transparent:true,depthWrite:false})
    add(p,new T.Mesh(new T.PlaneGeometry(32,1024/48),dirtMat),9,.0015,512/48-9).rotation.x=-Q
    for(const x of [-4,7,16]){
      cyl(p,black,x,.002,-14,.4,.004,'y',36)
      cyl(p,0x544c43,x,.007,-14,.357,.009,'y',36)
      for(let j=-5;j<=5;j++)b(p,black,x+j*.056,.013,-14,.018,.003,.62-j*j*.012)
    }
    for(const x of [1.94,2.56,3.18]){
      cyl(p,black,x,.003,-5.906,.247,.006)
      cyl(p,alu,x,.009,-5.906,.211,.01)
      cyl(p,x>3?red:gold,x,.016,-5.906,.11,.006)
    }
  }
  function cars(){
    const p=group(world,'cars')
    function park(x,z,rot,style,color,i){
      add(p,k.car({style,color,seed:97+i}),x,0,z,rot)
      const a=group(p,null,x,0,z,rot)
      foot(a,0,0,3.02,6.96)
      const bright=M.paint(0xd9d3bd,{metal:.23})
      const back=style==='wagon'?-1.97:style==='pickup'?-.098:-1.178
      for(const j of [-1,1]){
        const side=group(a,null,0,0,0,j*Q)
        for(const wz of [-1.42,1.48]){
          const x=-j*wz
          cyl(side,rubber,x,.34,.915,.326,.024,'z',32)
          cyl(side,style==='pickup'?0x454448:ivory,x,.34,.93,.263,.009,'z',32)
          cyl(side,black,x,.34,.936,.239,.009,'z',32)
          cyl(side,bright,x,.34,.947,.203,.018,'z',32)
          cyl(side,0x484946,x,.34,.96,.152,.016,'z',24)
          cyl(side,alu,x,.34,.972,.117,.021,'z',24)
          for(let t=0;t<6;t++)cyl(side,bright,x+.083*Math.sin(t*pi/3),.34+.083*Math.cos(t*pi/3),.986,.014,.013,'z',8)
          const arch=[]
          for(let t=0;t<=12;t++)arch.push([x+.374*Math.cos(t*pi/12),.34+.374*Math.sin(t*pi/12),.928])
          pipe(side,bright,.016,arch)
        }
        b(side,bright,0,.793,.922,4.71,.025,.029)
        b(side,bright,0,.353,.924,1.989,.039,.021)
        for(const z of [2.18,-2.18])b(side,z>0?gold:red,-j*z,.694,.93,.19,.062,.024)
        if(style==='wagon'){
          b(side,M.wood(0x8e532b),0,.602,.922,2.027,.314,.018)
          for(const u of [-1,1])b(side,M.wood(0x8e532b),u*2.062,.579,.924,.406,.269,.017)
        }
        const seams=style==='pickup'?[.77,-.153]:style==='coupe'?[.77,-.72]:[.77,-.215,-.963]
        for(const z of seams){
          b(side,0x353436,-j*z,.636,.936,.012,.525,.008)
          if(z<0)b(side,bright,-j*(z+.127),.832,.935,.162,.037,.033,.006)
        }
        const glass=0x293840
        const top=style==='coupe'?1.321:1.364
        const rearTop=style==='wagon'?-2.04:style==='pickup'?-.102:style==='coupe'?-.9:-1.013
        const points=[[back,.982],[rearTop,top],[.281,top],[.72,.982]].map(([u,v])=>[-j*u,v])
        shape(side,glass,0,0,.797,points,.014)
        // Keep the sky reflection inside the sloped edges of each window.
        const level=(y,l,r)=>l+(r-l)*(y-.982)/(top-.982)
        const edge=(y,right)=>[-j*(right?level(y,.72,.281):level(y,back,rearTop)),y]
        const band=(lo,hi,m)=>shape(side,m,0,0,.811,
          [edge(lo,false),edge(hi,false),edge(hi,true),edge(lo,true)],.003)
        band(1.142,top-.012,0x4d6064)
        band(1.091,1.141,0x3a4e54)
        band(top-.057,top-.016,0x72807b)
        for(const u of style==='pickup'?[.033]:[.033,-.811]){
          b(side,0x282827,-j*u,1.046,.815,.146,.112,.005)
          b(side,0x373636,-j*u,1.133,.816,.116,.078,.005)
        }
        pipe(side,bright,.009,[[-j*.381,.995,.817],[-j*.257,top-.012,.817]],4)
        for(let t=0;t<4;t++)
          pipe(side,bright,.014,[points[t].concat(.817),points[(t+1)%4].concat(.817)],3)
        if(style!=='pickup')b(side,bright,j*.21,1.168,.818,.052,top-.976,.021)
        if(style==='wagon')b(side,color,j*1.134,1.17,.82,.088,.391,.024)
        b(side,bright,-j*.562,.95,.951,.044,.12,.145)
        b(side,alu,-j*.562,1.019,1.033,.085,.112,.18,.022)
      }
      contact(a,0,0,2.92,6.26)
      for(const j of [-1,1])for(const u of [-1,1])contact(a,j*.836,u*1.45,.622,.779)
      if(style==='wagon')for(const j of [-1,1]){
        b(a,alu,j*.574,1.519,-.764,.036,.036,2.38)
        for(const z of [-1.86,.349])b(a,alu,j*.574,1.473,z,.051,.09,.06)
        b(a,alu,0,1.548,j*.84-.764,1.192,.024,.042)
      }
    }
    const styles=['coupe','sedan','pickup','sedan','wagon','coupe','sedan','pickup']
    const colors=[0x793129,0xcda659,0x3a6371,0xe2d8af,0x718665,0xaf4321,0x456a78,0xad966c]
    ;[-19,-13,-7,-1,11,17,23,29].forEach((x,i)=>park(x,-19.82+rand()*.15,-Q,styles[i],colors[i],i))
    park(19.71,5.46,pi,'sedan',0x712e27,16)
    park(-9.5,5.46,pi,'pickup',0x58837b,18)
  }
  function priceSign(p){
    const a=group(p,null,14.03,0,-5.46,-.23)
    foot(a,0,0,2.12,1.57)
    b(a,cement,0,.146,0,1.27,.292,.863,.042)
    b(a,blue,0,3.276,0,.336,6,.344,.025)
    b(a,alu,0,.326,0,.612,.069,.591,.016)
    b(a,alu,0,3.28,0,2.28,.052,.591)
    b(a,blue,0,4.013,0,2.534,1.431,.349)
    for(const j of [-1,1]){
      const side=group(a,null,0,0,0,j<0?pi:0)
      b(side,red,0,5.412,.263,3.346,1.11,.238,.055)
      label(side,'MERIDIAN',0,5.412,.383,3.232,.949,red,ivory,1.13,true)
      brand(side,0,6.434,.193,1.294)
      b(side,ivory,0,4.043,.268,2.59,1.507,.194,.028)
      for(const [n,name] of ['REGULAR','SUPER'].entries()){
        const y=4.4-.711*n
        b(side,blue,0,y,.373,2.53,.697,.027)
        print(side,0,y,.389,2.49,.664,(c,w,h)=>{
          c.fillStyle='#103d4c';c.fillRect(0,0,w,h)
          const ink=n?'#ffc350':'#fff0cc'
          type(c,name,284,136,119,ink,506)
          for(let t=0;t<2;t++){
            c.fillStyle='#092933';c.fillRect(566+142*t,9,138,254)
            type(c,t?(n?'9':'3'):'5',635+142*t,143,253,ink,131)
          }
          type(c,'9',933,74,124,ink,114)
          c.fillStyle=ink;c.fillRect(882,137,104,7)
          type(c,'10',934,207,110,ink,112)
        },.81,1024,272)
      }
      b(side,alu,0,1.084,.181,.297,.585,.026,.009)
      b(side,blue,0,1.082,.196,.253,.542,.012)
      for(const u of [-1,1])for(const v of [-1,1])
        cyl(side,alu,u*.107,1.084+v*.24,.205,.011,.009,'z',6)
      label(side,'118',0,2.042,.173,.303,.175,ivory,blue,.47)
      for(const y of [.52,3.185])b(side,alu,0,y,.175,.371,.044,.038)
      for(const u of [-1,1]){
        b(side,alu,u*.224,.341,.225,.053,.098,.053)
        cyl(side,chrome,u*.224,.404,.225,.039,.036,'y',6)
        b(side,alu,u*.538,3.067,.082,1.013,.065,.052).rotation.z=u*.458
      }
    }
  }
  function serviceYard(p){
    // The rear apron faces the road. Leave the middle open for vehicles.
    const a=group(p,null,12.98,0,10.61,pi)
    b(a,cement,0,.064,0,3.63,.128,1.19,.04)
    foot(a,0,0,5.6,2.16)
    for(const j of [-1,1]){
      const x=j*1.518
      cyl(a,gold,x,.595,.27,.069,.944)
      for(const y of [.784,.921])cyl(a,black,x,y,.27,.07,.069)
    }
    b(a,enamel,0,.782,0,.683,1.309,.558,.047)
    b(a,cream,0,1.563,0,.842,.706,.61,.065)
    cyl(a,black,0,1.57,.312,.264,.045,'z',32)
    cyl(a,ivory,0,1.57,.338,.231,.012,'z',32)
    for(let i=0;i<21;i++){
      const tick=group(a,null,0,1.57,.349)
      tick.rotation.z=(i-10)*.21
      b(tick,black,0,.185,0,.012,.045,.007)
    }
    b(a,red,.055,1.62,.358,.158,.019,.009).rotation.z=.71
    label(a,'AIR',0,1.119,.282,.554,.216,ivory,red,.45,true)
    label(a,'WATER',0,.513,.282,.529,.148,blue,ivory,.38)
    for(const j of [-1,1]){
      cyl(a,alu,j*.437,1.139,0,.049,.237,'x')
      for(let l=0;l<3;l++){
        const x=j*(.417+l*.047)
        pipe(a,j<0?rubber:0x204e42,.021,[[x,1.191,0],[x,.964,.249],[x,.31,.185],[x,.241,-.106],[x,.9,-.254],[x,1.191,0]],36)
      }
    }
    const drums=group(p,null,-1.978,0,9.77,pi)
    for(let i=0;i<3;i++){
      const x=(i-1)*.678
      contact(drums,x,0,1.07,1.09)
      cyl(drums,i===1?blue:red,x,.449,0,.29,.897)
      for(const y of [.026,.302,.613,.892])cyl(drums,alu,x,y,0,.298,.022)
      cyl(drums,black,x+.136,.913,0,.046,.023)
      label(drums,'MERIDIAN',x,.451,.282,.339,.103,ivory,red,.21)
    }
    for(const x of [-4.76,2.835,16.07]){
      const sign=group(p,null,x,1.018,11.33,pi)
      label(sign,x>10?['CUSTOMER','PARKING']:['NO PARKING','KEEP CLEAR'],0,0,0,1.109,.544,ivory,red,.26,true)
    }
  }
  function warehouseFace(p,x,z,r,w,h,variant){
    const f=group(p,null,x,0,z,r)
    const trim=variant%2?0x918272:0x786b60
    b(f,trim,0,h-.147,.081,w,.236,.189)
    b(f,black,0,h+.02,.086,w+.04,.087,.23)
    b(f,trim,0,.29,.046,w,.58,.094)
    for(const j of [-1,1]){
      b(f,trim,j*(w/2-.23),h/2,.08,.352,h,.164)
      cyl(f,alu,j*(w/2-.542),h/2,.109,.071,h)
    }
    for(let y=1.93;y<h-.99;y+=3.07){
      for(const u of [-1,0,1]){
        const xx=u*w*.289
        b(f,black,xx,y,.067,1.58,1.995,.137)
        b(f,(Math.round(y)+u+variant)%4===0?M.emissive(0xf2bf81,.51):0x25323b,xx,y,.141,1.439,1.837,.016)
        for(const j of [-1,1]){
          b(f,0x4e4740,xx+.239*j,y,.169,.038,1.886,.048)
          b(f,0x4e4740,xx,y+.306*j,.172,1.511,.048,.054)
          b(f,trim,xx,y+1.012*j,.093,1.79,.13,.213)
        }
      }
    }
  }
  function fireEscape(p,x,z,h){
    const f=group(p,null,x,0,z,pi)
    const iron=0x383734
    for(let y=3.98;y<h-1;y+=3){
      b(f,iron,0,y,.533,4.361,.131,1.083)
      for(const j of [-1,1]){
        b(f,iron,0,y+.702+j*.327,1.023,4.36,.038,.044)
        b(f,iron,j*2.141,y+1.021,.519,.038,.048,1.038)
        for(let i=0;i<6;i++)b(f,iron,j*2.141,y+.53,i*.198,.033,1,.034)
        pipe(f,iron,.038,[[j*1.872,y-.873,0],[j*1.872,y,1]],3)
        b(f,iron,1.42+.281*j,y-1.434,1.095,.038,3,.048)
      }
      for(let i=0;i<25;i++)b(f,iron,-2.141+i*.1784,y+.519,1.02,.027,1.021,.034)
      for(let i=0;i<10;i++)b(f,iron,1.42,y-i*.29,1.095,.575,.031,.04)
    }
  }
  function streetFurniture(p){
    const cast=M.paint(0x536464,{metal:.35,rough:.54})
    for(const x of [-19,-13,-7,-1,11,17,23,29]){
      const a=group(p,null,x-1.91,.145,-21.37)
      cyl(a,cast,0,.064,0,.093,.128)
      cyl(a,alu,0,.608,0,.036,1.102)
      b(a,cast,0,1.142,0,.164,.323,.124,.019)
      cyl(a,cast,0,1.342,0,.134,.138,'z',16)
      cyl(a,ivory,0,1.342,.072,.104,.013,'z',16)
      b(a,red,0,1.367,.081,.139,.065,.014)
      b(a,black,0,1.145,.069,.074,.019,.012)
      cyl(a,alu,0,1.061,.073,.029,.039,'z',8)
      foot(a,0,0,.38,.38)
    }
    for(const x of [-3.11,17.34]){
      const a=group(p,null,x,.145,-8.467)
      foot(a,0,0,.759,.726)
      cyl(a,black,0,.053,0,.212,.106)
      cyl(a,enamel,0,.39,0,.152,.666)
      cyl(a,enamel,0,.49,0,.096,.506,'x')
      for(const j of [-1,1]){
        cyl(a,red,j*.242,.49,0,.113,.077,'x')
        cyl(a,alu,j*.293,.49,0,.047,.04,'x',6)
      }
      for(const y of [.156,.681])cyl(a,red,0,y,0,.18,.063)
      cyl(a,gold,0,.738,0,.16,.071)
      add(a,new T.Mesh(new T.SphereGeometry(.158,16,8,0,2*pi,0,Q),enamel),0,.771,0)
      cyl(a,alu,0,.943,0,.046,.066,'y',6)
      pipe(a,black,.007,[[-.249,.464,.081],[-.17,.227,.182],[.113,.209,.195],[.237,.464,.086]])
    }
    const post=group(p,null,20,.15,-8.56,0)
    for(const y of [1.648,2.182])b(post,alu,0,y,0,.218,.045,.216,.009)
    label(post,['NO PARKING','TO CORNER'],0,1.906,.105,.484,.647,ivory,red,.36,true,.032)
  }
  function yardGate(p){
    // Twin framed leaves, opening toward the service alley.
    const a=group(p,null,5.67,0,11.38,pi)
    for(const j of [-1,1]){
      const leaf=group(a,null,j*.944,0,0)
      for(const u of [-1,1])b(leaf,0x6c4830,u*.823,.918,.082,.097,1.548,.076)
      b(leaf,0x6c4830,-j*.911,.918,.005,.058,1.548,.091)
      for(const y of [.337,1.497]){
        b(leaf,black,j*.789,y,.115,.466,.074,.067)
        cyl(leaf,alu,j*.942,y,.166,.04,.169)
        for(const t of [.62,.728,.841])cyl(leaf,alu,j*t,y,.153,.014,.015,'z',6)
      }
      const brace=b(leaf,0x916847,0,.93,.106,2.03,.116,.072)
      brace.rotation.z=-j*.609
      b(leaf,alu,-j*.776,.917,.141,.072,.238,.068,.011)
    }
    b(a,black,0,.845,.179,.485,.067,.038)
    b(a,alu,0,.792,.21,.093,.116,.055,.01)
    foot(a,0,0,5.28,.54)
  }
  function surroundings(){
    const p=group(world,'surroundings')
    priceSign(p)
    serviceYard(p)
    streetFurniture(p)
    yardGate(p)
    for(const [x,z] of [[-12,-21.43],[1,-21.43],[18,-21.43],[20,-8.56],[-5,-8.56],[32,-21.43]])
      add(p,k.streetLamp({lit:x!==-12&&x!==32}),x,.15,z,z>-15?pi:0)
    add(p,k.trafficSignal(),-9,.15,-21.58)
    add(p,k.trafficSignal({state:'red'}),23,.15,-8.58,pi)
    for(const z of [-7.46,13.36]){
      const base=z<0?.144:0
      for(let x=-40;x<=56;x+=16){
        if(z<0&&x===8)continue
        add(p,k.pole({transformer:x%32===-8||x===24}),x,base,z,Q)
        if(x===-40)continue
        const step=z<0&&x===24?32:16
        for(let j=0;j<5;j++){
          const y=base+8.26-(j<3?0:.65),zz=z+[.9,0,-.9,.9,-.9][j]
          add(p,k.cable([x-step+.1,y,zz],[x+.1,y,zz],{sag:step*.041+j*.037,radius:.013}))
        }
      }
    }
    function tree(x,z,h,n){
      const a=add(p,k.tree({height:h,seed:n}),x,0,z)
      contact(a,0,0,3.3,3.3)
      const crown=a.children.find(o=>o.isInstancedMesh)
      const matrix=new T.Matrix4(),twig=new T.Object3D(),pos=new T.Vector3(),tint=new T.Color()
      const leaves=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),
        new T.MeshStandardMaterial({roughness:.94}),crown.count*9)
      for(let i=0;i<crown.count;i++){
        crown.getMatrixAt(i,matrix)
        pos.setFromMatrixPosition(matrix)
        for(let j=0;j<9;j++){
          const u=rand()*pi*2, v=rand()*2-1, r=h*.115*Math.sqrt(1-v*v)
          twig.position.set(pos.x+r*Math.cos(u),pos.y+v*h*.091,pos.z+r*Math.sin(u))
          twig.rotation.set(rand(),u,v)
          twig.scale.set(.058*h,.036*h,.052*h)
          twig.updateMatrix()
          leaves.setMatrixAt(i*9+j,twig.matrix)
          leaves.setColorAt(i*9+j,tint.setHex([0x365135,0x355730,0x506338,0x60703f][j%4]))
        }
      }
      a.add(leaves)
    }
    for(const x of [-17,-13,-10,-6,-3,2,8,15,20,24,29,35]){
      tree(x,x>=8?20.25:17.89+rand()*2,x>=8?4.3:5.8+rand()*2.4,467+x)
      if(x< -10||x>20)tree(x,-4.4,6+rand()*4,89+x)
    }
    for(let i=-10;i<=10;i++){
      const x=i*1.89
      if(i!==3){
        b(p,M.wood(),x,1,11.38,.136,2,.147)
        b(p,0x594734,x,2.015,11.38,.164,.034,.164,.006)
      }
      b(p,0x715032,x+.944,1.719,11.38,1.751,.052,.143)
      for(const u of [-1,1])for(const y of [.337,1.497])
        cyl(p,alu,x+.944+.771*u,y,11.289,.013,.022,'z',6)
      for(let j=1;j<10;j++)b(p,0x412a20,x+.068+j*.1753,.909,11.332,.009,1.576,.008)
      b(p,M.wood(),x+.943,.908,11.38,1.753,1.576,.091)
      for(const y of [.337,1.497])b(p,0x513d2b,x+.943,y,11.32,1.858,.091,.052)
    }
    b(p,M.wood(),20.79,1,11.38,.136,2,.147)
    for(const z of [-46,27,46])for(let i=-8;i<=8;i++){
      const x=i*9,h=3+rand()*(z===27?5:9)
      b(p,i%2?0x564945:0x656157,x,h/2,z,8.87,h,10)
      b(p,black,x,h+.125,z,8.99,.25,10.23)
      if(z===27){
        if(h>5&&i%2===0)fireEscape(p,x,z-5,h)
        if(i%3===1){
          b(p,0x746354,x-1,h+.693,z,2.161,1.02,1.821)
          b(p,black,x-1,h+1.275,z,2.35,.15,2.04)
        }
        b(p,0x917e6b,x,h-.24,z-5.1,8.94,.21,.26)
        for(let t=1.9;t<h-.5;t+=3)for(let u=-3;u<=3;u+=2){
          b(p,0x796555,x+u,t-.68,z-5.1,1.15,.11,.25)
          b(p,0x362d26,x+u,t,z-5.058,.058,1.242,.078)
          b(p,0x362d26,x+u,t+.17,z-5.058,.923,.067,.078)
        }
        for(const u of [-4.15,4.15])cyl(p,alu,x+u,h*.5,z-5.087,.069,h)
        cyl(p,alu,x-2,h+.984,z,.039,1.957)
        for(let t=0;t<3;t++)cyl(p,alu,x-2,h+1.9-t*.24,z,.022,1.6-t*.263,'x')
      }
      b(p,0x635555,x+2,h+1,z,.97,2,1.29)
      b(p,black,x+2,h+2.058,z,1.084,.123,1.39)
      if(z===46&&Math.abs(i)<=5){
        b(p,0x90796b,x,h-.181,z-5.033,8.88,.214,.124)
        for(const j of [-1,1])b(p,0x736254,x+j*4.17,h/2,z-5.041,.218,h,.139)
      }
      for(const j of [-1,1])for(let t=1.9;t<h-.5;t+=3)for(let u=-3;u<=3;u+=2)
        b(p,rand()<.33?M.emissive(0xe0a560,.63):0x272627,x+u,t,z+5.01*j,.884,1.212,.049)
    }
    for(const j of [-1,1])for(let i=0;i<6;i++){
      const x=6+j*(36+i*9),h=4+rand()*6
      b(p,0x615453,x,h/2,-.56,8.91,h,12)
      warehouseFace(p,x,-6.56,pi,8.91,h,i)
      if(!i)warehouseFace(p,x-j*4.455,-.56,-j*Q,12,h,1)
      warehouseFace(p,x+j*6,-23,0,8.92,h,i+1)
      if(i%2===0)vent(p,x,h,-2)
      b(p,0x564545,x+j*6,h/2,-28,8.92,h,10)
    }
  }
  // Merge static triangles in the coordinates of their nearest named zone.
  // Leave stocked instancers, lights and their targets in their original hierarchies.
  function batch(){
    world.updateMatrixWorld(true)
    const buckets=new Map()
    world.traverse(o=>{
      if(!o.isMesh||o.isInstancedMesh||Array.isArray(o.material))return
      let a=o.parent
      while(a!==world&&!a.userData.id)a=a.parent
      const key=a.id+'-'+o.material.id
      if(!buckets.has(key))buckets.set(key,{a,items:[]})
      buckets.get(key).items.push(o)
    })
    for(const {a,items} of buckets.values()){
      if(items.length<2)continue
      const inverse=a.matrixWorld.clone().invert()
      const geos=items.map(o=>{
        const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone()
        g.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse,o.matrixWorld))
        return g
      })
      const geo=mergeGeometries(geos,false)
      if(!geo)continue
      const mesh=new T.Mesh(geo,items[0].material)
      mesh.userData.noShadow=items.every(o=>o.userData.noShadow)
      a.add(mesh)
      for(const o of items)o.removeFromParent()
    }
  }
  street()
  shop()
  canopy()
  islands()
  cinema()
  block()
  cars()
  surroundings()
  batch()
  return world
}
