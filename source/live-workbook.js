(() => {
  const pollMs=3000;
  const action=$('upload'), picker=$('file'), printButton=$('print');
  const resume=$('resumeWorkbook');
  let canPickLive=typeof window.showOpenFilePicker==='function';
  let active=null, choosing=false, printing=false, followToday=true;
  let pendingSource=previousWorkbook,rememberedHandle=null,selection=0;

  // Store the read-only file handle separately from the lightweight startup marker.
  function linkStore(access,operation){
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open('office-availability.links',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('files');
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result,tx=db.transaction('files',access);
        const result=operation(tx.objectStore('files'));
        tx.oncomplete=()=>{db.close();resolve(result.result);};
        tx.onabort=()=>{db.close();reject(tx.error);};
      };
    });
  }
  async function remember(file,handle){
    try{localStorage.setItem(sourceKey,JSON.stringify({name:file.name,mode:handle?'live':'snapshot'}));}catch{}
    try{await linkStore('readwrite',s=>handle?s.put({name:file.name,handle},sourceKey):s.delete(sourceKey));}catch{}
  }
  function showSource(name){
    $('sourceFile').textContent=name;
    $('sourceFile').title=name;
    $('sourceFile').hidden=false;
  }
  function savedTime(file){
    return new Date(file.lastModified).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
  }

  function labelPicker() {
    const verb=canPickLive?'Link':'Upload';
    $('workbookAction').textContent=verb;
    $('setupCompact').textContent='Sample only. Save in Excel, then '+verb.toLowerCase()+'.';
    $('setupNote').textContent=canPickLive?'Create a new template for a blank schedule. Save in Excel, then select Link workbook. Mock workbook downloads an example.':'Create a new template for a blank schedule. Save in Excel, then select Upload workbook after each save. Mock workbook downloads an example.';
    action.setAttribute('aria-label',verb+' workbook');
    action.title=canPickLive?'Link an Excel workbook to follow saved changes':'Upload a saved copy of an Excel workbook';
    action.disabled=choosing||printing;
    printButton.disabled=choosing||printing||!!pendingSource;
    resume.hidden=!pendingSource&&!active&&dataset!=='Uploaded snapshot';
    resume.disabled=choosing||printing;
    resume.textContent=active?'Refresh':pendingSource?'Reconnect':'Reload file';
  }
  let lastCalendarDay=todayString();
  function updateDay() {
    const today=todayString();
    if(today===lastCalendarDay)return;
    lastCalendarDay=today;
    for(const row of rows.values())applyVacancyDay(row,today);
    applyVacancyDay(testRecord.office,today);
    if(followToday){asOf=today;$('asof').value=today;}
    redraw();
    if($('tourEditor').open)renderOfficeAppointments();
  }
  $('asof').addEventListener('change',()=>{followToday=$('asof').value===todayString();});

  function sameBytes(a,b) {
    if(a.length!==b.length)return false;
    for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
    return true;
  }
  function importedMessage(next,live) {
    const mergeNote=Array.from(next.retired,id=>' Used '+mergedOffices.get(id)+' for the former '+id+' area.').join('');
    const partial=rows.size<allIds.length?' Omitted offices are unshaded.':'';
    const mode=live?' Saved Excel edits update the plan automatically.':' This is a snapshot. Upload again after editing.';
    return 'Loaded '+rows.size+' of '+allIds.length+' offices.'+mode+partial+mergeNote;
  }
  function tourNote(next) {
    const places=next.incompleteTours;
    if(!places.length)return '';
    return 'Incomplete tours skipped in '+places.slice(0,3).join(', ')+(places.length>3?' and '+(places.length-3)+' more':'')+'. A scheduled tour needs an office, date and time.';
  }
  async function openWorkbook(getSource) {
    if(choosing||printing)return;
    selection++;
    choosing=true;labelPicker();
    try {
      const choice=await getSource();
      if(!choice)return;
      const bytes=await workbookBytes(choice.file);
      const next=await readWorkbook(bytes);
      // Replace the previous source only after the new workbook is fully validated.
      const warning=tourNote(next);
      active=choice.handle?{handle:choice.handle,bytes,pending:null,error:'',warning,saved:savedTime(choice.file)}:null;
      pendingSource=null;rememberedHandle=null;
      loadedWorkbookBytes=bytes;rows=next.rows;testRecord=next.test;dataset=active?'Live schedule':'Uploaded snapshot';
      $('source').title=choice.file.name;
      showSource(choice.file.name);
      selected='';filter='';$('search').value='';
      redraw();notice([importedMessage(next,Boolean(active)),warning].filter(Boolean).join(' '));
      await remember(choice.file,choice.handle);
    } catch(error) {
      if(error.name!=='AbortError')notice('Import stopped. '+error.message+' The previous schedule is still displayed.',true);
    } finally {
      choosing=false;labelPicker();picker.value='';
    }
  }
  action.onclick=()=>{
    if(!canPickLive){picker.click();return;}
    openWorkbook(async()=>{
      let handles;
      try{
        handles=await window.showOpenFilePicker({multiple:false,types:[{description:'Excel workbook',accept:{'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':['.xlsx']}}]});
      }catch(error){
        if(['SecurityError','NotAllowedError','NotSupportedError'].includes(error.name)){
          canPickLive=false;
          notice('Live linking is unavailable in this window. Open the HTML directly in desktop Chrome or Edge for live updates, or choose Upload workbook to load a snapshot.',true);
          return null;
        }
        throw error;
      }
      const handle=handles[0];return {file:await handle.getFile(),handle};
    });
  };
  async function restore(){
    if(!pendingSource){showSource('No workbook linked');return;}
    const info=pendingSource,start=selection;
    showSource(info.name);
    notice('Reconnect '+info.name+' to display its saved office colors and tours.');
    if(info.mode!=='live')return;
    try{
      const stored=await linkStore('readonly',s=>s.get(sourceKey));
      if(start!==selection||!pendingSource||!stored||stored.name!==info.name)return;
      rememberedHandle=stored.handle;
      const permission=await stored.handle.queryPermission({mode:'read'});
      if(start===selection&&permission==='granted')
        await openWorkbook(async()=>({file:await stored.handle.getFile(),handle:stored.handle}));
    }catch{}
  }
  resume.onclick=async()=>{
    if(active){
      const link=active;
      if(await refresh()&&active===link)notice([link.handle.name+' · Workbook saved '+link.saved+'.',link.warning].filter(Boolean).join(' '));
      return;
    }
    if(!rememberedHandle){action.click();return;}
    const handle=rememberedHandle;
    await openWorkbook(async()=>{
      if(await handle.requestPermission({mode:'read'})!=='granted'){
        notice('Choose Link workbook and select '+handle.name+' to resume.');return null;
      }
      return {file:await handle.getFile(),handle};
    });
  };
  picker.onchange=()=>{
    const file=picker.files[0];
    if(file)openWorkbook(()=>({file,handle:null}));
  };
  // A dropped desktop file supplies the same read-only handle as the picker.
  window.addEventListener('dragover',e=>{
    if(e.dataTransfer.types.includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';}
  });
  window.addEventListener('drop',e=>{
    if(!e.dataTransfer.types.includes('Files'))return;
    e.preventDefault();
    const items=Array.from(e.dataTransfer.items).filter(i=>i.kind==='file');
    if(items.length!==1){notice('Choose one Excel workbook at a time.',true);return;}
    const item=items[0],file=item.getAsFile();
    // Request the handle during the drop event, before the transfer is released.
    openWorkbook(async()=>{
      const handle=await item.getAsFileSystemHandle?.();
      if(handle?.kind==='directory'||!file)throw new Error('Choose an .xlsx file.');
      return {file:handle?await handle.getFile():file,handle};
    });
  });

  async function readLatest(link) {
    try {
      const file=await link.handle.getFile();
      const bytes=await workbookBytes(file);
      const changed=!sameBytes(bytes,link.bytes);
      const next=changed?await readWorkbook(bytes):null;
      if(active!==link)return false;
      link.saved=savedTime(file);
      if(next){
        loadedWorkbookBytes=bytes;rows=next.rows;testRecord=next.test;link.bytes=bytes;
      }
      if(changed||link.error){
        const previousError=link.error;
        const previousWarning=link.warning;
        if(next)link.warning=tourNote(next);
        link.error='';dataset='Live schedule';
        const listTop=$('list').scrollTop;
        redraw();$('list').scrollTop=listTop;
        if($('tourEditor').open)renderOfficeAppointments();
        if(link.warning)notice(link.warning);
        else if(previousError || previousWarning)notice('Workbook changes applied.');
      }
      return true;
    } catch(error) {
      if(active!==link)return false;
      const explanation=['NotFoundError','NotReadableError','NotAllowedError'].includes(error.name)
        ?'If the workbook moved or access changed, link it again.':error.message;
      const message='Waiting for a readable workbook. Showing the last valid save. '+explanation;
      if(message!==link.error){
        link.error=message;dataset='Last valid save';$('source').textContent=dataset;notice(message,true);
      }
      return false;
    }
  }
  function refresh() {
    updateDay();
    const link=active;
    if(!link)return Promise.resolve(!pendingSource);
    if(!link.pending)link.pending=readLatest(link).finally(()=>{link.pending=null;});
    return link.pending;
  }
  function poll() {
    if(!document.hidden && !choosing && !printing)void refresh();
  }
  refreshTourSource=refresh;
  setInterval(poll,pollMs);
  window.addEventListener('focus',poll);
  document.addEventListener('visibilitychange',poll);

  printButton.onclick=async()=>{
    if(printing||choosing)return;
    printing=true;labelPicker();
    try {
      // Finish a previous read, then check again at the user's print request.
      if(active?.pending)await active.pending;
      if(!await refresh()){
        notice('Printing paused. '+active.error,true);
        return;
      }
      preparePrint();
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      window.print();
    } finally {printing=false;labelPicker();}
  };
  labelPicker();
  void restore();
})();
