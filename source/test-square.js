const testColors=['green','yellow','red','blue','sales'];
const colorNames={green:'Green',yellow:'Yellow',red:'Red',blue:'Blue',sales:'Plum',none:'Unshaded'};

function testReading(office,day){
  const status=officeStatus(office,day),bookings=scheduledTours(office.tours,day),a=currentAgreement(office,day);
  return {color:status.color,window:availabilityWindow(office,day),unavailable:status.color==='green'?'No':'Yes',
    date:office.date||'',customer:a?.customer||'',begin:a?.begin||'',end:a?.end||'',remaining:a?remainingDays(a,day):'',
    count:bookings.count,next:bookings.next?tourKey(bookings.next):'',striped:bookings.striped};
}
function savedDifferences(record,day=todayString()){
  const x=record.excel,now=testReading(record.office,day);
  const dates={availabledate:now.date,agreementbegindate:now.begin,agreementenddate:now.end};
  const expected={availabilitywindow:now.window,unavailable:now.unavailable,mapfill:testColors.indexOf(now.color),
    tourpattern:Number(now.striped),timeremaining:now.remaining,customer:now.customer};
  const errors=Object.keys(expected).filter(k=>String(expected[k])!==x[k]);
  for(const [key,value] of Object.entries(dates)){
    try{if((parseDate(x[key],record.epoch1904)||'')!==value)errors.push(key);}
    catch{errors.push(key);}
  }
  const labels={availabilitywindow:'availability window',mapfill:'fill color',tourpattern:'tour stripes',timeremaining:'time remaining',
    availabledate:'available date',agreementbegindate:'agreement begin',agreementenddate:'agreement end'};
  return errors.map(k=>labels[k]||k);
}
function renderTestSquare(){
  const r=testRecord,reading=r.office&&!r.error?testReading(r.office,asOf):null;
  for(const id of ['openTest','testChip'])$(id).className='test-chip '+(reading?.color||'none')+(reading?.striped?' touring':'');
  const caption=reading?colorNames[reading.color]+' · '+reading.window+(reading.striped?' · tour stripes':''):(r.error?'Check test inputs':'No TEST row');
  $('openTest').title='Test square · '+caption;
  $('openTest').setAttribute('aria-label','Test square, '+caption);
  $('testStatus').textContent=caption;
  $('testGuide').textContent=r.line?(r.centralTours?'Availability row '+r.line+' shows TEST. Edit TEST on Agreements for dates. Select TEST in a new Tours row for a visit or hold.':'Legacy workbook: edit TEST on Availability (row '+r.line+'), Agreements and Tours.')+' Save Excel to refresh a live link.':
    dataset==='Mock schedule'?'Link the workbook to test your own changes. Edit TEST on Agreements or Tours.':'This workbook has no TEST row. The updated workbook includes one. You can still run the built-in checks.';
  $('testDetail').textContent=reading?[
    'As of '+fmt(asOf),'Unavailable: '+reading.unavailable,reading.date?'Available '+fmt(reading.date):'No available date',
    reading.customer?reading.customer+' · '+fmt(reading.begin)+' – '+fmt(reading.end)+' · '+reading.remaining+' '+(reading.remaining===1?'day':'days')+' remaining':'',
    reading.count?(reading.count===1?'1 upcoming tour':reading.count+' upcoming tours')+' · next '+describeVisit(scheduledTours(r.office.tours,asOf).next):'No upcoming tours'
  ].filter(Boolean).join('  ·  '):r.error||'';
  let parity='';
  if(reading&&r.excel){
    const diff=savedDifferences(r);
    parity=diff.length?'Saved Excel values differ for '+diff.join(', ')+'. Recalculate and save the workbook to check again.':'Saved Excel values match the viewer for today.';
  }
  if(r.formulaDifferences){
    const ids=r.formulaDifferences;
    parity+=' '+(ids.length?'Check formulas for '+ids.slice(0,6).join(', ')+(ids.length>6?' and '+(ids.length-6)+' more':'')+'.':r.checkedOffices+' of '+r.checkedOffices+' offices match the TEST formulas on Availability and Agreements.');
  }
  $('testParity').textContent=parity;
}

