(function(){
 'use strict';
 const PDF_URL='https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
 let E,pdfLoading;
 const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Manila'});
 function startDate(end,days){const d=new Date(end+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-days+1);return d.toISOString().slice(0,10);}
 const pdfText=value=>String(value??'').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/[^\x20-\x7e\xa0-\xff]/g,'?');
 function party(entry){
  if(entry.clientOrSupplier)return entry.clientOrSupplier;
  const quote=(E.state.quotations||[]).find(q=>(entry.quotationNumber!=null&&String(q.number)===String(entry.quotationNumber))||(entry.id&&(q.payments||[]).some(p=>p.ledgerEntryId===entry.id)));
  return quote?.company||quote?.customer||entry.remarks||entry.transactionType||'Transaction';
 }
 async function loadPDF(){
  if(window.PDFLib)return window.PDFLib;
  if(!pdfLoading)pdfLoading=new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src=PDF_URL;
   script.onload=()=>window.PDFLib?resolve(window.PDFLib):reject(Error('PDF library could not load.'));
   script.onerror=()=>{script.remove();pdfLoading=null;reject(Error('Could not load PDF export. Check your connection and retry.'));};
   document.head.append(script);
  });
  return pdfLoading;
 }
 async function fresh(){
  const [ledgerKeys,quoteKeys]=await Promise.all([E.storageListKeys('cashledger:'),E.storageListKeys('quotation:')]);
  if((!ledgerKeys.length&&E.state.cashLedger.length)||(!quoteKeys.length&&E.state.quotations.length))throw Error('Could not refresh account records. Retry before exporting.');
  const [ledger,quotes]=await Promise.all([Promise.all(ledgerKeys.map(k=>E.storageGet(k))),Promise.all(quoteKeys.map(k=>E.storageGet(k)))]);
  if(ledger.some(e=>!e)||quotes.some(e=>!e))throw Error('Some records could not be read. Retry before exporting.');
  E.state.cashLedger=ledger;E.state.quotations=quotes;
 }
 async function makePDF(account,start,end,data){
  const {PDFDocument,StandardFonts,rgb}=await loadPDF();
  const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setTitle('EcoHub SOA - '+account+' - '+start+' to '+end);
  const ink=rgb(.1,.23,.17),muted=rgb(.35,.4,.36),line=rgb(.84,.86,.83);
  const cash=value=>(Number(value)||0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
  const pages=[];let page,y;
  function text(value,x,at,size=9,weight=font,color=ink){page.drawText(pdfText(value),{x,y:at,size,font:weight,color});}
  function right(value,x,at){const s=pdfText(value);text(s,x-font.widthOfTextAtSize(s,9),at);}
  function header(){
   page=pdf.addPage([595.28,841.89]);pages.push(page);y=799;
   text('EcoHub Straw and Packaging',36,y,17,bold);y-=24;
   text('Statement of Account - '+account,36,y,12,bold);y-=18;
   text(start+' to '+end+'  |  Currency: PHP',36,y,10);
   y-=20;text('Opening balance: '+cash(data.openingBalance),36,y);
   y-=16;text('Cash in: '+cash(data.moneyIn)+'    Cash out: '+cash(data.moneyOut),36,y);
   y-=16;text('Balance adjustments: '+cash(data.adjustments)+'    Closing balance: '+cash(data.endingBalance),36,y);
   y-=24;
   [['Date',36],['Client / Supplier / Transaction',110],['Cash In',348],['Cash Out',417],['Balance',492]].forEach(([v,x])=>text(v,x,y,9,bold));
   page.drawLine({start:{x:36,y:y-7},end:{x:559,y:y-7},thickness:1,color:ink});y-=23;
  }
  function wrap(value,width){
   const output=[];let part='';
   for(const char of pdfText(value)){
    if(font.widthOfTextAtSize(part+char,9)>width&&part){output.push(part);part='';}
    part+=char;
   }
   if(part)output.push(part);
   return output.length?output:[''];
  }
  header();
  const empty=!data.rows.length;
  if(empty){text('No transactions in this account for the selected dates.',36,y);y-=24;}
  for(const row of data.rows){
   const e=row.e,isSet=!!(e.financeOpeningBalance||e.balanceReset||e.adjustmentMode==='set');
   const name=isSet?'Balance adjustment (SET)':party(e);
   const lines=wrap(name,223),height=Math.max(25,lines.length*12+9);
   if(y-height<65)header();
   text(e.date,36,y);
   lines.forEach((value,i)=>text(value,110,y-i*12));
   if(!isSet){right(Number(e.cashIn)?cash(e.cashIn):'-',400,y);right(Number(e.cashOut)?cash(e.cashOut):'-',473,y);}
   else{text('SET',350,y);text((row.after-row.before>=0?'+':'')+cash(row.after-row.before),417,y,8);}
   right(cash(row.after),559,y);
   y-=height;
   page.drawLine({start:{x:36,y:y+8},end:{x:559,y:y+8},thickness:.4,color:line});
  }
  if(y<92)header();
  text('Closing balance',36,y-7,10,bold);right(cash(data.endingBalance),559,y-7);
  pages.forEach((p,index)=>{
   p.drawText('EcoHub system records | Generated '+today()+' | Page '+(index+1)+' of '+pages.length,{x:36,y:30,size:8,font,color:muted});
  });
  return pdf.save();
 }
 function enhance(container){
  if(container.querySelector('[data-finance-soa]'))return;
  const esc=E.escapeHtml,accounts=[...new Set([...(E.state.settings.cashAccounts||[]),...(E.state.cashLedger||[]).map(e=>e.account).filter(Boolean)])];
  const card=document.createElement('section');card.className='card';card.dataset.financeSoa='1';
  card.innerHTML='<h3>Download Account SOA</h3><form data-soa-form><div class="grid">'+
   '<div class="field"><label>Account<select name="account" required>'+accounts.map(a=>'<option>'+esc(a)+'</option>').join('')+'</select></label></div>'+
   '<div class="field"><label>Period<select name="period"><option value="30">Last 30 days</option><option value="15">Last 15 days</option><option value="60">Last 60 days</option><option value="custom">Custom dates</option></select></label></div>'+
   '<div class="field"><label>From<input name="start" type="date" required value="'+startDate(today(),30)+'"></label></div>'+
   '<div class="field"><label>To<input name="end" type="date" required value="'+today()+'"></label></div>'+
   '</div><button type="submit" class="btn primary">Download SOA (PDF)</button><p role="status" data-soa-status></p></form>';
  const heading=container.querySelector('.topbar');
  if(heading)heading.insertAdjacentElement('afterend',card);else container.prepend(card);
  const form=card.querySelector('form'),status=card.querySelector('[data-soa-status]');let busy=false;
  form.elements.period.onchange=()=>{
   if(form.elements.period.value==='custom')return;
   form.elements.end.value=today();form.elements.start.value=startDate(today(),Number(form.elements.period.value));
  };
  [form.elements.start,form.elements.end].forEach(input=>input.onchange=()=>{form.elements.period.value='custom';});
  form.onsubmit=async event=>{
   event.preventDefault();if(busy)return;
   const account=form.elements.account.value,start=form.elements.start.value,end=form.elements.end.value;
   if(!account||!start||!end||start>end){status.textContent='Choose an account and a valid date range.';return;}
   const reset=String(E.state.settings.financeResetDate||'2026-08-16');
   if(start<reset){status.textContent='Choose a start date on or after the audited opening balance date, '+reset+'.';return;}
   const button=form.querySelector('button');busy=true;button.disabled=true;status.textContent='Preparing latest transactions…';
   try{
    await fresh();
    const data=E.accountStatement(start,end,account);
    const expected=data.openingBalance+data.moneyIn-data.moneyOut+data.adjustments;
    if(Math.abs(expected-data.endingBalance)>.005)throw Error('Account totals did not reconcile. Refresh Finance before exporting.');
    const bytes=await makePDF(account,start,end,data);
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),link=document.createElement('a');
    link.href=url;link.download='EcoHub-SOA-'+account.replace(/[^a-z0-9]+/gi,'-')+'-'+start+'-to-'+end+'.pdf';
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    status.textContent='SOA downloaded — '+data.rows.length+' transactions.';
   }catch(error){status.textContent=error.message||'Could not generate the SOA. Retry.';}
   finally{busy=false;button.disabled=false;}
  };
 }
 function boot(){
  E=window.__ecohub;
  if(!E?.accountStatement||!E.renderFinance){setTimeout(boot,150);return;}
  const baseRender=E.renderFinance;
  E.renderFinance=async function(container){
   await baseRender(container);
   if(container.isConnected&&container.querySelector('h2')?.textContent.trim()==='Finance Dashboard')enhance(container);
  };
 }
 boot();
})();
