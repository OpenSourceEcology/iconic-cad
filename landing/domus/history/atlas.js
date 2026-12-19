(() => {
  const get = id => document.getElementById(id);
  const es = document.documentElement.lang === 'es';
  const say = (a,b) => es ? b : a;
  const number = (value, digits=0) => value.toLocaleString(es ? 'es-ES' : 'en-US', { maximumFractionDigits:digits, minimumFractionDigits:digits });
  function choose(group, update) {
    const buttons = [...get(group).querySelectorAll('button')];
    function select(button) {
      for (const item of buttons) item.setAttribute('aria-pressed', String(item === button));
      update(button.dataset.key);
    }
    for (const button of buttons) button.addEventListener('click', () => select(button));
    select(buttons.find(b => b.getAttribute('aria-pressed') === 'true'));
  }
  choose('compare', key => {
    for (const shape of document.querySelectorAll('[data-spot]')) {
      shape.classList.toggle('picked', shape.dataset.spot === key);
    }
    get('explain').textContent = get('compare').querySelector('[aria-pressed=true]').dataset.copy;
  });

  // Section in a vertical plane normal to the wall. 90 drawing units per metre.
  function shade() {
    const d = Number(get('projection').value);
    const a = Number(get('sun').value);
    const slope = Math.tan(a*Math.PI/180);
    const shadow = Math.min(3, d*slope);
    const tip = 142 + d*90;
    const x = Math.max(142,tip-270/slope);
    const y = 65 + 90*shadow;
    get('eave').setAttribute('width',tip-68);
    get('wedge').setAttribute('d',`M142 65 H${tip} L${x} ${y} H142Z`);
    get('light').setAttribute('d',`M${tip+60/slope} 5 L${x} ${y}`);
    get('sun-value').value = a+'°';
    get('projection-value').value = number(d,1)+' m';
    get('shadow').textContent = number(shadow,2)+' m';
  }
  get('projection').oninput = get('sun').oninput = shade;
  shade();

  function storm(){
    const rain = Number(get('rainfall').value);
    const space = Number(get('space').value);
    const gross = rain*350;
    const captured = Math.min(space,gross*0.75);
    get('rain-value').value = rain+' mm';
    get('space-value').value = number(space)+' L';
    get('volume').textContent = number(gross)+' L';
    get('balance').textContent = say('Stored','Almacenados')+' · '+number(captured)+' L';
    get('remainder').textContent = say('Outside storage','Fuera del depósito')+' · '+number(gross-captured)+' L';
    get('bar').setAttribute('width',gross ? 450*captured/gross : 0);
    get('bar-base').setAttribute('width',gross ? 450 : 0);
  }
  get('rainfall').oninput = get('space').oninput = storm;
  storm();

  // Coordinates are lot indices. Every pair of adjoining doors is 10 metres apart.
  choose('shops', key => {
    const centers = key === 'both' ? [2,8] : key === 'early' ? [2] : [5];
    const distances = [];
    for (let i=0;i<12;i++) {
      const nearest = centers.reduce((a,b) => Math.abs(i-a)<=Math.abs(i-b) ? a : b);
      get('bakery'+i).setAttribute('opacity',centers.includes(i) ? '1' : '0');
      distances.push(Math.abs(i-nearest)*10);
      const y = 127 + i*9;
      get('trip'+i).setAttribute('d',`M${26+i*40} ${y} H${26+nearest*40} v-6`);
    }
    get('average').textContent = number(distances.reduce((a,b)=>a+b,0)/12,1)+' m';
    get('farthest').textContent = say('Longest walk','Recorrido más largo')+' · '+Math.max(...distances)+' m';
  });
})();
