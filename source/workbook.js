const DAY_MS = 86400000;
const SHEET_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const DOC_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const allIds = Object.values(PLANS).flatMap(floor => floor.rooms.map(room => room.id));
const validIds = new Set(allIds);
const testId='TEST';
function defaultTestOffice(day){return {date:day,vacantDate:day,autoVacant:true,agreement:null,override:'',tours:[]};}
function applyVacancyDay(row,day){
  if(row?.autoVacant){row.date=day;row.vacantDate=day;}
}
const mergedOffices = new Map([['A-08','A-07'],['A-10','A-09']]);
function civilDay(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const ms = Date.parse(iso + 'T00:00:00Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0,10) !== iso) return null;
  return ms / DAY_MS;
}
function dayString(day) { return new Date(day * DAY_MS).toISOString().slice(0,10); }
function todayString() {
  const now = new Date();
  return [String(now.getFullYear()),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
}
const overrideOptions=['Tour','Sales hold'];
const previousSalesLabels=new Set(['in negotiation','negotiation','escrow','in escrow']);
function clockValue(minutes) {
  return [Math.floor(minutes/60),minutes%60].map(v=>String(v).padStart(2,'0')).join(':');
}
function parseTime(raw) {
  const text=String(raw??'').trim();
  if (/^(?:0?(?:\.\d+)?|0)$/.test(text) && text && Number(text)<1)
    return clockValue(Math.min(1439,Math.round(Number(text)*1440)));
  const m=text.match(/^(\d{1,2}):(\d{2})(?::00)?\s*(am|pm)?$/i);
  if (!m || +m[2]>59 || (m[3] ? +m[1]<1 || +m[1]>12 : +m[1]>23))
    throw new Error('Enter a tour time such as 9:30 AM or 14:15.');
  const h=m[3]?(+m[1]%12)+(m[3].toLowerCase()==='pm'?12:0):+m[1];
  return clockValue(h*60+Number(m[2]));
}
function clockLabel(time) {
  const h=Number(time.slice(0,2));
  return (h%12||12)+time.slice(2)+(h<12?' AM':' PM');
}
function tourOrder(a,b) { return a.date.localeCompare(b.date)||a.time.localeCompare(b.time); }
function shiftMonths(iso,months){
  const [year,month,day]=iso.split('-').map(Number);
  const last=new Date(Date.UTC(year,month+months,0)).getUTCDate();
  return new Date(Date.UTC(year,month-1+months,Math.min(day,last))).toISOString().slice(0,10);
}
function monthEnd(iso){
  const [year,month]=iso.split('-').map(Number);
  return new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
}
function remainingDays(agreement,asOf){
  return civilDay(agreement.end)-civilDay(asOf)+1;
}
function currentAgreement(row,day){
  const a=row?.agreement;
  return a&&a.begin<=day&&day<=a.end?a:null;
}
function availabilityWindow(row,asOf){
  if(row.override==='Sales hold')return 'Sales hold';
  if(!row.date)return 'Unavailable';
  const days=civilDay(row.date)-civilDay(asOf);
  return days<=0?'Available now':days<=30?'1-30 days':days<=60?'31-60 days':'61+ days';
}
const windowColor={'Available now':'green','1-30 days':'yellow','31-60 days':'red','61+ days':'blue','Unavailable':'blue','Sales hold':'sales'};
function mockRows(asOf) {
  const offsets = [-7,0,12,32,71,24,4,41,null,-1,30,60,0,31,61,1];
  const start = civilDay(asOf);
  let customerNumber=0;
  return new Map(allIds.map(id => {
    // Keep mock dates stable for the original office IDs after the two mergers.
    const i = Number(id.slice(2))-1 + (id.startsWith('B-') ? 33 : 0);
    const offset = offsets[(i*7 + Math.floor(i/13)) % offsets.length];
    const examples={'A-07':[[0,'09:30','Visitor 1'],[1,'10:00','Workspace walkthrough']],'B-04':[[0,'11:00','Visitor 2']],'A-09':[[0,'14:15','Visitor 3']]};
    const tours=(examples[id]||[]).map(([days,time,notes])=>({date:dayString(start+days),time,notes}));
    const override=['A-15','B-24'].includes(id)?'Sales hold':'';
    const availableIn=offset===null?90+(i%70):override?Math.max(1,offset):offset;
    let date=dayString(start+availableIn);
    let agreement=null;
    if(availableIn>0){
      const terms=[6,9,12,18,24].filter(m=>shiftMonths(shiftMonths(date,-m),m)===date);
      const months=terms[customerNumber%terms.length];
      const originalBegin=shiftMonths(date,-months);
      const end=monthEnd(dayString(start+availableIn-1));
      date=dayString(civilDay(end)+1);
      const earliestBegin=shiftMonths(date,-24);
      const begin=originalBegin<earliestBegin?earliestBegin:originalBegin;
      agreement={customer:'Customer '+(++customerNumber),begin,end};
    }
    return [id,{date:agreement?date:asOf,vacantDate:agreement?null:asOf,autoVacant:!agreement,agreement,override,tours}];
  }));
}
function xmlChildren(node,tag) { return Array.from(node.getElementsByTagNameNS('*',tag)); }
function zipXmlText(text) {
  const xml = new DOMParser().parseFromString(text,'application/xml');
  if (xml.getElementsByTagName('parsererror').length) throw new Error('The workbook contains invalid XML.');
  return xml;
}
function relativePart(baseFile, target) {
  const path = target.startsWith('/') ? [] : baseFile.split('/').slice(0,-1);
  for (const part of target.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') path.pop(); else path.push(part);
  }
  return path.join('/');
}
function normalizedHeader(value) { return String(value??'').toLowerCase().replace(/[^a-z0-9]/g,''); }
function parseDate(raw, epoch1904) {
  if (raw == null || raw === '') return null;
  const value = String(raw).trim();
  if (/^\d+(\.\d+)?$/.test(value)) {
    const serial = Math.floor(Number(value));
    if (serial < 1 || serial > civilDay('9999-12-31') - civilDay(epoch1904?'1904-01-01':'1899-12-30')) throw new Error('Enter a valid Excel date or YYYY-MM-DD.');
    return dayString(serial + (epoch1904 ? civilDay('1904-01-01') : civilDay(serial < 60 ? '1899-12-31' : '1899-12-30')));
  }
  const us = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const iso = us ? [us[3],us[1].padStart(2,'0'),us[2].padStart(2,'0')].join('-') : value.replace(/T\d{2}:\d{2}:\d{2}.*$/,'');
  if (civilDay(iso) === null) throw new Error('Enter a valid Excel date or YYYY-MM-DD.');
  return iso;
}
async function workbookBytes(file) {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Choose an .xlsx workbook.');
  if (file.size > 8*1024*1024) throw new Error('Choose a workbook smaller than 8 MB.');
  return new Uint8Array(await file.arrayBuffer());
}
async function readWorkbook(bytes,calendarDay=todayString()) {
  const zip = await JSZip.loadAsync(bytes);
  async function xml(path) {
    const part = zip.file(path);
    if (!part) throw new Error('A required Excel workbook part is missing.');
    if (part._data?.uncompressedSize > 16*1024*1024) throw new Error('The worksheet is too large to import.');
    return zipXmlText(await part.async('string'));
  }
  const bookPath = 'xl/workbook.xml';
  const book = await xml(bookPath);
  const automaticVacancies=xmlChildren(book,'definedName').some(n=>n.getAttribute('name')==='AutoVacancyDates');
  const rels = xmlChildren(await xml('xl/_rels/workbook.xml.rels'),'Relationship');
  const sheets = xmlChildren(book,'sheet');
  const sheet = sheets.find(x => x.getAttribute('name').toLowerCase() === 'availability') || sheets[0];
  if (!sheet) throw new Error('The workbook has no worksheet.');
  const relation = rels.find(x=>x.getAttribute('Id')===sheet.getAttributeNS(DOC_REL,'id'));
  if (!relation) throw new Error('The availability worksheet could not be found.');
  const data = await xml(relativePart(bookPath,relation.getAttribute('Target')));
  const sharedRel = rels.find(x=>x.getAttribute('Type')?.endsWith('/sharedStrings'));
  const shared = sharedRel ? xmlChildren(await xml(relativePart(bookPath,sharedRel.getAttribute('Target'))),'si').map(el=>xmlChildren(el,'t').map(t=>t.textContent).join('')) : [];
  const epoch1904 = ['1','true'].includes(xmlChildren(book,'workbookPr')[0]?.getAttribute('date1904'));
  function rowValues(row) {
    const out = {};
    for (const cell of xmlChildren(row,'c')) {
      const key = (cell.getAttribute('r') || '').match(/^[A-Z]+/i)?.[0].toUpperCase();
      const type = cell.getAttribute('t');
      const raw = xmlChildren(cell,'v')[0]?.textContent ?? '';
      if (key) out[key] = type==='s' ? (raw===''?'':shared[Number(raw)]??'') : type==='inlineStr' ? xmlChildren(cell,'t').map(t=>t.textContent).join('') : raw;
    }
    return out;
  }
  const tourSheet=sheets.find(s=>s.getAttribute('name').trim().toLowerCase()==='tours');
  let tourRows=[],tourColumns={},centralTours=false;
  if(tourSheet){
    const part=rels.find(r=>r.getAttribute('Id')===tourSheet.getAttributeNS(DOC_REL,'id'));
    if(!part)throw new Error('The Tours worksheet could not be found.');
    const doc=await xml(relativePart(bookPath,part.getAttribute('Target')));
    tourRows=xmlChildren(doc,'row').filter(row=>Object.values(rowValues(row)).some(v=>String(v).trim()));
    if(tourRows.length){
      tourColumns=Object.fromEntries(Object.entries(rowValues(tourRows.shift())).map(([k,v])=>[normalizedHeader(v),k]));
      if(!tourColumns.officeid||!tourColumns.tourdate||!tourColumns.tourtime)throw new Error('Tours needs Office ID, Tour Date and Tour Time headers.');
      centralTours=Boolean(tourColumns.override);
    }
  }
  // Compare row-relative references while preserving absolute references and quoted Excel strings.
  const sheetFormulas=new WeakMap();
  function columnNumber(col){
    return [...col].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
  }
  function patterns(row,columns,fields){
    const doc=row.ownerDocument;
    if(!sheetFormulas.has(doc))sheetFormulas.set(doc,new Map(xmlChildren(doc,'f')
      .filter(f=>f.getAttribute('t')==='shared'&&f.textContent).map(f=>[f.getAttribute('si'),f])));
    const n=row.getAttribute('r'),byCol=new Map(xmlChildren(row,'c').map(c=>[c.getAttribute('r'),c]));
    return fields.map(name=>{
      const c=byCol.get(columns[name]+n);
      let f=c&&xmlChildren(c,'f')[0];
      if(f?.getAttribute('t')==='shared'&&!f.textContent)f=sheetFormulas.get(doc).get(f.getAttribute('si'));
      if(!f?.textContent)return '';
      const [,col,rowNumber]=f.parentElement.getAttribute('r').match(/^([A-Z]+)(\d+)$/);
      return f.textContent.replace(/"(?:[^"]|"")*"|(?<![A-Za-z0-9_.])(\$?)([A-Z]{1,3})(\$?)([1-9]\d*)\b(?!\()/g,
        (token,ac,letters,ar,digits)=>letters?'C'+(ac?'$'+letters:columnNumber(letters)-columnNumber(col))+'R'+(ar?'$'+digits:digits-rowNumber):token);
    });
  }
  const officePatterns=new Map(),agreementPatterns=new Map();
  let cols;
  const result = new Map();
  const retired = new Set();
  const incompleteTours=[];
  let testError='',testExcel=null,testLine=null;
  function readFor(id,action){
    if(id!==testId){action();return;}
    try{action();}catch(error){testError=error.message;}
  }
  for (const row of xmlChildren(data,'row')) {
    const values = rowValues(row);
    if (!Object.values(values).some(v=>String(v).trim())) continue;
    if (!cols) {
      const headers = Object.fromEntries(Object.entries(values).map(([col,v])=>[normalizedHeader(v),col]));
      if (!headers.officeid || !headers.availabledate) continue;
      cols = {id:headers.officeid,date:headers.availabledate,override:headers.override,tourDate:headers.tourdate,tourTime:headers.tourtime,headers};
      continue;
    }
    const line = row.getAttribute('r') || '?';
    const id = String(values[cols.id]||'').trim().toUpperCase();
    const rawDate = String(values[cols.date]||'').trim();
    if (!id && !rawDate) continue;
    if (mergedOffices.has(id)) { retired.add(id); continue; }
    if (!validIds.has(id)&&id!==testId) throw new Error('Row '+line+' has an unknown office ID. Use an ID from the mock workbook.');
    officePatterns.set(id,patterns(row,cols.headers,['availabledate','unavailable','availabilitywindow','mapfill','tourpattern','customer','agreementbegindate','agreementenddate','timeremaining',...(centralTours?['override','tourdate','tourtime']:[])]));
    if(id===testId){
      testLine=line;
      testExcel=Object.fromEntries(['availabilitywindow','unavailable','mapfill','tourpattern','timeremaining','customer','agreementbegindate','agreementenddate','availabledate'].map(k=>[k,values[cols.headers[k]]??'']));
    }
    readFor(id,()=>{
      if (result.has(id)) throw new Error('Row '+line+' repeats '+id+'. Use one row per office.');
      let date;
      try { date=parseDate(rawDate,epoch1904); }
      catch(e){ throw new Error('Row '+line+' ('+id+'). '+e.message); }
      const overrideText=centralTours?'':String(values[cols.override]||'').trim();
      const normalized=overrideText.toLowerCase();
      const override=previousSalesLabels.has(normalized)?'Sales hold':overrideOptions.find(o=>o.toLowerCase()===normalized)||'';
      if(overrideText && overrideText.toLowerCase()!=='automatic' && !override)throw new Error('Row '+line+' ('+id+') has an unknown override.');
      const office={date,override,tours:[],tourSources:{}};
      if(!centralTours)addAppointment(office,values[cols.tourDate],values[cols.tourTime],'Availability row '+line,id);
      result.set(id,office);
    });
  }
  if (!cols) throw new Error('Include the headers Office ID and Available Date.');
  for (const id of retired) {
    const parent=mergedOffices.get(id);
    if (!result.has(parent)) throw new Error(id+' is part of '+parent+'. Enter the availability under '+parent+' and upload again.');
  }
  if (!result.size) throw new Error('The workbook has no office rows.');
  const agreementSheet=sheets.find(s=>s.getAttribute('name').trim().toLowerCase()==='agreements');
  if(agreementSheet){
    const part=rels.find(r=>r.getAttribute('Id')===agreementSheet.getAttributeNS(DOC_REL,'id'));
    if(!part)throw new Error('The Agreements worksheet could not be found.');
    const doc=await xml(relativePart(bookPath,part.getAttribute('Target')));
    const seen=new Set();
    let keys;
    for(const entry of xmlChildren(doc,'row')){
      const v=rowValues(entry);
      if(!Object.values(v).some(x=>String(x).trim()))continue;
      if(!keys){
        keys=Object.fromEntries(Object.entries(v).map(([k,s])=>[normalizedHeader(s),k]));
        if(!['officeid','customer','agreementbegindate','agreementenddate','availabledatewithoutagreement'].every(k=>keys[k]))
          throw new Error('Agreements needs the five headers from the mock workbook.');
        continue;
      }
      const loc='Agreements row '+entry.getAttribute('r');
      const id=String(v[keys.officeid]||'').trim().toUpperCase();
      if(id===testId&&!result.has(id))continue;
      readFor(id,()=>{
        if(!result.has(id)||seen.has(id))throw new Error(loc+' needs a unique office from Availability.');
        seen.add(id);
        agreementPatterns.set(id,patterns(entry,keys,['agreementenddate','90daysaftertermend',...(automaticVacancies?['availabledatewithoutagreement']:[])]));
        const row=result.get(id),customer=String(v[keys.customer]||'').trim();
        try{
          const begin=parseDate(v[keys.agreementbegindate],epoch1904);
          const endInput=parseDate(v[keys.agreementendmonth||keys.agreementenddate],epoch1904);
          const end=endInput?monthEnd(endInput):null;
          row.autoVacant=automaticVacancies&&!customer&&!endInput;
          row.vacantDate=automaticVacancies?null:parseDate(v[keys.availabledatewithoutagreement],epoch1904);
          applyVacancyDay(row,calendarDay);
          row.agreement=null;
          if(customer&&begin&&end&&end>=begin)row.agreement={customer,begin,end};
          else if((begin&&end&&end<begin)||(!automaticVacancies&&(customer||begin||end)))
            throw new Error('Enter a customer and a valid begin and end date in order.');
          row.date=end?dayString(civilDay(end)+1):row.vacantDate;
        }catch(e){throw new Error(loc+' ('+id+'). '+e.message);}
      });
    }
  }
  function addAppointment(office,d,t,location,id,notes='') {
    if(!d&&!t)return;
    if(!d||!t||!id){incompleteTours.push(location+(id?' ('+id+')':''));return;}
    try {
      const date=parseDate(d,epoch1904);
      const visit={date,time:parseTime(t)},key=tourKey(visit);
      if(!office.tourSources[key]){office.tours.push(visit);office.tourSources[key]=[];}
      const memo=String(notes??'').trim();
      if(memo){
        const saved=office.tours.find(t=>tourKey(t)===key);
        saved.notes=[...new Set([saved.notes,memo].filter(Boolean))].join(' / ');
      }
      office.tourSources[key].push(location);
    } catch(error){throw new Error(location+' ('+id+'). '+error.message);}
  }
  for(const entry of tourRows){
    const values=rowValues(entry),keys=tourColumns;
    const id=String(values[keys.officeid]||'').trim().toUpperCase();
    const loc='Tours row '+entry.getAttribute('r');
    const d=values[keys.tourdate],t=values[keys.tourtime];
    const hold=String(values[keys.override]||'').trim().toLowerCase();
    if(id===testId&&!result.has(id))continue;
    readFor(id,()=>{
      if(hold&&!['sales hold','automatic'].includes(hold))throw new Error(loc+' has an invalid override. Choose Sales hold or clear the cell.');
      if(((id&&d&&t)||hold)&&!result.has(id))throw new Error(loc+' needs an office listed on Availability.');
      const office=result.get(id);
      if(hold==='sales hold')office.override='Sales hold';
      addAppointment(office,d,t,loc,id,values[keys.notes]);
    });
  }
  for(const row of result.values())row.tours.sort(tourOrder);
  const test={office:result.get(testId)||null,line:testLine,centralTours,error:testError,excel:testExcel,epoch1904};
  result.delete(testId);
  if(!result.size)throw new Error('The workbook has no office rows.');
  if(test.line){
    const matches=(group,id)=>{
      const reference=group.get(testId),other=group.get(id);
      return reference?.every((v,i)=>v&&v===other?.[i]);
    };
    test.formulaDifferences=[...result.keys()].filter(id=>!matches(officePatterns,id)||!matches(agreementPatterns,id));
    test.checkedOffices=result.size;
  }
  return {rows:result,retired,incompleteTours,test};
}
function makeBlankWorkbook(asOf) {
  const empty=new Map(allIds.map(id=>[id,defaultTestOffice(null)]));
  return makeMockWorkbook(asOf,empty,defaultTestOffice(null));
}
async function makeMockWorkbook(asOf, rows=mockRows(asOf), testOffice=defaultTestOffice(asOf)) {
  const zip=new JSZip();
  const add=(path,xml)=>zip.file(path,XML_DECL+xml);
  const rel=(id,type,target)=>'<Relationship Id="'+id+'" Type="'+DOC_REL+'/'+type+'" Target="'+target+'"/>';
  const escapeXml=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const cell=(ref,v,style=0)=>'<c r="'+ref+'" s="'+style+'" t="inlineStr"><is><t>'+escapeXml(v)+'</t></is></c>';
  const calc=(ref,formula,value,style=0)=>'<c r="'+ref+'" s="'+style+'"'+(typeof value==='number'?'':' t="str"')+'><f>'+escapeXml(formula)+'</f><v>'+escapeXml(value)+'</v></c>';
  const numeric=(ref,value,style)=>'<c r="'+ref+'" s="'+style+'">'+(value==null?'':'<v>'+value+'</v>')+'</c>';
  const epoch=civilDay('1899-12-30');
  const excelDate=date=>date?civilDay(date)-epoch:null;
  const excelTime=time=>time?(Number(time.slice(0,2))*60+Number(time.slice(3)))/1440:null;
  const header=['Office ID','Available Date','Unavailable','Override','Tour Date','Tour Time','Availability window','Map fill','Tour pattern','Customer','Agreement Begin Date','Agreement End Date','Time Remaining'].map((v,i)=>cell('ABCDEFGHIJKLM'[i]+'1',v,1)).join('');
  const colors=['green','yellow','red','blue','plum'].map(key=>OFFICE_COLORS[key]).concat('FFFFFF');
  const currentDay=todayString();
  const datedVisits=[],salesHolds=[];
  const registerHeads=['Office ID','Customer','Agreement Begin Date','Agreement End Month','Agreement End Date','Available Date Without Agreement','90 Days After Term End'];
  let register='<row r="1" ht="24" customHeight="1">'+registerHeads.map((v,i)=>cell('ABCDEFG'[i]+'1',v,1)).join('')+'</row>';
  let entries='<row r="1" ht="24" customHeight="1">'+header+'</row>';
  let index=1;
  for (const [id,row] of [...rows,[testId,testOffice]]) {
    index++;
    const visits=[...(row.tours||[])].sort(tourOrder);
    const first=visits.find(t=>t.date>=currentDay);
    datedVisits.push(...visits.map(visit=>({...visit,id})));
    if(row.override==='Sales hold')salesHolds.push({id,override:'Sales hold'});
    const ref='B'+index;
    const a=row.agreement,active=currentAgreement(row,currentDay);
    const availableDate=a?dayString(civilDay(a.end)+1):currentDay;
    const endInput='D'+index;
    const lastDay=calc('E'+index,'IF(ISNUMBER('+endInput+'),EOMONTH('+endInput+',0),"")',excelDate(a?.end)??'',2);
    register+='<row r="'+index+'">'+cell('A'+index,id)+cell('B'+index,a?.customer||'',6)+
      numeric('C'+index,excelDate(a?.begin),7)+numeric(endInput,excelDate(a?.end),8)+lastDay+
      calc('F'+index,'IF(AND(B'+index+'="",D'+index+'=""),TODAY(),"")',a?'':excelDate(currentDay),2)+calc('G'+index,'IF(E'+index+'="","",E'+index+'+90)',a?excelDate(a.end)+90:'',2)+'</row>';
    const lookup=col=>'IFERROR(VLOOKUP($A'+index+',AgreementData,'+col+',FALSE),0)';
    const begin='N('+lookup(3)+')',end='N('+lookup(5)+')',vacant='N('+lookup(6)+')',name=lookup(2);
    const availability=calc(ref,'IF('+end+'>0,'+end+'+1,IF('+vacant+'>0,'+vacant+',""))',excelDate(availableDate),2);
    const currentCustomer=calc('J'+index,'IF(AND('+name+'<>0,'+begin+'>0,'+begin+'<=TODAY(),'+end+'>=TODAY()),'+name+',"")',active?.customer||'');
    const beginCell=calc('K'+index,'IF(J'+index+'="","",'+begin+')',active?excelDate(active.begin):'',2);
    const endCell=calc('L'+index,'IF(J'+index+'="","",'+end+')',active?excelDate(active.end):'',2);
    const remaining=calc('M'+index,'IF(ISNUMBER(L'+index+'),L'+index+'-TODAY()+1,"")',active?remainingDays(active,currentDay):'',5);
    const window=availabilityWindow({...row,date:availableDate},currentDay);
    const formula='IF(D'+index+'="Sales hold","Sales hold",IF('+ref+'="","Unavailable",IF(NOT(ISNUMBER('+ref+')),"Check date",IF('+ref+'&lt;=TODAY(),"Available now",IF('+ref+'&lt;=TODAY()+30,"1-30 days",IF('+ref+'&lt;=TODAY()+60,"31-60 days","61+ days"))))))';
    const fillCode=['green','yellow','red','blue','sales'].indexOf(windowColor[window]);
    const fillFormula='IF(D'+index+'="Sales hold",4,IF(G'+index+'="Available now",0,IF(G'+index+'="1-30 days",1,IF(G'+index+'="31-60 days",2,IF(OR(G'+index+'="61+ days",G'+index+'="Unavailable"),3,5)))))';
    const hasTour=(row.tours||[]).some(t=>t.date>=currentDay);
    const sameOffice='Tours!$A:$A,$A'+index;
    const completeTime='Tours!$C:$C,"<>",Tours!$C:$C,">=0",Tours!$C:$C,"<1"';
    const upcoming=sameOffice+',Tours!$B:$B,">="&TODAY(),'+completeTime;
    const hold=calc('D'+index,'IF(COUNTIFS('+sameOffice+',Tours!$D:$D,"Sales hold"),"Sales hold","")',row.override==='Sales hold'?'Sales hold':'');
    const nextDate=calc('E'+index,'IF(I'+index+',_xlfn.MINIFS(Tours!$B:$B,'+upcoming+'),"")',excelDate(first?.date)??'',2);
    const nextTime=calc('F'+index,'IF(I'+index+',_xlfn.MINIFS(Tours!$C:$C,'+sameOffice+',Tours!$B:$B,E'+index+','+completeTime+'),"")',excelTime(first?.time)??'',3);
    const tourFlag=calc('I'+index,'--(COUNTIFS('+upcoming+')>0)',Number(hasTour));
    const unavailable=calc('C'+index,'IF(G'+index+'="Available now","No","Yes")',window==='Available now'?'No':'Yes');
    entries+='<row r="'+index+'">'+cell('A'+index,id)+availability+unavailable+
      hold+nextDate+nextTime+
      '<c r="G'+index+'" t="str"><f>'+formula+'</f><v>'+window+'</v></c>'+
      '<c r="H'+index+'"><f>'+fillFormula+'</f><v>'+fillCode+'</v></c>'+
      tourFlag+
      currentCustomer+beginCell+endCell+remaining+'</row>';
  }
  add('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet4.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet5.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
  add('_rels/.rels','<Relationships xmlns="'+PKG_REL+'">'+rel('rId1','officeDocument','xl/workbook.xml')+'</Relationships>');
  const namedRanges='<definedName name="AutoVacancyDates">Agreements!$F$2:$F$'+index+'</definedName><definedName name="AgreementData">Agreements!$A$2:$G$'+index+'</definedName><definedName name="OfficeStyles">Availability!$A$2:$I$'+index+'</definedName><definedName name="OfficeList">Availability!$A$2:$A$'+index+'</definedName><definedName name="TourDates">Choices!$A$1:$A$374</definedName><definedName name="TourTimes">Choices!$B$1:$B$96</definedName><definedName name="AgreementMonths">Choices!$C$1:$C$85</definedName>';
  add('xl/workbook.xml','<workbook xmlns="'+SHEET_NS+'" xmlns:r="'+DOC_REL+'"><sheets><sheet name="Availability" sheetId="1" r:id="rId1"/><sheet name="Tours" sheetId="2" r:id="rId3"/><sheet name="Agreements" sheetId="4" r:id="rId5"/><sheet name="Start Here" sheetId="5" r:id="rId6"/><sheet name="Choices" sheetId="3" state="hidden" r:id="rId4"/></sheets><definedNames>'+namedRanges+'</definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>');
  add('xl/_rels/workbook.xml.rels','<Relationships xmlns="'+PKG_REL+'">'+rel('rId1','worksheet','worksheets/sheet1.xml')+rel('rId2','styles','styles.xml')+rel('rId3','worksheet','worksheets/sheet2.xml')+rel('rId4','worksheet','worksheets/sheet3.xml')+rel('rId5','worksheet','worksheets/sheet4.xml')+rel('rId6','worksheet','worksheets/sheet5.xml')+'</Relationships>');
  const solid=colors.map(rgb=>'<dxf><fill><patternFill patternType="solid"><fgColor rgb="FF'+rgb+'"/><bgColor rgb="FF'+rgb+'"/></patternFill></fill></dxf>');
  const striped=colors.map(rgb=>'<dxf><fill><patternFill patternType="lightUp"><fgColor rgb="FF'+OFFICE_COLORS.hatch+'"/><bgColor rgb="FF'+(rgb==='FFFFFF'?OFFICE_COLORS.tourNeutral:rgb)+'"/></patternFill></fill></dxf>');
  const pastDateStyle=solid.length+striped.length;
  const differentialStyles='<dxfs count="'+(pastDateStyle+1)+'">'+solid.join('')+striped.join('')+'<dxf><numFmt numFmtId="167" formatCode="yyyy-mm-dd&quot; (past)&quot;"/></dxf></dxfs>';
  const inputStyles=[0,164,165].map(n=>'<xf numFmtId="'+n+'" fontId="0" fillId="0" borderId="0" xfId="0" applyProtection="1" applyNumberFormat="1"><protection locked="0"/></xf>').join('');
  add('xl/styles.xml','<styleSheet xmlns="'+SHEET_NS+'"><numFmts count="3"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="mmm yyyy"/><numFmt numFmtId="166" formatCode="[=1]0&quot; day&quot;;0&quot; days&quot;"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF175551"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="18" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'+inputStyles+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'+differentialStyles+'</styleSheet>');
  const validation=(range,source,title,prompt,strict=false)=>'<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="'+(strict?'1':'0')+'" errorStyle="stop" promptTitle="'+title+'" prompt="'+prompt+'" errorTitle="Invalid choice" error="Choose a value from the list." sqref="'+range+'"><formula1>'+source+'</formula1></dataValidation>';
  // Keep the familiar dropdown while accepting any valid date or minute outside its suggested list.
  function suggested(range,list,test,title,prompt){
    const ref=range.split(':')[0];
    const formula='IF(IFERROR(AND('+test+',COUNTIF('+list+','+ref+')=0),FALSE),'+ref+','+list+')';
    return validation(range,escapeXml(formula),title,prompt,true);
  }
  function dateEntry(range,list,title,prompt){
    const ref=range.split(':')[0];
    const valid='ISNUMBER('+ref+'),'+ref+'=INT('+ref+'),'+ref+'>0,'+ref+'<=2958465,'+ref+'<>60';
    return suggested(range,list,valid,title,prompt);
  }
  const protect='<sheetProtection sheet="1" objects="1" scenarios="1" autoFilter="0"/>';
  function colorRules(lastCol,lastRow,fill,tour,extraColumn='',extraEnd=extraColumn,priority=0){
    const rule=(style,formula)=>'<cfRule type="expression" dxfId="'+style+'" priority="'+(++priority)+'" stopIfTrue="1"><formula>'+formula+'</formula></cfRule>';
    const hatch=colors.map((_,i)=>rule(colors.length+i,'AND('+fill+'='+i+','+tour+'=1)')).join('');
    const solidRules=()=>colors.map((_,i)=>rule(i,fill+'='+i)).join('');
    return '<conditionalFormatting sqref="A2:A'+lastRow+'">'+hatch+'</conditionalFormatting>'+
      '<conditionalFormatting sqref="A2:'+lastCol+lastRow+'">'+solidRules()+'</conditionalFormatting>'+
      (extraColumn?'<conditionalFormatting sqref="'+extraColumn+'2:'+extraEnd+lastRow+'">'+solidRules()+'</conditionalFormatting>':'');
  }
  const conditions=colorRules('G',index,'$H2','$I2','J','M');
  const officeLookup=col=>'IF($A2="",-1,IFERROR(VLOOKUP($A2,OfficeStyles,'+col+',FALSE),-1))';
  const pastDates='<conditionalFormatting sqref="B2:B1048576"><cfRule type="expression" dxfId="'+pastDateStyle+'" priority="1"><formula>AND(ISNUMBER($B2),$B2&lt;TODAY())</formula></cfRule></conditionalFormatting>';
  const tourConditions=pastDates+colorRules('E',1048576,officeLookup(8),officeLookup(9), '', '', 1);
  add('xl/worksheets/sheet1.xml','<worksheet xmlns="'+SHEET_NS+'"><dimension ref="A1:M'+index+'"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols><col min="1" max="1" width="14" customWidth="1"/><col min="2" max="2" width="19" style="2" customWidth="1"/><col min="3" max="3" width="16" customWidth="1"/><col min="4" max="4" width="21" customWidth="1"/><col min="5" max="5" width="18" style="2" customWidth="1"/><col min="6" max="6" width="17" style="3" customWidth="1"/><col min="7" max="7" width="24" customWidth="1"/><col min="8" max="9" hidden="1" width="12" customWidth="1"/><col min="10" max="10" width="19" customWidth="1"/><col min="11" max="12" width="24" style="2" customWidth="1"/><col min="13" max="13" width="21" customWidth="1"/></cols><sheetData>'+entries+'</sheetData>'+protect+'<autoFilter ref="A1:M'+index+'"/>'+conditions+'<headerFooter><oddFooter>&amp;CSample floor plan</oddFooter></headerFooter></worksheet>');
  const tourHeaders=['Office ID','Tour Date','Tour Time','Override','Notes'];
  const heads=tourHeaders.map((v,i)=>cell('ABCDE'[i]+'1',v,1)).join('');
  let tourEntries='<row r="1" ht="24" customHeight="1">'+heads+'</row>', tourIndex=1;
  const scheduled=datedVisits.sort((a,b)=>tourOrder(a,b)||a.id.localeCompare(b.id)).concat(salesHolds);
  for(const t of scheduled){
    tourIndex++;
    tourEntries+='<row r="'+tourIndex+'">'+cell('A'+tourIndex,t.id)+numeric('B'+tourIndex,excelDate(t.date),2)+numeric('C'+tourIndex,excelTime(t.time),3)+cell('D'+tourIndex,t.override||'')+cell('E'+tourIndex,t.notes||'')+'</row>';
  }
  const tourRules=[
    validation('A2:A1048576','OfficeList','Office','Choose the office. Repeat its ID on another row for an additional visit.',true),
    dateEntry('B2:B1048576','TourDates','Tour date','Choose or enter a valid date. It displays as YYYY-MM-DD.'),
    suggested('C2:C1048576','TourTimes','ISNUMBER(C2),C2>=0,C2<1,ABS(C2*1440-ROUND(C2*1440,0))<0.000001','Tour time','Choose a time or enter a time to the nearest minute.'),
    validation('D2:D1048576','&quot;Automatic,Sales hold&quot;','Override','Choose Sales hold to reserve an office. Clear the hold or choose Automatic to release it.',true)
  ];
  const tourRange='A1:E'+Math.max(2,tourIndex);
  const tableColumns=tourHeaders.map((label,i)=>'<tableColumn id="'+(i+1)+'" name="'+label+'"/>').join('');
  add('xl/tables/table1.xml','<table xmlns="'+SHEET_NS+'" id="1" name="TourLog" displayName="TourLog" ref="'+tourRange+'" totalsRowShown="0"><autoFilter ref="'+tourRange+'"/><tableColumns count="5">'+tableColumns+'</tableColumns><tableStyleInfo name="TableStyleMedium4" showFirstColumn="0" showLastColumn="0" showRowStripes="0" showColumnStripes="0"/></table>');
  add('xl/worksheets/_rels/sheet2.xml.rels','<Relationships xmlns="'+PKG_REL+'">'+rel('rId1','table','../tables/table1.xml')+'</Relationships>');
  add('xl/worksheets/sheet2.xml','<worksheet xmlns="'+SHEET_NS+'" xmlns:r="'+DOC_REL+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols><col min="1" max="1" width="18" customWidth="1"/><col min="2" max="2" width="21" style="2" customWidth="1"/><col min="3" max="3" width="19" style="3" customWidth="1"/><col min="4" max="4" width="21" customWidth="1"/><col min="5" max="5" width="45" customWidth="1"/></cols><sheetData>'+tourEntries+'</sheetData>'+tourConditions+'<dataValidations count="4">'+tourRules.join('')+'</dataValidations><tableParts count="1"><tablePart r:id="rId1"/></tableParts></worksheet>');
  let choices='';
  for(let i=0;i<374;i++){
    const r=i+1, offset=i-7;
    choices+='<row r="'+r+'"><c r="A'+r+'" s="2"><f>TODAY()'+(offset<0?'':'+')+offset+'</f><v>'+(excelDate(todayString())+offset)+'</v></c>'+
      (i<96?numeric('B'+r,i/96,3):'')+
      (i<85?calc('C'+r,'EOMONTH(TODAY(),'+(i-24)+')',excelDate(monthEnd(shiftMonths(currentDay,i-24))),4):'')+'</row>';
  }
  add('xl/worksheets/sheet3.xml','<worksheet xmlns="'+SHEET_NS+'"><sheetData>'+choices+'</sheetData>'+protect+'</worksheet>');
  const agreementDates=[
    dateEntry('C2:C'+index,'TourDates','Agreement begin date','Enter the first day of the agreement. You can type a date outside the list.'),
    dateEntry('D2:D'+index,'AgreementMonths','Agreement end month','Choose the final month, or type a date in that month. The end date is always its last calendar day.')
  ];
  add('xl/worksheets/sheet4.xml','<worksheet xmlns="'+SHEET_NS+'"><dimension ref="A1:G'+index+'"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols><col min="1" max="1" width="15" customWidth="1"/><col min="2" max="2" width="20" customWidth="1"/><col min="3" max="3" width="25" style="2" customWidth="1"/><col min="4" max="4" width="25" style="4" customWidth="1"/><col min="5" max="5" width="25" style="2" customWidth="1"/><col min="6" max="6" width="38" style="2" customWidth="1"/><col min="7" max="7" width="27" style="2" customWidth="1"/></cols><sheetData>'+register+'</sheetData>'+protect+'<autoFilter ref="A1:G'+index+'"/><dataValidations count="'+agreementDates.length+'">'+agreementDates.join('')+'</dataValidations></worksheet>');
  const instructions=[
    'Office availability | Getting started',
    'Create a new template downloads an empty workbook with the office IDs, formulas and dropdowns in place.',
    'Mock workbook downloads an example workbook with sample agreements, holds and tours.',
    'Save your workbook in a folder you can find. Open the floor plan in desktop Chrome or Edge.',
    'Select Link workbook and choose that saved Excel file. Live schedule confirms the connection.',
    'Save edits in Excel to update the map. If it shows Uploaded snapshot, upload the file again after each save.',
    'On Agreements, enter or paste values in B:D. F shows today when both customer and end month are blank.',
    'Tours add stripes to the availability color. A sales hold reserves the office and turns it purple.',
    'On Tours, add each visit on the next row. Select its Office ID, date and time. Use a separate row for a sales hold.',
    'In Notes, enter a visitor name or the reason for that visit. It appears on the daily tour list and printout.',
    'The map and daily list show today and future visits. Earlier dates stay on Tours and are marked (past).',
    'Keep old rows for history, or right-click a cell and choose Delete > Table Rows to close the gap.',
    'To try a visit, select TEST as the Office ID on a new Tours row. The test square shows the result.'
  ];
  const guide= instructions.map((line,i)=>'<row r="'+(i+1)+'" ht="'+(i===0?28:22)+'" customHeight="1">'+cell('A'+(i+1),line,i===0?1:0)+'</row>').join('');
  add('xl/worksheets/sheet5.xml','<worksheet xmlns="'+SHEET_NS+'"><cols><col min="1" max="1" width="125" customWidth="1"/></cols><sheetData>'+guide+'</sheetData>'+protect+'</worksheet>');
  return zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