// Expected results are explicit business examples. The tests read workbooks through the normal importer.
function squareCases(){
  const day='2028-02-28',at=(date,time)=>({date,time});
  const m=at(day,'09:30'),after=at('2028-02-29','14:15'),past=at('2028-02-27','11:00');
  const cases=[];
  function add(label,inputs,color,window,extra={}){
    cases.push({label,asOf:day,inputs,expected:{color,window,unavailable:color==='green'?'No':'Yes',date:inputs.vacant||'',
      customer:'',begin:'',end:'',remaining:'',count:0,next:'',striped:false,...extra}});
  }
  for(const [offset,color,window] of [[-1,'green','Available now'],[0,'green','Available now'],[1,'yellow','1-30 days'],[30,'yellow','1-30 days'],
    [31,'red','31-60 days'],[60,'red','31-60 days'],[61,'blue','61+ days']]){
    add(offset<0?'Past available date':offset===0?'Available today':'Available in '+offset+' days',{vacant:dayString(civilDay(day)+offset)},color,window);
  }
  add('Legacy workbook with no available date',{},'blue','Unavailable');
  add('Sales hold on an available office',{vacant:day,override:'Sales hold'},'sales','Sales hold');
  add('Cleared sales hold',{vacant:day,override:''},'green','Available now');
  const booking=(t,n=1)=>({count:n,next:tourKey(t),striped:true});
  add('Morning tour on a yellow office',{vacant:'2028-03-01',primary:m},'yellow','1-30 days',booking(m));
  add('Afternoon tour on a red office',{vacant:'2028-04-01',extra:[after]},'red','31-60 days',booking(after));
  add('Sales hold with a tour',{vacant:day,override:'Sales hold',primary:m},'sales','Sales hold',booking(m));
  add('Automatic override without an appointment',{vacant:day,override:'Automatic'},'green','Available now');
  add('Past tour',{vacant:day,primary:past},'green','Available now');
  add('Tour date cleared',{vacant:day,primary:at('','09:30')},'green','Available now');
  add('Tour time cleared',{vacant:day,primary:at(day,'')},'green','Available now');
  add('Midnight tour on an unavailable office',{extra:[at(day,'00:00')]},'blue','Unavailable',booking(at(day,'00:00')));
  add('Noon tour',{vacant:day,primary:at(day,'12:00')},'green','Available now',booking(at(day,'12:00')));
  add('Two bookings on separate rows',{vacant:day,primary:m,extra:[after]},'green','Available now',booking(m,2));
  add('Duplicate booking on separate rows',{vacant:day,primary:m,extra:[m]},'green','Available now',booking(m));
  add('Second booking remains after the first clears',{vacant:day,extra:[after]},'green','Available now',booking(after));
  add('Final booking cleared with office ID left on Tours',{vacant:day,extra:[at('','')]},'green','Available now');
  const contract={customer:'Test customer',begin:'2027-09-15',endMonth:'2028-02-10',vacant:'2028-02-01'};
  const active={date:'2028-03-01',customer:'Test customer',begin:'2027-09-15',end:'2028-02-29'};
  add('Midmonth start and leap-year end',contract,'yellow','1-30 days',{...active,remaining:2});
  add('One day left on the final day',contract,'yellow','1-30 days',{...active,remaining:1});cases.at(-1).asOf='2028-02-29';
  add('First-of-month release',contract,'green','Available now',{date:'2028-03-01'});cases.at(-1).asOf='2028-03-01';
  add('Sales hold continues after expiration',{...contract,override:'Sales hold'},'sales','Sales hold',{date:'2028-03-01'});cases.at(-1).asOf='2028-03-01';
  add('Future agreement before its start',{...contract,begin:'2028-03-15',endMonth:'2028-09-07'},'blue','61+ days',{date:'2028-10-01'});
  add('December rollover',{...contract,endMonth:'2027-12-01'},'yellow','1-30 days',
    {date:'2028-01-01',customer:contract.customer,begin:contract.begin,end:'2027-12-31',remaining:1});cases.at(-1).asOf='2027-12-31';
  add('February in a non-leap year',{...contract,begin:'2028-08-25',endMonth:'2029-02-02'},'yellow','1-30 days',
    {date:'2029-03-01',customer:contract.customer,begin:'2028-08-25',end:'2029-02-28',remaining:1});cases.at(-1).asOf='2029-02-28';
  add('Thirty-day month',{...contract,endMonth:'2028-04-03'},'yellow','1-30 days',
    {date:'2028-05-01',customer:contract.customer,begin:contract.begin,end:'2028-04-30',remaining:1});cases.at(-1).asOf='2028-04-30';
  add('Empty customer and end month use today',{automatic:true},'green','Available now',{date:day});
  add('Customer entered without an end month',{automatic:true,customer:'Test customer'},'blue','Unavailable');
  add('End month entered without a customer',{automatic:true,endMonth:'2028-02-12'},'yellow','1-30 days',{date:'2028-03-01'});
  add('Tour on auto-available office',{automatic:true,primary:after},'green','Available now',{date:day,...booking(after)});
  add('Hold and tour on an auto-available office',{automatic:true,override:'Sales hold',primary:m},'sales','Sales hold',{date:day,...booking(m)});
  return cases;
}
async function caseWorkbook(template,scenario){
  const z=await JSZip.loadAsync(template),input=scenario.inputs;
  const serial=date=>date?civilDay(date)-civilDay('1899-12-30'):null;
  const time=value=>value?(Number(value.slice(0,2))*60+Number(value.slice(3)))/1440:null;
  // Historical workbooks allowed direct entry in F. Retain their boundary tests.
  if(!input.automatic){
    const path='xl/workbook.xml',book=zipXmlText(await z.file(path).async('string'));
    xmlChildren(book,'definedName').find(n=>n.getAttribute('name')==='AutoVacancyDates')?.remove();
    z.file(path,new XMLSerializer().serializeToString(book));
  }
  const changedSheets=[[2,{D:input.override||'',B:serial(input.primary?.date),C:time(input.primary?.time)}],
    [4,{B:input.customer||'',C:serial(input.begin),D:serial(input.endMonth),...(input.automatic?{}:{F:serial(input.vacant)})}]];
  for(const [sheet,updates] of changedSheets){
    const path='xl/worksheets/sheet'+sheet+'.xml',doc=zipXmlText(await z.file(path).async('string'));
    const data=xmlChildren(doc,'sheetData')[0],all=xmlChildren(data,'row');
    function assign(row,col,value){
      const ref=col+row.getAttribute('r');
      let cell=xmlChildren(row,'c').find(c=>c.getAttribute('r')===ref);
      if(!cell){cell=doc.createElementNS(SHEET_NS,'c');cell.setAttribute('r',ref);row.append(cell);}
      cell.replaceChildren();cell.removeAttribute('t');
      if(value==null||value==='')return;
      if(typeof value==='number'){
        const v=doc.createElementNS(SHEET_NS,'v');v.textContent=String(value);cell.append(v);
      }else{
        cell.setAttribute('t','inlineStr');const entry=doc.createElementNS(SHEET_NS,'is'),t=doc.createElementNS(SHEET_NS,'t');
        t.textContent=value;entry.append(t);cell.append(entry);
      }
    }
    if(sheet===2){
      let nextRow=Number(all.at(-1).getAttribute('r'));
      function appendTour(fields){
        const row=doc.createElementNS(SHEET_NS,'row');
        row.setAttribute('r',String(++nextRow));data.append(row);
        assign(row,'A',testId);
        for(const [col,value] of Object.entries(fields))assign(row,col,value);
      }
      if(input.primary||input.override)appendTour(updates);
      for(const t of input.extra||[])appendTour({B:serial(t.date),C:time(t.time)});
      const tablePath='xl/tables/table1.xml',table=zipXmlText(await z.file(tablePath).async('string'));
      const range='A1:E'+Math.max(2,nextRow);
      table.documentElement.setAttribute('ref',range);
      xmlChildren(table,'autoFilter')[0].setAttribute('ref',range);
      z.file(tablePath,new XMLSerializer().serializeToString(table));
    }else{
      const row=all.find(r=>xmlChildren(r,'t')[0]?.textContent===testId);
      for(const [col,value] of Object.entries(updates))assign(row,col,value);
    }
    z.file(path,new XMLSerializer().serializeToString(doc));
  }
  return z.generateAsync({type:'uint8array'});
}
function initTestSquare(){
  $('openTest').onclick=()=>{renderTestSquare();$('testDialog').showModal();};
  $('closeTest').onclick=()=>$('testDialog').close();
  $('runChecks').onclick=async()=>{
    const button=$('runChecks'),log=$('checkResults'),summary=$('checkTotal');
    button.disabled=true;log.replaceChildren();log.hidden=false;summary.textContent='Running checks…';
    try{
      const scenarios=squareCases(),day=scenarios[0].asOf;
      const template=await (await makeMockWorkbook(day,new Map([['A-01',defaultTestOffice(day)]]))).arrayBuffer();
      let passed=0;
      for(const s of scenarios){
        let mismatch=[];
        try{
          const imported=await readWorkbook(await caseWorkbook(template,s),s.asOf);
          if(imported.test.error)throw new Error(imported.test.error);
          const actual=testReading(imported.test.office,s.asOf);
          mismatch=Object.keys(s.expected).filter(k=>s.expected[k]!==actual[k]).map(k=>k+' expected '+String(s.expected[k])+' / saw '+String(actual[k]));
          if(imported.rows.size!==1||imported.rows.has(testId))mismatch.push('test row included in office totals');
        }catch(error){mismatch.push(error.message);}
        log.append(element('li',(mismatch.length?'Fail · ':'Pass · ')+s.label+(mismatch.length?' — '+mismatch.join(', '):'')));
        if(!mismatch.length)passed++;
      }
      summary.textContent=passed+' of '+scenarios.length+' checks passed';
    }catch(error){summary.textContent='Checks stopped. '+error.message;}
    finally{button.disabled=false;}
  };
}
