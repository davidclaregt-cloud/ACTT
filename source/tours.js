let refreshTourSource=async()=>true,loadedWorkbookBytes=null;
function tourKey(t){return t.date+' '+t.time;}
function toursFor(id){
  const today=todayString();
  return (rows.get(id)?.tours||[]).filter(t=>t.date>=today);
}
function scheduledTours(visits,day){
  const upcoming=visits.filter(t=>t.date>=day);
  return {next:upcoming[0],count:upcoming.length,striped:upcoming.length>0};
}
function tourStatus(id){return scheduledTours(toursFor(id),asOf);}
function describeVisit(t){return fmt(t.date)+' at '+clockLabel(t.time);}
function overrideLabel(state){
  return state.next?'Tour '+describeVisit(state.next)+(state.count>1?' (+'+(state.count-1)+' more)':''):'';
}
function element(tag,text,cls=''){
  const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el;
}
function dailyAgenda(date,forPrint=false){
  const container=document.createElement('div');
  const visits=allIds.flatMap(id=>toursFor(id).filter(t=>t.date===date).map(t=>({...t,id})))
    .sort((a,b)=>a.time.localeCompare(b.time)||a.id.localeCompare(b.id));
  container.append(element('p',new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'))+' · '+visits.length+' '+(visits.length===1?'tour':'tours'),'agenda-sub'));
  for(const [title,group] of [['Morning',visits.filter(t=>t.time<'12:00')],['Afternoon & evening',visits.filter(t=>t.time>='12:00')]]){
    const section=element('section','','agenda-section');
    section.append(element('h3',title));
    if(!group.length)section.append(element('p','No tours scheduled.','no-tours'));
    else{
      const table=document.createElement('table'),thead=table.createTHead(),head=thead.insertRow();
      for(const label of ['Time','Floor','Office','Notes'])head.append(element('th',label));
      const body=table.createTBody();
      for(const entry of group){
        const row=body.insertRow();row.insertCell().textContent=clockLabel(entry.time);
        row.insertCell().textContent='Floor '+entry.id[0];
        const cell=row.insertCell();row.insertCell().textContent=entry.notes||'';
        if(forPrint)cell.textContent=entry.id;
        else{
          const button=element('button',entry.id,'linkbtn');button.title='Locate '+entry.id+' on the plan';
          button.onclick=()=>{$('agenda').close();chooseFloor(entry.id[0]);document.body.classList.remove('schedule-view');$('mobileView').setAttribute('aria-expanded','false');$('mobileView').textContent='Office schedule';selectOffice(entry.id,true);};
          cell.append(button);
        }
      }
      section.append(table);
    }
    container.append(section);
  }
  return container;
}
function renderAgenda(){
  if(!$('agenda').open)return;
  const today=todayString(),picker=$('agendaDate');
  picker.min=today;
  if(civilDay(picker.value)===null||picker.value<today)picker.value=today;
  $('agendaContents').replaceChildren(dailyAgenda(picker.value));
}
function printDailyAgenda(){
  const page=element('section','','tour-print');
  page.append(element('h1','Daily tours'),dailyAgenda($('agendaDate').value,true),element('p','Sample schedule. Tour details are for demonstration purposes.','sample-note'));
  $('printpages').replaceChildren(page);
}
function renderOfficeAppointments(){
  const id=$('tourOffice').value,box=$('officeAppointments');
  box.replaceChildren();
  for(const visit of toursFor(id)){
    const label=element('p',describeVisit(visit),'booked');
    const source=rows.get(id)?.tourSources?.[tourKey(visit)]?.join(' and ');
    if(visit.notes)label.append(element('span',visit.notes,'visit-note'));
    if(source)label.append(element('small',source,'visit-source'));
    box.append(label);
  }
  if(!box.childElementCount)box.append(element('p','No upcoming tours.'));
}
function openOfficeTours(id){
  $('tourOffice').replaceChildren(...allIds.filter(key=>rows.has(key)).map(key=>new Option(key,key)));
  if(id&&rows.has(id))$('tourOffice').value=id;
  renderOfficeAppointments();$('tourEditor').showModal();
}
function initTours(){
  $('openAgenda').onclick=()=>{$('agendaDate').value=todayString();$('agenda').showModal();renderAgenda();};
  $('agendaDate').onchange=()=>{if(!$('agendaDate').value)$('agendaDate').value=todayString();renderAgenda();};
  $('agendaToday').onclick=()=>{$('agendaDate').value=todayString();renderAgenda();};
  $('closeAgenda').onclick=()=>$('agenda').close();
  $('editTours').onclick=()=>openOfficeTours(selected);
  $('closeTours').onclick=()=>$('tourEditor').close();
  $('tourOffice').onchange=renderOfficeAppointments;
  $('printAgenda').onclick=async()=>{
    if(!await refreshTourSource()){$('agendaContents').prepend(element('p','The workbook could not be refreshed. Check the file and try again.','error'));return;}
    renderAgenda();printDailyAgenda();window.print();
  };
  $('exportSchedule').onclick=async()=>{
    try{
      if(!await refreshTourSource())throw new Error('Refresh the workbook before downloading.');
      const blob=loadedWorkbookBytes?new Blob([loadedWorkbookBytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}):await makeMockWorkbook(todayString(),rows,testRecord.office||defaultTestOffice(null));
      const url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download='Office-Tour-Schedule.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){$('agendaContents').prepend(element('p','Download failed. '+e.message));}
  };
}
