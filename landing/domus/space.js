import {roofProfile} from './section.js';
// Millimetres in XY plan space become metres in Three's XZ plane.
// Only the measured boxes carry IDs. Landscape and joinery are illustrations.
import * as T from './three.module.js';

export function space(canvas,model,readout,t){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.65));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  const floor=model.levels[1].origin[2]/1000;
  const {clear,low,high}=model.basis.section;
  const soffit=clear*.3048,peak=floor+high*.3048,eave=floor+low*.3048;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(42,1,.045,220);
  const sky=new T.HemisphereLight(0xfff7df,0xcab69c,1.65);
  const sun=new T.DirectionalLight(0xffedd4,2.25);
  sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera,{left:-26,right:26,bottom:-26,top:26,near:.1,far:120});
  sun.shadow.camera.updateProjectionMatrix();sun.shadow.normalBias=.025;sun.shadow.bias=-.00015;
  sun.target.position.set(20,0,10);
  const lantern=new T.PointLight(0xffb564,0,22,1.5);
  lantern.position.set(24,3,10);
  scene.add(sky,sun,sun.target,lantern);
  const cube=new T.BoxGeometry(),plaster=new T.MeshStandardMaterial({roughness:.89});
  const shapes=[],plants=new T.Group();scene.add(plants);
  const palette={wall:0xfff1d7,door:0x99532d,window:0x78a6ac,garage:0x965430,hatch:0x846345,
    column:0xf1d7af,deck:0xe8c499,water:0x327984,electrical:0xa07851,hvac:0x93a6a2,thermal:0xb65732};
  const box=(x,z,y,w,d,h,color,l=0,id='',system='',roof=false)=>shapes.push({x,z,y,w,d,h,color,l,id,system,roof});
  box(-.12,-.12,-.18,38.26,20.06,.16,0xb38c65);
  // Floor joints, under the planting bed and pool. Keep the presentation
  // details separate from measured solids and never add them to the takeoff.
  for(let x=.4;x<38;x+=.4)box(x,0,-.021,.009,19.8,.004,0xe3cda5);
  for(let z=.4;z<19.8;z+=.4)box(0,z,-.022,38,.009,.004,0xe3cda5);
  box(.3,.3,-.025,11.1,14.35,.04,0x8b9c60);
  box(22.073,8.065,-.03,5.893,3.683,.075,0x448e88);
  for(let i=0;i<2;i++){
    box(21.88,7.86+i*3.89,0,6.29,.2,.14,0xe8cda4);
    box(21.88+i*6.09,8.06,0,.2,3.69,.14,0xe8cda4);
  }
  const systems=['water','thermal','electrical','hvac'];
  for(const c of model.components){
    if(!c.box)continue;
    const l=Number(c.level==='L2'),o=model.levels[l].origin;
    const [x,z,y,w,d,h]=c.box.map((n,i)=>(n+(o[i]||0))/1000);
    const base=[palette[c.family],l,c.id];
    if(c.opening){
      const horizontal=w>d,span=Math.max(w,d),depth=Math.min(w,d);
      const insert=(a,b,u,v,thick,paint,offset=0)=>box(
        x+(horizontal?a:(depth-thick)/2+offset),z+(horizontal?(depth-thick)/2+offset:a),y+b,
        horizontal?u:thick,horizontal?thick:u,v,paint,l,c.id);
      const wood=0x6b3824, glass=['window','hatch'].includes(c.family);
      for(const a of [0,span-.066])insert(a,0,.066,h,.165,wood);
      insert(0,h-.075,span,.075,.165,wood);
      if(c.family==='hatch')continue;
      insert(.06,.01,span-.12,h-.09,.055,base[0]);
      if(glass){
        insert(0,0,span,.08,.16,wood);
        insert(0,h*.52,span,.04,.1,wood);
        insert(span/2-.03,0,.06,h,.115,wood);
      }else{
        for(let i=1;i<span/.2;i++)insert(.2*i,0,.014,h,.065,wood);
        for(const k of [.12,.84])insert(.04,k*h,span-.08,.1,.082,wood);
      }
    }else{
      box(x,z,y,w,d,h,...base,systems.includes(c.family)?c.family:'');
      // Rendering 7, option 1. The dark face trim stays outside the clear
      // opening and is illustrative finish, excluded from the wall takeoff.
      if(c.id==='L1_rev_portal_head'){
        const band=.095,face=x+w,trim=0x302a27;
        for(const edge of [z-band,z+d])box(face,edge,0,.035,band,y,trim,l,c.id);
        box(face,z-band,y,.035,d+band*2,band,trim,l,c.id);
      }
      if(c.family==='column')for(const a of [.01,soffit-.15,eave-.15])box(x-.06,z-.06,a,w+.12,d+.12,.15,0xe6c39a);
    }
  }
  // Illustrative cornices and rails at the interior of the gallery.
  for(const [x,z,w,d] of [[20.955,6.91,8.74,.04],[20.955,12.86,8.74,.04],[20.96,6.91,.04,6],[29.65,6.91,.04,6]]){
    const n=Math.ceil(Math.max(w,d)/.18);
    box(x,z,floor+.992,w,d,.065,0x51342a,1);
    for(let i=0;i<n;i++)box(x+i*w/n,z+i*d/n,floor,.026,.026,1,0x48362b,1);
    box(x,z,floor-.258,w,d,.105,0x85492a,1);
  }
  // Four roof faces meet at a lower rim around the open court. This surface
  // illustrates the fall only. It is excluded from the CAD volume schedule.
  const corners=(x,z,X,Z,h)=>[[x,h,z],[X,h,z],[X,h,Z],[x,h,Z]];
  const outer=corners(15.9258,0,38.0238,19.812,peak+.04);
  const inner=corners(20.955,6.9088,29.6926,12.9032,eave+.04);
  const vertices=[];
  function band(a,b){
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      vertices.push(...a[i],...b[i],...b[j],...a[i],...b[j],...a[j]);
    }
  }
  const {run,fall,split}=roofProfile(model.basis.section);
  if(split){
    const inset=run*.3048;
    const bend=corners(15.9258+inset,inset,38.0238-inset,19.812-inset,peak+.04-fall*.3048);
    band(outer,bend);band(bend,inner);
  }else band(outer,inner);
  const roofGeometry=new T.BufferGeometry();
  roofGeometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  roofGeometry.computeVertexNormals();
  const plane=new T.Plane(new T.Vector3(-1,0,0),40);
  renderer.localClippingEnabled=true;
  const tile=new T.MeshStandardMaterial({color:0xb5633d,side:T.DoubleSide,clippingPlanes:[plane],clipShadows:true});
  const roofMesh=new T.Mesh(roofGeometry,tile);
  roofMesh.castShadow=true;roofMesh.receiveShadow=true;scene.add(roofMesh);
  // Diagrammatic beam bands under the service slab. The supporting column
  // grid is unresolved, so it appears only in the section sketch.
  const drop=floor-.1524-soffit;
  if(drop>.001)for(const x of [15.9258,20.6502])box(x,0,soffit,.3048,19.812,drop,0xa4937e);
  // Courtyard kitchen island, dining table, and planted garden.
  box(15.6,8.4,0,.84,3.1,.91,0xa25831);box(15.52,8.32,.91,1,3.26,.08,0xefd5ae);
  for(const [x,z] of [[6,8],[14.45,1.35]]){
    box(x,z,.76,1.08,2.75,.085,0x9a5531);
    for(const dx of [.08,.9])for(const dz of [.1,2.54])box(x+dx,z+dz,0,.08,.08,.76,0x74482d);
    for(const dx of [-.55,1.2])box(x+dx,z,.4,.45,2.75,.095,0xa96941);
  }
  const leaf=new T.IcosahedronGeometry(1,0),stem=new T.CylinderGeometry(.1,.18,1,7);
  const plantMaterials=[0x426742,0x71954c,0x96a357,0x865635].map(color=>new T.MeshLambertMaterial({color}));
  function grow(x,z,h){
    const trunk=new T.Mesh(stem,plantMaterials[3]);trunk.position.set(x,h/2,z);trunk.scale.y=h;
    plants.add(trunk);trunk.castShadow=true;
    for(let i=0;i<13;i++){
      const a=i*2.4,r=.28*h;
      const m=new T.Mesh(leaf,plantMaterials[i%3]);
      m.scale.set(r*1.34,r*.13,r*.43);m.rotation.order='YXZ';
      m.rotation.y=-a;m.rotation.z=.48*Math.sin(i);
      m.position.set(x+Math.cos(a)*r,h+.4*Math.sin(i),z+Math.sin(a)*r);
      m.castShadow=true;plants.add(m);
    }
  }
  for(const a of [[3,4,5.2],[8,3,3],[4,11,4],[10,12,2.2],[2,8,2.3],[17.95,6.6,1.6],[30.4,13.7,1.8]])grow(...a);
  const vessel=new T.CylinderGeometry(.28,.19,.63,12);
  const clay=new T.MeshStandardMaterial({color:0xba5d33});
  const atPortal=model.openings?.portal;
  const pots=atPortal?[]:[[18.25,8.28],[18.25,11.6]];
  for(const [x,z] of [...pots,[29.6,6.55],[29.6,13.42],[10.8,6.65],[10.8,13.18]]){
    const pot=new T.Mesh(vessel,clay);
    pot.position.set(x,.3,z);pot.castShadow=true;plants.add(pot);grow(x,z,1.44);
  }
  for(const z of [5.92,13.91]){
    for(const x of [19.6,25,30.1]){
      box(x,z,2.48,.035,.035,.42,0x573e28);
      box(x-.098,z-.098,2.15,.23,.23,.33,0xffd985);
      for(const y of [2.12,2.47])box(x-.13,z-.13,y,.29,.29,.04,0x573e28);
    }
  }
  // A row of timber beams above the open kitchen.
  for(let z=7;z<12.91;z+=.55)box(14.42,z,soffit-.14,6.48,.09,.14,0x814624);
  const boxes=new T.InstancedMesh(cube,plaster,shapes.length);
  boxes.castShadow=true;boxes.receiveShadow=true;boxes.frustumCulled=false;scene.add(boxes);
  const matrix=new T.Matrix4(),color=new T.Color(),shown=[];
  const stops={
    passage:[20.7,1.55,9.906,Math.PI,-.035],
    court:[30.5,1.6,9.95,Math.PI,0],garden:[3.8,1.68,7.5,.27,-.04],
    roofline:[46,peak+5,22,3.62,-.51],
    gallery:[30.4,floor+1.622,9.86,Math.PI,-.28],kitchen:[17.52,1.64,10.8,3.36,-.07],
    street:[48,3.4,16,3.7,.12]
  };
  let yaw=1.08,pitch=.79,dist=1,walk=null,selected='',state={},frame=0;
  function build(){
    let j=0;
    const edge=state.section*.382;
    roofMesh.visible=state.roof&&state.floor!=='ground';
    roofMesh.position.y=state.lift;
    plane.constant=edge;
    for(const s of shapes){
      if((s.roof&&!state.roof)||s.x>=edge||state.floor==='ground'&&s.l||state.floor==='upper'&&!s.l)continue;
      if(state.layer==='shell'&&s.system)continue;
      const w=Math.min(edge-s.x,s.w);
      let h=s.h;
      if(state.floor==='ground')h=Math.min(h,floor-s.y);
      if(h<=0)continue;
      matrix.makeScale(w,h,s.d);matrix.setPosition(s.x+w/2,s.y+h/2+s.l*state.lift,s.z+s.d/2);
      boxes.setMatrixAt(j,matrix);
      color.setHex(s.color);
      if(state.layer==='services')color.setHex(s.system?({water:0x0085ed,electrical:0xc400eb,hvac:0x16b676,thermal:0xff5820})[s.system]:0xd3caba);
      if(selected&&selected===s.id)color.setHex(0xff922e);
      boxes.setColorAt(j,color);shown[j++]=s.id;
    }
    boxes.count=j;boxes.instanceMatrix.needsUpdate=true;boxes.instanceColor.needsUpdate=true;
    boxes.boundingSphere=null;
    plants.visible=state.floor!=='upper'&&state.section===100&&state.layer!=='services';
    const a=Math.PI*(state.hour-6)/12;
    const day=Math.max(0,Math.sin(a));
    sun.position.set(20+35*Math.cos(a),Math.max(4,42*day),29);
    sun.intensity=day*2.5;sky.intensity=.5+1.28*day;
    sky.color.set(0x6985bc).lerp(new T.Color(0xfff6e6),Math.min(1,.2+day*1.7));
    sun.color.set(0xff9760).lerp(new T.Color(0xfff8ec),day);
    lantern.intensity=(1-day)**3*65;
    canvas.style.background='linear-gradient('+ (day<.1?'#172d4a,#56627a':'#b6d4d6,#f3ebd7 76%')+')';
    render();
  }
  // Fit all eight corners in perspective, including the street-side balcony
  // and the lifted upper floor. Leave room for the on-screen controls.
  function fitDistance(mid){
    const vertical=Math.tan(camera.fov*Math.PI/360),horizontal=vertical*camera.aspect;
    const u=Math.cos(yaw),v=Math.sin(yaw),a=Math.cos(pitch),b=Math.sin(pitch);
    let r=0;
    for(const x of [-19.2,20.6])for(const z of [-10.2,10.1])for(const y of [-.2-mid,peak+.25+state.lift-mid]){
      const along=x*u+z*v,side=x*v-z*u,up=y*a-along*b;
      r=Math.max(r,along*a+y*b+Math.max(Math.abs(side)/horizontal,Math.abs(up)/vertical)*1.14);
    }
    return r;
  }
  function render(){
    if(frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      const width=canvas.clientWidth,height=canvas.clientHeight;
      if(!width||!height)return;
      renderer.setSize(width,height,false);camera.aspect=width/height;
      camera.fov=walk?76:39;camera.updateProjectionMatrix();
      if(walk){
        camera.position.set(...walk);
        camera.lookAt(walk[0]+Math.cos(yaw),walk[1]+Math.tan(pitch),walk[2]+Math.sin(yaw));
      }else{
        const mid=state.floor==='ground'?floor/2:(peak+state.lift)/2;
        const r=dist*fitDistance(mid);
        camera.far=Math.max(220,r+70);camera.updateProjectionMatrix();
        camera.position.set(19+r*Math.cos(pitch)*Math.cos(yaw),mid+r*Math.sin(pitch),10+r*Math.cos(pitch)*Math.sin(yaw));
        camera.lookAt(19,mid,10);
      }
      renderer.render(scene,camera);
    });
  }
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  function move(dir){
    if(walk){
      walk[0]=clamp(walk[0]+dir*.48*Math.cos(yaw),-5,53);
      walk[2]=clamp(walk[2]+dir*.48*Math.sin(yaw),-6,26);
    }else dist=clamp(dist-dir*.09,.18,2);
    render();
  }
  function rotate(x,y){
    yaw+=x;pitch=clamp(pitch+y,walk?-1.34:.06,1.54);render();
  }
  let drag=null;
  canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY,0];canvas.setPointerCapture(e.pointerId);};
  canvas.onpointermove=e=>{
    if(!drag)return;
    const x=e.clientX-drag[0],y=e.clientY-drag[1];
    drag=[e.clientX,e.clientY,drag[2]+Math.abs(x)+Math.abs(y)];
    rotate(-x*.009,y*.008);
  };
  canvas.onpointercancel=()=>drag=null;
  canvas.onpointerup=e=>{
    const click=drag&&drag[2]<6;drag=null;if(!click)return;
    const r=canvas.getBoundingClientRect(),ray=new T.Raycaster();
    ray.setFromCamera({x:2*(e.clientX-r.left)/r.width-1,y:1-2*(e.clientY-r.top)/r.height},camera);
    const obj=ray.intersectObject(boxes)[0];selected=obj?shown[obj.instanceId]:'';
    const c=model.components.find(c=>c.id===selected);
    readout.textContent=c?[c.id,c.name,c.box.slice(3).join(' × ')+' mm'].join(' · '):'';
    build();
  };
  canvas.onkeydown=e=>{
    if(['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','w','s','a','d'].includes(e.key)){
      e.preventDefault();
      if(['w','ArrowUp','s','ArrowDown'].includes(e.key))move(['w','ArrowUp'].includes(e.key)?1:-1);
      else rotate(['a','ArrowLeft'].includes(e.key)?-.13:.13,0);
    }
  };
  const observer=new ResizeObserver(render);observer.observe(canvas);
  return {
    move,rotate,
    update(settings,view){
      state=settings;
      if(view){
        const pose=stops[view];walk=pose?pose.slice(0,3):null;
        yaw=pose?pose[3]:1.08;pitch=pose?pose[4]:.79;dist=1;
        readout.textContent='';selected='';
      }
      build();
    },
    dispose(){
      observer.disconnect();cancelAnimationFrame(frame);
      for(const item of [cube,leaf,stem,vessel,clay,plaster,roofGeometry,tile,...plantMaterials,boxes,renderer])item.dispose();
      sun.shadow.dispose();
    }
  };
}
