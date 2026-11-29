const $ = id => document.getElementById(id);
const statusInfo = {
  green:{title:'Available now',range:'Today or earlier'},
  yellow:{title:'Available soon',range:'1–30 days'},
  red:{title:'Farther out',range:'31–60 days'},
  blue:{title:'Later / unavailable',range:'61+ days or unavailable'},
  none:{title:'No record',range:'No office record supplied'}
};
const sourceKey='office-availability.source.'+location.pathname;
function previousSource(){
  try {
    const info=JSON.parse(localStorage.getItem(sourceKey));
    return info&&typeof info.name==='string'&&['live','snapshot'].includes(info.mode)?info:null;
  }catch{return null;}
}
const previousWorkbook=previousSource();
let asOf=todayString(), floor='A', rows=previousWorkbook?new Map():mockRows(asOf), selected='', filter='', zoom=1, dataset=previousWorkbook?'Reconnect workbook':'Mock schedule';
let testRecord={office:previousWorkbook?null:defaultTestOffice(asOf)};
const readableDate = new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
function fmt(value){return readableDate.format(new Date(value+'T12:00:00Z'));}
function officeStatus(row,day) {
  if (!row) return {color:'none',label:'No record',date:null};
  const window=availabilityWindow(row,day),color=windowColor[window];
  const days=row.date?civilDay(row.date)-civilDay(day):0;
  const label=days>0&&color!=='sales'?'In '+days+' '+(days===1?'day':'days'):window;
  return {color,label,date:row.date};
}
function statusFor(id){return officeStatus(rows.get(id),asOf);}
function fullStatus(id) {
  const s=statusFor(id);
  const a=currentAgreement(rows.get(id),asOf);
  const days=a?remainingDays(a,asOf):0;
  const agreement=a?a.customer+' · '+fmt(a.begin)+' – '+fmt(a.end)+' ('+days+' '+(days===1?'day':'days')+' remaining)':'';
  return [id,s.label,s.date?fmt(s.date):'',agreement,overrideLabel(tourStatus(id))].filter(Boolean).join(' · ');
}
function makeSvg(tag,attrs) {
  const e=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [attr,value] of Object.entries(attrs)) e.setAttribute(attr,String(value));
  return e;
}
function isMatch(id) {
  const query=$('search').value.trim().toUpperCase();
  return (!filter || statusFor(id).color===filter) && id.includes(query);
}
function makePlan(key,printing=false) {
  const plan=PLANS[key];
  const svg=makeSvg('svg',{viewBox:'-12 -12 1298 841',class:'plan',role:printing?'img':'group','aria-label':'Availability plan for Floor '+key});
  const hatchId='tour-stripes-'+key+(printing?'-print':'');
  const defs=makeSvg('defs',{});
  for(const [status,paletteKey] of Object.entries({green:'green',yellow:'yellow',red:'red',blue:'blue',sales:'plum',none:'tourNeutral'})){
    const pattern=makeSvg('pattern',{id:hatchId+'-'+status,width:13,height:13,patternUnits:'userSpaceOnUse',patternTransform:'rotate(45)'});
    pattern.append(makeSvg('rect',{width:13,height:13,fill:'#'+OFFICE_COLORS[paletteKey]}),
      makeSvg('rect',{width:3,height:13,fill:'#'+OFFICE_COLORS.hatch}));
    defs.append(pattern);
  }
  svg.append(defs);
  svg.append(makeSvg('image',{x:0,y:0,width:1274,height:817,href:plan.image,preserveAspectRatio:'none'}));
  for(const [x,y,value] of plan.common){
    const t=makeSvg('text',{x,y,class:'common','text-anchor':'middle'});
    t.textContent=value;svg.append(t);
  }
  for(const room of plan.rooms) {
    const s=statusFor(room.id);
    const state=tourStatus(room.id);
    const group=makeSvg('g',{class:'room '+s.color+(state.striped?' touring':''),'data-office':room.id});
    if(!printing){
      group.classList.toggle('selected',room.id===selected);
      group.classList.toggle('dim',!isMatch(room.id));
      group.setAttribute('role','button'); group.setAttribute('tabindex','0');
      group.setAttribute('aria-label',fullStatus(room.id));
      group.setAttribute('aria-pressed',String(room.id===selected));
    }
    const title=makeSvg('title',{});title.textContent=fullStatus(room.id);
    const [x,y]=room.center;
    const text=makeSvg('text',{x,y:y+(state.next?-5:3),'text-anchor':'middle'});
    text.textContent=room.id;
    const fill=makeSvg('polygon',{points:room.points});
    if(state.striped){
      fill.setAttribute('class','tour-lines');
      fill.style.fill='url(#'+hatchId+'-'+s.color+')';
    }
    // Blend the whole patterned fill with the drawing, then paint the labels on top.
    group.append(title,fill,text);
    if(state.next){
      const d=state.next.date.split('-');
      const dateTag=makeSvg('text',{x,y:y+4,'text-anchor':'middle',class:'tour-tag'});
      dateTag.textContent=Number(d[1])+'/'+Number(d[2])+'/'+d[0].slice(2);
      const timeTag=makeSvg('text',{x,y:y+13,'text-anchor':'middle',class:'tour-tag'});
      timeTag.textContent=clockLabel(state.next.time);
      group.append(dateTag,timeTag);
    }
    svg.append(group);
  }
  return svg;
}
function renderList() {
  const visible=PLANS[floor].rooms.filter(room=>isMatch(room.id));
  const contents=document.createDocumentFragment();
  for(const room of visible) {
    const s=statusFor(room.id),button=document.createElement('button');
    const state=tourStatus(room.id);
    button.className='office '+s.color+(state.striped?' touring':'');
    button.dataset.office=room.id;
    button.setAttribute('aria-current',String(selected===room.id));
    button.setAttribute('aria-label',fullStatus(room.id));
    const id=document.createElement('span');id.className='roomid';
    const dot=document.createElement('span');dot.className='swatch';
    id.append(dot,room.id);
    const info=document.createElement('span');info.className='when';
    const label=document.createElement('b');label.textContent=s.label;
    info.append(label);
    if(s.date)info.append(fmt(s.date));
    const a=currentAgreement(rows.get(room.id),asOf);
    if(a)info.append(element('span',a.customer,'visit-line'));
    if(overrideLabel(state))info.append(element('span',overrideLabel(state),'visit-line'));
    button.append(id,info);contents.append(button);
  }
  if(!visible.length){
    const empty=document.createElement('p');empty.className='empty';empty.textContent='No offices match this search or filter.';contents.append(empty);
  }
  $('count').textContent=visible.length+' of '+PLANS[floor].rooms.length;
  $('list').replaceChildren(contents);
}
function renderCards() {
  const counts={green:0,yellow:0,red:0,blue:0,none:0,sales:0};
  for(const room of PLANS[floor].rooms) counts[statusFor(room.id).color]++;
  const items=Object.entries(statusInfo).filter(([k])=>k!=='none');
  const cards=items.map(([k,info])=>{
    const button=document.createElement('button');
    button.className='stat '+k;button.dataset.color=k;
    button.setAttribute('aria-pressed',String(k===filter));
    button.setAttribute('aria-label','Filter '+info.title+', '+counts[k]+' offices on Floor '+floor);
    const label=document.createElement('strong'),range=document.createElement('small'),num=document.createElement('b');
    label.textContent=info.title;range.textContent=info.range;num.textContent=counts[k];
    button.append(label,range,num);return button;
  });
  $('cards').replaceChildren(...cards);
  $('floorSummary').textContent='Floor '+floor+' · '+PLANS[floor].rooms.length+' offices'+(counts.none?' · '+counts.none+' without an office record':'')+(filter?' · Filtered to '+statusInfo[filter].title:'');
}
function renderDetail() {
  $('detail').textContent=selected?fullStatus(selected):'Select an office on the plan or in the schedule.';
  $('deselect').hidden=!selected;
  $('editTours').hidden=!selected||!rows.has(selected);
}
function redraw() {
  $('floorA').setAttribute('aria-pressed',String(floor==='A'));
  $('floorB').setAttribute('aria-pressed',String(floor==='B'));
  $('source').textContent=dataset;
  $('stage').replaceChildren(makePlan(floor));
  renderCards();renderList();renderDetail();renderAgenda();renderTestSquare();
}
function setZoom(value) {
  const viewport=$('view'),old=zoom;
  const x=(viewport.scrollLeft+viewport.clientWidth/2)/old;
  const y=(viewport.scrollTop+viewport.clientHeight/2)/old;
  zoom=Math.min(4,Math.max(1,value));
  $('stage').style.width=zoom*100+'%';$('stage').style.height=zoom*100+'%';
  $('zoom').textContent=Math.round(zoom*100)+'%';
  $('minus').disabled=zoom===1;$('plus').disabled=zoom===4;
  viewport.scrollLeft=x*zoom-viewport.clientWidth/2;viewport.scrollTop=y*zoom-viewport.clientHeight/2;
}
function chooseFloor(key) {
  if(key===floor)return;
  selected='';filter='';floor=key;$('search').value='';
  setZoom(1);redraw();$('list').scrollTop=0;
}
function selectOffice(id, fromMap) {
  selected=id;
  if(id && !isMatch(id)){filter='';$('search').value='';renderCards();}
  for(const group of $('stage').querySelectorAll('.room')){
    group.classList.toggle('selected',group.dataset.office===selected);
    group.classList.toggle('dim',!isMatch(group.dataset.office));
    group.setAttribute('aria-pressed',String(group.dataset.office===selected));
  }
  renderList();renderDetail();
  if(!id)return;
  if(fromMap){
    const button=$('list').querySelector('[data-office="'+id+'"]');
    const bounds=button.getBoundingClientRect(),box=$('list').getBoundingClientRect();
    if(bounds.top<box.top||bounds.bottom>box.bottom)$('list').scrollTop+=bounds.top-box.top-box.height/2+bounds.height/2;
  }else if(zoom>1){
    const region=$('stage').querySelector('[data-office="'+id+'"]').getBoundingClientRect();
    const box=$('view').getBoundingClientRect();
    $('view').scrollBy((region.left+region.right-box.left-box.right)/2,(region.top+region.bottom-box.top-box.bottom)/2);
  }
}
function notice(message,error=false){
  $('notice').textContent=message;
  $('notice').classList.toggle('error',error);
  $('noticeWrap').hidden=!message;
}
$('dismissNotice').onclick=()=>notice('');
function preparePrint() {
  if($('agenda').open){printDailyAgenda();return;}
  const pages=Object.keys(PLANS).map(key=>{
    const page=document.createElement('section');page.className='printpage';
    const title=document.createElement('h2');title.textContent='Floor '+key+' · Office availability';
    const sub=document.createElement('p');sub.textContent=dataset+'   /   As of '+fmt(asOf)+'   /   '+PLANS[key].rooms.length+' offices';
    const legend=document.createElement('div');legend.className='printlegend';
    for(const [k,s] of Object.entries(statusInfo)){
      const item=document.createElement('span');item.className=k;
      const swatch=document.createElement('i');swatch.className='swatch';
      item.append(swatch,k==='none'?'Unshaded · no office record':s.range);legend.append(item);
    }
    for(const [cls,label] of [['tour-key','Tour'],['plum-key','Sales hold']]){
      const item=element('span','');item.append(element('i','',cls),label);legend.append(item);
    }
    const sampleNote=document.createElement('p');sampleNote.className='sample-note';sampleNote.textContent=$('sampleDisclaimer').textContent;
    const footer=document.createElement('div');footer.className='printfoot';
    const stamp=document.createElement('span');stamp.className='plan-stamp';stamp.textContent=$('planStamp').textContent;
    footer.append(sampleNote,stamp);
    page.append(title,sub,makePlan(key,true),legend,footer);return page;
  });
  $('printpages').replaceChildren(...pages);
}
$('asof').value=asOf;
$('totalOffices').textContent=allIds.length+' offices across '+Object.keys(PLANS).length+' floors';
$('asof').addEventListener('change',()=>{
  if(civilDay($('asof').value)===null){$('asof').value=asOf;return;}
  asOf=$('asof').value;redraw();
});
for(const key of ['A','B'])$('floor'+key).onclick=()=>chooseFloor(key);
$('plus').onclick=()=>setZoom(zoom+.5);$('minus').onclick=()=>setZoom(zoom-.5);$('fit').onclick=()=>setZoom(1);
$('search').oninput=()=>{if(selected&&!isMatch(selected))selected='';redraw();};
$('cards').onclick=e=>{
  const btn=e.target.closest('[data-color]');if(!btn)return;
  filter=btn.dataset.color===filter?'':btn.dataset.color;
  if(selected&&!isMatch(selected))selected='';
  redraw();$('cards').querySelector('[data-color="'+btn.dataset.color+'"]').focus();
};
$('stage').onclick=e=>{const room=e.target.closest('.room');if(room)selectOffice(room.dataset.office,true);};
$('stage').onkeydown=e=>{
  if(['Enter',' '].includes(e.key)&&e.target.matches('.room')){e.preventDefault();selectOffice(e.target.dataset.office,true);}
};
$('list').onclick=e=>{const row=e.target.closest('[data-office]');if(row){selectOffice(row.dataset.office,false);$('list').querySelector('[data-office="'+row.dataset.office+'"]').focus({preventScroll:true});}};
$('deselect').onclick=()=>selectOffice('',false);
async function downloadWorkbook(blank) {
  const filename=blank?'SSA-Availability-Template.xlsx':'SSA-Mock-Availability.xlsx';
  try {
    const workbook=blank?await makeBlankWorkbook(asOf):await makeMockWorkbook(asOf);
    const url=URL.createObjectURL(workbook),link=document.createElement('a');
    link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    notice(filename+' downloaded. Open the Start Here sheet for instructions. Select '+$('upload').getAttribute('aria-label')+' and choose your saved file to display it.');
  } catch(e) {notice('Excel download failed. '+e.message,true);}
}
$('blankTemplate').onclick=()=>downloadWorkbook(true);
$('sample').onclick=()=>downloadWorkbook(false);
window.addEventListener('beforeprint',preparePrint);
window.addEventListener('afterprint',()=>$('printpages').replaceChildren());
initTours();initTestSquare();setZoom(1);redraw();

(() => {
  const toggle = document.getElementById('mobileView');
  const directory = document.querySelector('.directory');
  const compact = window.matchMedia('(max-width:750px)');
  function setSchedule(open) {
    document.body.classList.toggle('schedule-view',open);
    toggle.setAttribute('aria-expanded',String(open));
    toggle.textContent=open ? 'Back to floorplan' : 'Office schedule';
  }
  toggle.addEventListener('click',()=>{
    const open=!document.body.classList.contains('schedule-view');
    setSchedule(open);
    if(open) directory.querySelector('h2').focus({preventScroll:true});
  });
  directory.querySelector('h2').tabIndex=-1;
  directory.addEventListener('click',e=>{
    const office=e.target.closest('button[data-office]');
    if(!office || !compact.matches)return;
    setSchedule(false);
    document.querySelector('#stage [data-office="'+office.dataset.office+'"]')?.focus({preventScroll:true});
  });
  compact.addEventListener('change',()=>setSchedule(false));
})();
