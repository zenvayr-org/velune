'use strict';
const $ = s => document.querySelector(s);
const looks = [
  { name: 'Scarlet', swatch: '#ac1024', shade: 'none', prompt: 'A bold look for fashion week', match: /red|scarlet|bold|fashion week|crimson/i },
  { name: 'Midnight', swatch: '#283353', shade: 'url(#midnight)', prompt: 'Navy tailoring for the evening', match: /navy|dark|blue|midnight|formal|office|evening/i },
  { name: 'Plum', swatch: '#74204c', shade: 'url(#plum)', prompt: 'A plum suit for a gallery opening', match: /plum|purple|berry|gallery|pink|violet/i }
];
const products = [
  {name:'Sculpted blazer', art:'blazer', price:240, description:'A strong shoulder and a fitted waist give this single-button jacket its shape.'},
  {name:'Wide-leg trousers', art:'pants', price:160, description:'A high waistband and a long, fluid leg. Pair with the matching blazer or wear on its own.'},
  {name:'Mini tote', art:'bagArt', price:120, description:'A structured black top-handle bag with a polished gold-tone clasp.'}
];
const storage = {
  get(key, fallback) {try { return JSON.parse(localStorage.getItem('velune.v1.'+key)) ?? fallback; } catch {return fallback;}},
  put(key, value) {try {localStorage.setItem('velune.v1.'+key, JSON.stringify(value))} catch {}}
};
let current = 0;
const bag = storage.get('bag',{});
const saves = new Set(storage.get('saved',[]));
const money = n=>'$'+n.toLocaleString('en-US');
const itemKey = (id,look=current) => (id===2 ? 0 : look)+'-'+id;
const entries = () => Object.keys(bag).filter(k=>/^[012]-[012]$/.test(k)&&Number.isInteger(bag[k])&&bag[k]>0);
const art = (id,look=current,extra='')=>'<span aria-hidden="true" class="productArt '+products[id].art+' '+extra+'" style="--shade:'+looks[look].shade+'"></span>';
const panel = $('#panel'), dialog = $('#drawer');
let timeout,photoUrl;
function notice(text){
  clearTimeout(timeout);
  $('#notice').textContent=text;
  $('#notice').classList.add('on');
  timeout=setTimeout(()=>$('#notice').classList.remove('on'),3500);
}
function preview(original){
  $('#atelier').classList.toggle('showOriginal',original);
  $('.original').hidden=!original;
  $('.backdrop').setAttribute('aria-hidden',String(original));
  $('[data-act="original"]').setAttribute('aria-pressed',String(original));
  $('[data-act="try"]').setAttribute('aria-pressed',String(!original));
}
function renderLook(){
  const look=looks[current];
  $('.backdrop').style.setProperty('--shade',look.shade);
  $('.backdrop').setAttribute('aria-label','Model wearing a '+look.name.toLowerCase()+' suit with a black mini tote.');
  $('#products').innerHTML=products.map((p,i)=>'<button class="product" data-product="'+i+'">'+art(i)+'<span><span class="name">'+p.name+'</span><span class="price">'+money(p.price)+'</span></span></button>').join('');
  $('.add span').textContent=money(products.reduce((sum,p)=>sum+p.price,0));
}
function choose(id, changeText=true){
  current=id;
  preview(false);renderLook();
  if(changeText)$('#request').value=looks[id].prompt;
  dialog.close();
  notice(looks[id].name+' · Sample look on the runway model');
}
function updateBag(){
  storage.put('bag',bag);
  $('#bagCount').textContent='Bag ('+entries().reduce((s,k)=>s+bag[k],0)+')';
}
function openPanel(title,html){
  $('#panelTitle').textContent=title;
  panel.innerHTML=html;
  dialog.scrollTop=0;
  if(!dialog.open)dialog.showModal();
}
function saveButton(){
  return '<button class="outline" data-act="save">'+(saves.has(current)?'Remove current look from saved':'Save current look')+'</button>';
}
function choices(ids){
  return ids.map(i=>'<button class="choice '+(i===current?'current':'')+'" data-look="'+i+'"><span style="background:'+looks[i].swatch+'"></span>'+looks[i].name+' tailoring'+(i===current?' · Selected':'')+'</button>').join('');
}
function showSaved(){
  openPanel('Saved looks',saveButton()+(saves.size?choices([...saves]):'<p>Save your first look here to revisit it on this device.</p>'));
}
function detail(i){
  const p=products[i];
  openPanel(p.name,art(i,current,'large')+'<div class="line"><span>'+(i===2?'Black':looks[current].name)+'</span><strong>'+money(p.price)+'</strong></div><p>'+p.description+'</p><button class="black" data-add="'+i+'">Add to bag · '+money(p.price)+'</button>'+saveButton());
}
function showBag(){
  let total=0;
  const rows=entries().map(k=>{
    const [color,id]=k.split('-').map(Number);
    const p=products[id];
    total+=p.price*bag[k];
    return '<div class="line">'+art(id,color)+'<div class="copy"><strong>'+p.name+'</strong>'+(id===2?'Black':looks[color].name)+'<div class="qty"><button data-minus="'+k+'" aria-label="Decrease '+p.name+' quantity">−</button>'+bag[k]+'<button data-plus="'+k+'" aria-label="Increase '+p.name+' quantity">+</button></div></div><span>'+money(p.price*bag[k])+'</span></div>';
  }).join('');
  openPanel('Your bag',rows?rows+'<div class="line"><strong>Subtotal</strong><strong>'+money(total)+'</strong></div><p>Sample bag saved on this device. Checkout is unavailable in this preview.</p><button class="black" data-act="close">Continue styling</button>':'<p>Your bag is empty. Select a piece or add the full look.</p><button class="black" data-act="close">View the look</button>');
}
function add(ids){
  for(const i of ids){const key=itemKey(i);bag[key]=(bag[key]||0)+1;}
  updateBag();showBag();
}
function showPhoto(){
  openPanel('Your photo','<p>Choose a JPG, PNG or WebP up to 10 MB. Your photo stays in this tab. Use Original to view it, or AI try-on to see a sample outfit on the runway model. This prototype does not fit clothes to your photo.</p><button data-act="upload" class="black">Choose photo</button>'+(photoUrl?'<button class="outline" data-act="reset">Remove photo</button>':''));
}
function setPhoto(url){
  if(photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl=url;
  document.querySelectorAll('.portrait').forEach(el=>{
    el.style.backgroundImage=url?'url("'+url+'")':'';
    el.classList.toggle('custom',Boolean(url));
  });
  preview(Boolean(url));dialog.close();
}
$('#upload').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';
  if(!file)return;
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>10485760){
    notice('Select a JPG, PNG or WebP image under 10 MB.');return;
  }
  const url=URL.createObjectURL(file);
  const test=new Image();test.src=url;
  try{await test.decode();setPhoto(url);notice('Original photo · Visible only in this tab');}
  catch{URL.revokeObjectURL(url);notice('That photo could not be read. Please choose another.');}
};
$('#prompt').onsubmit=e=>{
  e.preventDefault();const text=$('#request').value.trim();
  const i=looks.findIndex(l=>l.match.test(text));
  if(i===-1){openPanel('Choose a color','<p>The demo has three sample suits. Try “navy for an evening event” or choose a color below.</p>'+choices([0,1,2]));return;}
  choose(i,false);
};
const actions={
  close:()=>dialog.close(),
  home:()=>{dialog.close();preview(false);window.scrollTo(0,0);},
  collection:()=>openPanel('Collections','<p>The tailoring edit · Three sample colorways</p>'+choices([0,1,2])+saveButton()),
  saved:showSaved, bag:showBag, photo:showPhoto,
  upload:()=>{dialog.close();$('#upload').click();},
  reset:()=>setPhoto(null),
  original:()=>preview(true),
  try:()=>{preview(false);notice('Sample look · Your photo is not altered');},
  another:()=>choose((current+1)%looks.length),
  save:()=>{if(saves.has(current))saves.delete(current);else saves.add(current);storage.put('saved',[...saves]);showSaved();},
  addAll:()=>add([0,1,2])
};
document.addEventListener('click',e=>{
  const button=e.target.closest('button');if(!button)return;
  const d=button.dataset;
  if(d.act)return actions[d.act]();
  if(d.product!==undefined)return detail(Number(d.product));
  if(d.look!==undefined)return choose(Number(d.look));
  if(d.add!==undefined)return add([Number(d.add)]);
  if(d.minus||d.plus){
    const k=d.minus||d.plus;
    bag[k]+=d.plus?1:-1;if(bag[k]<=0)delete bag[k];
    updateBag();showBag();
    (panel.querySelector('[data-'+(d.plus?'plus':'minus')+'="'+k+'"]')||$('.close')).focus();
  }
});
dialog.addEventListener('click',e=>{if(e.target===dialog&&e.clientX<dialog.getBoundingClientRect().left)dialog.close();});
renderLook();updateBag();
