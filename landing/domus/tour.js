const scenes=[
 ['The kitchen hatch','La ventana de la cocina','The kitchen opens onto the garden through a wide serving hatch. Two worktables on casters roll aside for larger gatherings.','Un amplio pasaplatos comunica la cocina con el jardín. Las dos mesas de trabajo con ruedas se apartan para las reuniones.','kitchen'],
 ['Morning light','La luz de la mañana','Timber louvers filter the morning sun and let the breeze through the bedroom.','Las persianas de madera tamizan el sol de la mañana y dejan pasar la brisa al dormitorio.'],
 ['Under the vines','Bajo las enredaderas','A vine-covered trellis shades the dining table between the kitchen and the fruit trees.','Una enramada da sombra a la mesa del comedor entre la cocina y los árboles frutales.','garden'],
 ['Above the court','Sobre el patio','The upper gallery connects the two apartments and looks out over the courtyard pool.','La galería de la planta alta conecta los dos apartamentos y da al estanque del patio.','gallery'],
 ['An open workshop','Un taller abierto','Wide doors open the workshop to customers on the street. The family entrance is next door.','Las puertas anchas del taller se abren a la calle para recibir a los clientes. Al lado está la entrada de la casa.','street'],
 ['Rooftops at sunset','Los techos al atardecer','The upper roofs have space for solar panels and collectors that supply hot water to the three homes.','La propuesta reserva espacio en las cubiertas para paneles solares y colectores de agua caliente para las tres viviendas.'],
 ['Dinner by the court','La cena junto al patio','The dining table sits under the gallery, a few steps from the kitchen and the pool.','La mesa queda bajo la galería, a pocos pasos de la cocina y del estanque.','court'],
 ['The house at night','La casa de noche','Light from the upstairs rooms reflects in the pool. Behind the closed street doors, the courtyard stays open to the sky.','Las luces de la planta alta se reflejan en el estanque. Tras las puertas cerradas de la calle, el patio queda a cielo abierto.','court']
];
export function album(t,open){
  const $=id=>document.getElementById(id);
  let i=0;
  function show(n){
    i=(n+8)%8;
    const [a,b,c,d,view]=scenes[i];
    $('album-title').textContent=t(a,b);$('album-copy').textContent=t(c,d);
    $('album-index').textContent='0'+(i+1)+' / 08';
    const picture=$('album-view');
    picture.setAttribute('aria-label',t(a,b));
    picture.style.backgroundImage='url("'+(i<4?'day':'night')+'.jpg")';
    picture.style.backgroundPosition=(i%2?'99.5%':'0.5%')+' '+(i%4>1?'99.5%':'0.5%');
    $('album-go').hidden=!view;
    $('album-go').onclick=()=>open(view,[9,10,11,13,15,17,18,19][i]);
    for(const [j,node] of [...$('strip').children].entries())node.setAttribute('aria-pressed',i===j);
  }
  $('earlier').onclick=()=>show(i-1);$('later').onclick=()=>show(i+1);
  let start;
  $('album-view').onpointerdown=e=>start=e.clientX;
  $('album-view').onpointerup=e=>{if(Math.abs(e.clientX-start)>40)show(i+(e.clientX<start?1:-1));};
  return ()=>{
    $('strip').replaceChildren();
    scenes.forEach(([a,b],j)=>{
      const btn=document.createElement('button');
      btn.setAttribute('aria-label',t(a,b));btn.title=t(a,b);
      btn.style.backgroundImage='url("'+(j<4?'day':'night')+'.jpg")';
      btn.style.backgroundPosition=(j%2?'99.5%':'0.5%')+' '+(j%4>1?'99.5%':'0.5%');
      btn.onclick=()=>show(j);$('strip').append(btn);
    });
    show(i);
  };
}
export function viewer(model,t){
  const $=id=>document.getElementById(id),dlg=$('immersive');
  let app,anim;
  const settings=()=>({section:+$('cut').value,layer:$('layer').value,hour:+$('hour').value,
    lift:+$('separate').value,roof:$('cover').checked,floor:$('storey').value});
  function stop(){cancelAnimationFrame(anim);$('assemble').setAttribute('aria-pressed','false');}
  function draw(view){
    const state=settings();
    $('clock').textContent=state.hour+':00';
    $('cut-value').textContent=state.section+'%';
    $('rise').textContent=state.lift+' m';
    $('key').hidden=state.layer!=='services';
    app?.update(state,view);
  }
  function pose(name,hour=13){
    stop();
    $('cut').value=100;$('separate').value=0;$('storey').value='all';$('layer').value='all';
    $('cover').checked=name!=='orbit';$('hour').value=hour;
    for(const b of dlg.querySelectorAll('[data-pose]'))b.setAttribute('aria-pressed',b.dataset.pose===name);
    draw(name);
  }
  for(const b of dlg.querySelectorAll('[data-pose]'))b.onclick=()=>pose(b.dataset.pose,+$('hour').value);
  for(const c of dlg.querySelectorAll('select,input'))c.oninput=()=>{stop();draw();};
  $('near').onclick=()=>app?.move(1);$('far').onclick=()=>app?.move(-1);
  $('west').onclick=()=>app?.rotate(-.18,0);$('east').onclick=()=>app?.rotate(.18,0);
  $('dismiss').onclick=()=>dlg.close();
  $('assemble').onclick=()=>{
    if($('assemble').getAttribute('aria-pressed')==='true'){stop();return;}
    pose('orbit');$('assemble').setAttribute('aria-pressed','true');
    const start=performance.now();
    function step(now){
      const f=Math.min(1,(now-start)/5200);
      $('separate').value=(4.5-4.5*Math.cos(2*Math.PI*f)).toFixed(1);
      draw();
      if(f<1)anim=requestAnimationFrame(step);else stop();
    }
    anim=requestAnimationFrame(step);
  };
  dlg.onclose=()=>{stop();app?.dispose();app=null;$('stage').replaceChildren();};
  return async(name='orbit',hour=13,building=model)=>{
    $('view-edition').textContent=building===model?t('Original','Original'):t('Proposal','Propuesta');
    dlg.showModal();dlg.scrollTop=0;
    $('picked').textContent=t('Loading the model…','Cargando el modelo…');
    const canvas=document.createElement('canvas');canvas.tabIndex=0;
    canvas.setAttribute('aria-label',t('3D house. Use the arrow keys to move and turn.','Casa 3D. Usa las flechas para moverte y girar.'));
    $('stage').replaceChildren(canvas);
    try{
      const {space}=await import('./space.js?v=6');
      if(!dlg.open||!canvas.isConnected)return;
      app=space(canvas,building,$('picked'),t);
      pose(name,hour);canvas.focus({preventScroll:true});
    }catch{
      const b=document.createElement('button');
      b.textContent=building===model?t('Open the lightweight 3D view →','Abrir vista 3D ligera →'):t('Return to proposed plan','Volver al plano propuesto');
      b.onclick=()=>{dlg.close();if(building!==model)return;document.querySelector('[data-floor="2"]').click();$('house').scrollIntoView();};
      $('picked').textContent=t('Interactive graphics unavailable.','Gráficos interactivos no disponibles.');
      $('stage').replaceChildren(b);
    }
  };
}
