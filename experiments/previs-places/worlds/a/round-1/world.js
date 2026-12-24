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
  fade.addColorStop(0,'#080708cc');fade.addColorStop(.6,'#09080785');fade.addColorStop(1,'#09080700')
  sc.fillStyle=fade;sc.fillRect(0,0,128,128)
  const shade=new T.MeshBasicMaterial({map:new T.CanvasTexture(shadowCanvas),transparent:true,depthWrite:false})
  function contact(p,x,z,w,d,y=.004){
    add(p,new T.Mesh(new T.PlaneGeometry(w,d),shade),x,y,z).rotation.x=-Q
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
        add(p,k.panel(w,1.817,M.glass({opacity:.14})),x,1.301,0)
      }
      b(p,alu,x,2.235,0,w,.05,.12)
      add(p,k.panel(w,.3,M.glass({opacity:.22})),x,2.41,0)
    }
    const door=group(p,'shop.door',0,.09,-.084)
    add(door,k.panel(.89,1.94,M.glass({opacity:.2})),0,1.107,0)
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
    label(door,'OPEN',0,1.446,.014,.48,.19,red,ivory,.85,true)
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
    add(p,k.bin(),1.48,0,.39)
    const phone=add(p,k.payPhone(),4.14,0,.51)
    b(phone,alu,0,1.35,-.34,.66,.42,.038)
    b(phone,alu,0,1.385,-.183,.156,.191,.016)
    for(let i=0;i<3;i++)for(let j=0;j<4;j++)
      b(phone,black,(i-1)*.039,1.441-j*.037,-.171,.03,.025,.01)
    pipe(phone,rubber,.007,[[-.12,1.3,-.21],[-.157,.843,-.112],[-.05,.824,-.154],[.037,1.167,-.221]])
  }
  function interior(p){
    const a=group(p,'shop.shelves',0,.09,0)
    for(let i=0;i<5;i++)add(a,k.shelf(1.67,1.96,.48,{rows:5,seed:i+31}),-4.15+1.76*i,0,-6.51)
    for(const x of [-3.93,-2.22,2.63]){
      add(a,k.shelf(1.56,1.36,.42,{seed:Math.floor(500+x*18)}),x,0,-1.08)
      add(a,k.shelf(1.56,1.55,.42,{seed:Math.floor(300+x*18)}),x,0,-3.49)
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
    for(const x of [-4,-.63,2.7])for(const z of [-1.57,-4.75])
      add(a,k.tubeLight(2.1,{intensity:15,color:0xfff6dc}),x,2.91,z)
    b(a,M.wood(),-.14,.48,-3.09,2.43,.96,.71)
    b(a,cream,-.14,.986,-3.09,2.55,.055,.8,.015)
    b(a,alu,.53,1.15,-3.09,.45,.27,.41,.025)
    label(a,'0 0 0',.53,1.215,-2.88,.31,.091,black,ivory)
    for(const x of [-4.7,-1.2,2.1]){
      b(a,blue,x,2.35,-6.735,.84,.55,.13)
      label(a,x< -2?'BATTERIES':x<0?'ALIGNMENT':'SERVICE',x,2.35,-6.67,.81,.51,red,ivory,.35)
    }
    const clock=group(a,null,.25,2.36,-6.754)
    cyl(clock,red,0,0,0,.36,.1,'z',48)
    cyl(clock,M.emissive(ivory,.45),0,0,.052,.33,.01,'z',48)
    for(let i=0;i<60;i++){
      const t=group(clock);t.rotation.z=i*pi/30
      b(t,black,0,.29,.061,i%5?.004:.018,i%5?.018:.05,.006)
    }
    for(const [r,l] of [[1.85,.16],[-2.38,.249]]){
      const h=group(clock);h.rotation.z=r;b(h,black,0,l/2,.07,.022,l,.012)
    }
    // Suspended clock visible from the apron
    const copy=clock.clone()
    add(a,copy,-2.62,2.005,-1.17);copy.scale.setScalar(.73)
    b(a,alu,-2.62,2.56,-1.17,.04,.7,.04)
  }
  function freezer(p){
    const a=group(p,'shop.freezer',2.8,0,.55)
    contact(a,0,0,1.94,1.36)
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
      label(end,['BAGGED','ICE'],0,.892,0,.74,.58,0x137497,ivory,.45,true)
      for(let i=0;i<8;i++)b(end,alu,0,.21+i*.036,.006,.63,.02,.023)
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
        if(!l)b(can,i%2?ivory:red,0,.081,.053,.041,.022,.002).rotation.z=.35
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

  function register(p,values,price){
    b(p,rubber,0,1.323,.304,.84,.579,.017,.008)
    b(p,alu,0,1.323,.318,.823,.562,.021,.01)
    print(p,0,1.323,.329,.791,.529,(c,w,h)=>{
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
        type(c,'.',i?625:737,y+28,114,'#f98453',34)
      }
      c.fillStyle='#233632';c.fillRect(0,470,w,214)
      type(c,'PRICE PER',204,545,40,'#fff9db',312)
      type(c,'GALLON',204,596,40,'#fff9db',312)
      c.fillStyle='#e8dfc4';c.fillRect(397,494,571,159)
      type(c,price+'  9/10 ¢',681,581,117,'#241e18',535,'bold monospace')
    },.54,1024,684)
    add(p,k.panel(.795,.533,M.glass({opacity:.064})),0,1.323,.337)
    for(const j of [-1,1]){
      b(p,chrome,j*.406,1.323,.333,.013,.548,.014,.004)
      b(p,chrome,0,1.323+j*.274,.333,.82,.012,.014,.004)
    }
  }
  function pump(id,x,z,no,premium,values){
    const p=group(world,id,x,.15,z)
    contact(p,0,0,1.55,1.09,.003)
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
        label(s,'RESET',0,1.119,.476,.162,.057,blue,ivory)
      }
    }
    // Swivel, hose and trigger assembly on the east cheek.
    const a=group(p,null,0,0,0,Q)
    cyl(a,chrome,.154,1.285,.514,.055,.091,'z',8)
    pipe(a,alu,.031,[[.154,1.285,.549],[.154,1.277,.638],[.154,1.197,.659]])
    cyl(a,black,.154,1.16,.659,.039,.108)
    pipe(a,rubber,.023,[[.154,1.136,.659],[.181,.87,.701],[.224,.31,.746],[.174,.124,.743],[-.055,.082,.72],[-.203,.203,.696],[-.194,.496,.658],[-.144,.862,.613]],64)
    for(let i=0;i<8;i++)cyl(a,black,.154,1.112+i*.012,.659,.041,.005)
    b(a,rubber,-.117,1.159,.49,.193,.446,.036,.016)
    b(a,alu,-.117,.974,.542,.184,.039,.142,.009)
    pipe(a,chrome,.019,[[-.117,1.332,.503],[-.117,1.32,.57],[-.117,1.23,.643]])
    b(a,premium?gold:red,-.117,1.186,.648,.105,.157,.11,.026)
    pipe(a,rubber,.037,[[-.117,1.145,.657],[-.138,1.022,.654],[-.144,.898,.615]])
    pipe(a,alu,.012,[[-.117,1.15,.603],[-.117,1.05,.535],[-.136,.963,.548],[-.144,.934,.611]])
    pipe(a,alu,.009,[[-.117,1.13,.617],[-.134,1.059,.595],[-.141,.985,.584]])
    cyl(a,chrome,-.144,.887,.615,.036,.081,'y',8)
  }
  function islands(){
    const p=group(world,'islands')
    for(const [x,z,w] of [[6.4,5.6,2.63],[6.5,-1.4,4.05]]){
      contact(p,x,z,w*1.42,1.92)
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
      label(a,'WASH',0,.245,.153,.17,.073,ivory,blue)
    }
    add(p,k.bin(),9.78,0,-1.48)
    pump('pump.near',6.4,5.6,3,false,['00684','12690'])
    pump('pump.far.1',5.6,-1.4,1,false,['00402','07458'])
    pump('pump.far.2',7.4,-1.4,2,true,['00930','15526'])
  }
  function canopy(){
    const p=group(world,'canopy',5.95,3.6,2.5)
    b(p,cream,0,.205,0,11.06,.41,12.96)
    b(p,tar,0,.416,0,11.04,.012,12.94)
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
        b(l,cream,x,-.05,z,.34,.031,2.48,.01)
        add(l,k.tubeLight(2.36,{intensity:25,color:0xcaffeb}),x,-.065,z,Q)
      }
    }
    let n=0
    for(const z of [-2.6,8.4])for(const x of [3.6,9.8]){
      const a=group(world,'column.'+(++n),x,0,z)
      contact(a,0,0,1.35,1.47)
      b(a,cement,0,.087,0,.737,.174,.936,.063)
      b(a,alu,0,.198,0,.46,.049,.46,.009)
      b(a,cream,0,1.81,0,.28,3.18,.28,.014)
      for(const i of [-1,1])for(const j of [-1,1])cyl(a,chrome,i*.185,.245,j*.185,.026,.051,'y',6)
      for(const [y,h,m] of [[.52,.58,red],[.87,.034,gold],[3.31,.201,alu]])b(a,m,0,y,0,.293,h,.293,.01)
      cyl(a,alu,-.152,1.819,0,.018,3.16)
      b(a,alu,-.161,1.184,0,.079,.229,.147,.011)
      if(n<3)label(a,['NO','SMOKING'],0,1.6,.142,.263,.241,ivory,red,.23,true)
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
        b(p,red,x,.316,-1.278,1.013,.519,.049)
        b(p,gold,x,1.03,-1.273,1.026,.046,.075)
        label(p,'V',x,.326,-1.253,.28,.268,red,ivory,.5)
      }
      // glazed ticket booth at the edge of the recess
      b(p,tile,j*2.58,.529,-.542,.63,1.058,1.54,.047)
      b(p,alu,j*2.58,1.081,-.544,.733,.066,1.65)
      b(p,M.glass({opacity:.34}),j*2.58,1.81,.146,.61,1.398,.06)
      b(p,tile,j*2.58,2.747,-.54,.62,.5,1.54)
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
      label(a,r?'VESPER':'THE VESPER',0,1.622,.001,r?w-.073:4.88,.458,blue,ivory,1.28)
      if(!r){
        print(a,0,.689,.009,10.12,1.104,(c,w,h)=>{
          c.fillStyle='#ffe3a2';c.fillRect(0,0,w,h)
          for(let i=1;i<=2;i++){
            c.fillStyle='#ad874f';c.fillRect(0,i*80,2048,2)
          }
          for(const [i,t] of ['NOW SHOWING','THE LONG WAY','HOME'].entries())
            type(c,t.split('').join(' '),1024,43+i*80,i?77:58,i?'#23191c':'#9f1c17',1850)
          for(const x of [200,1848])type(c,'★',x,125,150,'#b42119',194)
        },1.1,2048,240)
      }else label(a,['THE LONG','WAY HOME'],0,.69,.005,w,1.08,ivory,black,1.1)
    }
    for(const j of [-1,1]){
      for(let i=-6;i<=6;i++)cyl(p,glow,i*.719,2.968,.73+j*.48,.087,.034)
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
      label(a,[...'VESPER'],0,3.706,.003,w-.42,7.19,0x62201d,0xffda85,1.55)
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
      const a=group(p,null,x,.072,-8)
      b(a,cement,0,0,0,.512,.036,1.98).rotation.z=x<2?-.283:.283
    }
    for(const x of [-10,-4,2,8,14,20,26])b(p,chalk,x,.002,-19.79,.087,.004,2.29)
    for(let i=0;i<450;i++){
      const x=rand()*72-30,z=rand()<.4?-15+(rand()-.5)*.39:-10-rand()*10
      b(p,0x373737,x,.004,z,.02+rand()*.272,.001,.004+rand()*.022).rotation.y=rand()*.35
    }
    for(const x of [-11,-8,12.5,15.4,18.3,21.2])b(p,chalk,x,.002,5.46,.086,.004,5.1)
    for(const x of [4.33,8.6])for(const z of [5.6,-1.4])b(p,chalk,x,.002,z,.093,.004,3.41)
    for(const [x,z] of [[6.11,3.72],[7.13,1.03],[5.26,-3],[13.95,4.91],[1.62,2.51],[6.21,-18.94],[-3,-12]]){
      for(let i=0;i<19;i++){
        const r=.016+rand()**3*.21
        const stain=cyl(p,i%2?0x242222:0x292628,x+rand()-.5,.001+i*.00011,z+rand()-.5,r,.001,'y',9)
        stain.scale.z=.42+rand()*.55
        stain.rotation.y=rand()*pi
      }
    }
    for(let i=0;i<46;i++){
      const x=rand()*40-14,z=rand()*25-13
      const pts=[]
      for(let t=0;t<8;t++)pts.push([x+t*.157,.001,z+t*.096+rand()*.157])
      pipe(p,0x222122,.006,pts,12)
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
    b(a,cement,0,.146,0,1.27,.292,.863,.042)
    b(a,blue,0,3.276,0,.336,6,.344,.025)
    for(const j of [-1,1]){
      const side=group(a,null,0,0,0,j<0?pi:0)
      b(side,red,0,5.412,.263,3.346,1.11,.238,.055)
      label(side,'MERIDIAN',0,5.412,.383,3.232,.949,red,ivory,1.13,true)
      brand(side,0,6.434,.193,1.294)
      b(side,ivory,0,4.043,.268,2.59,1.507,.194,.028)
      label(side,'REGULAR   53 ⁹',0,4.379,.367,2.513,.739,blue,ivory,.87)
      label(side,'SUPER       59 ⁹',0,3.671,.367,2.513,.622,blue,gold,.88)
    }
  }
  function surroundings(){
    const p=group(world,'surroundings')
    priceSign(p)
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
    for(const x of [-17,-13,-10,-6,-3,2,8,15,20,24,29,35]){
      add(p,k.tree({height:6+rand()*5,seed:467+x}),x,0,15.77+rand()*2)
      if(x< -10||x>20)add(p,k.tree({height:6+rand()*4,seed:89+x}),x,0,-4.4)
    }
    for(let i=-10;i<=10;i++){
      const x=i*1.89
      b(p,M.wood(),x,1,11.38,.136,2,.147)
      b(p,M.wood(),x+.943,.908,11.38,1.753,1.576,.091)
      for(const y of [.337,1.497])b(p,0x513d2b,x+.943,y,11.32,1.858,.091,.052)
    }
    for(const z of [-46,27,46])for(let i=-8;i<=8;i++){
      const x=i*9,h=3+rand()*9
      b(p,i%2?0x564945:0x656157,x,h/2,z,8.87,h,10)
      b(p,black,x,h+.125,z,8.99,.25,10.23)
      b(p,0x635555,x+2,h+1,z,.97,2,1.29)
      for(const j of [-1,1])for(let t=1.9;t<h-.5;t+=3)for(let u=-3;u<=3;u+=2)
        b(p,rand()<.33?M.emissive(0xe0a560,.63):0x272627,x+u,t,z+5.01*j,.884,1.212,.049)
    }
    for(const j of [-1,1])for(let i=0;i<6;i++){
      const x=6+j*(36+i*9),h=4+rand()*6
      b(p,0x615453,x,h/2,-.56,8.91,h,12)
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
