const scenes=[
 ['The kitchen hatch','La ventana de la cocina','Breakfast can pass straight to the garden table. Two movable counters leave the middle of the room free for a crowd.','El desayuno pasa directo a la mesa del jardín. Dos mesas móviles dejan libre el centro de la cocina para las reuniones.','kitchen'],
 ['A bedroom in shade','Un dormitorio a la sombra','Timber louvers could let a breeze in while keeping the morning sun off the bed. The detail still needs a weather test.','Las persianas de madera podrían dejar entrar la brisa y filtrar el sol. El detalle aún necesita pruebas a la intemperie.'],
 ['Under the vines','Bajo las enredaderas','The long lot leaves room behind the kitchen for a small orchard, a vegetable patch and a table in the shade.','El solar alargado deja sitio tras la cocina para árboles frutales, un huerto y una mesa a la sombra.','garden'],
 ['Above the court','Sobre el patio','The upper walkway brings the households past one another on the way home. Doors along the gallery mark where shared space ends.','La galería superior permite que las familias se encuentren al volver a casa. Las puertas marcan el final del espacio común.','gallery'],
 ['An open workshop','Un taller abierto','A maker could work beside the street, welcome a customer, then step back into a private courtyard.','Un artesano podría trabajar junto a la calle, recibir a un cliente y volver al patio privado.','street'],
 ['The last sunlight','La última luz','The roof has a second job. Solar collectors and photovoltaic modules would share it with maintenance paths. Their layout remains open.','La cubierta tendría un segundo uso. Los colectores solares y los módulos fotovoltaicos compartirían espacio con pasos de mantenimiento. Falta definir la distribución.'],
 ['Dinner by the court','La cena junto al patio','At dusk the gallery becomes a porch. The shutters can open for a long supper beside the water.','Al anochecer la galería se convierte en porche. Las persianas se abren para una larga cena junto al agua.','court'],
 ['The house at night','La casa de noche','With the street doors closed, the family can still sit outdoors. Light from the rooms falls across the basin.','Con las puertas de la calle cerradas, la familia aún puede sentarse al aire libre. La luz de las habitaciones se refleja en el estanque.','court']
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
      const {space}=await import('./space.js?v=5');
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
