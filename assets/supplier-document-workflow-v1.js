(function(){
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>'₱'+Number(v||0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
const active=['For Production','Ongoing Production','For Quality Check','Ready for Release','Shipped','Delivered','Completed'];
const printed=it=>!(/bag|screen|plate|delivery|straw/i.test(it.name||it.description||'')&&!/cup/i.test(it.name||it.description||''))&&(/printed cups|print \(cups\)/i.test(it.category||'')||(/cup/i.test(it.name||it.description||'')&&/print/i.test(it.name||it.description||'')));
const cancelled=q=>q.orderStatus==='Cancelled'||['Cancelled','Rejected'].includes(q.quotationStatus);
const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof text==='string'?new TextEncoder().encode(text):text))).map(v=>v.toString(16).padStart(2,'0')).join('');
const supplierGroups={PACKAGING:'Packaging Supplier',STRAW:'Straw Supplier',PRINTING:'Printed Cups Supplier'};
const legacyGroups={'06a03fe826cf491051a347d0d80da6bdf9b7bc74ae0b571679f65b39702f8944':'PACKAGING','7d2a2bffa3ae37f68caac37adf0cdbebf3d23bbe3b9d71a8192018b939e172ec':'STRAW','932476ea6c23b3c22772db1cd7bbbc0144eaa2ffa7bac4b2acb540dc2932fb7a':'PRINTING'};
let selectedSupplier='PACKAGING';
function supplierGroup(r){return r.supplierGroup||legacyGroups[r.sourceId||r.id]||(/noel|printing|printed cups/i.test(r.supplier||r.supplierName||'')?'PRINTING':/straw/i.test(r.supplier||r.supplierName||'')?'STRAW':r.sourceType==='Printing Tracker'?'PRINTING':r.supplierCategory||'PACKAGING');}
const refKey=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
function isoDate(s){const m=String(s||'').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);if(m){const x=m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0');return Number(m[1])<=12&&Number(m[2])<=31?x:'';}return /^\d{4}-\d{2}-\d{2}$/.test(s||'')?s:'';}
function tracker(text){
 if(!/order\s*date/i.test(text)||!/due/i.test(text)||!/amount/i.test(text))return null;
 let section='NON-PRINTED';const entries=[];
 for(const line of text.split('\n')){
  if(/^\s*NON[ -]?PRINTED\s*$/i.test(line))section='NON-PRINTED';else if(/^\s*CUPS\s*$/i.test(line))section='CUPS';
  const m=line.match(/(\d{1,2}\/\d{1,2}\/\d{4})\s+(?:₱|PHP|P)?\s*([\d,]+\.\d{2})\s+(\d{1,2}\/\d{1,2}\/\d{4})(.*)/i);if(!m)continue;
  const date=isoDate(m[1]),due=isoDate(m[3]),amount=Number(m[2].replace(/,/g,'')),isPaid=/\bPAID\b|CLEARED/i.test(line.replace(/\[(?:PAID|DUE)-RED\]/g,''))&&!(/\bUNPAID\b/i.test(line)),sourceMarkedDue=!isPaid&&(/\[(?:PAID|DUE)-RED\]|\bDUE\b/i.test(line));
  if(!date||!due||!Number.isFinite(amount))continue;
  entries.push({reference:'TRACKER-'+section+'-'+date,date,due,name:section+' purchase — '+date,amount,paid:isPaid||amount===0,sourceMarkedDue,ambiguous:false});
 }
 const counts=new Map();for(const r of entries)counts.set(r.reference,(counts.get(r.reference)||0)+1);
 entries.forEach(r=>r.ambiguous=counts.get(r.reference)>1&&!r.paid);
 return entries.length?entries:null;
}
function statementEntries(text){const s=statement(text);return s?s.rows.map(r=>({reference:r.sheet||r.reference,date:isoDate(r.date),due:'',name:r.reference+(r.sheet!==r.reference?' / Sheet '+r.sheet:'')+' — '+r.client,amount:r.balance,paid:r.balance===0,sourceTotal:r.total,sourcePaid:r.paid,ambiguous:false})):null;}
function existingRefs(group,docs,payables){const refs=new Set();
 for(const p of payables)if(supplierGroup(p)===group&&p.referenceNumber)refs.add(refKey(p.referenceNumber));
 for(const d of docs)if(supplierGroup(d)===group){
  if(!d.importEntries&& !d.statementSummary)refs.add(refKey(d.reference));
  const corrected=d.importVersion===2&&d.redPolicyVersion!==3?tracker(d.extractedText||''):null;for(const r of d.importEntries||[]){if(corrected?.some(x=>x.reference===r.reference&&x.sourceMarkedDue&&!x.paid))continue;refs.add(refKey(r.reference));}
  for(const r of d.statementSummary?.references||[])refs.add(refKey(r.sheet||r.reference));
  for(const l of d.lines||[]){const m=l.name?.match(/^(TRACKER-[A-Z-]+-\d{4}-\d{2}-\d{2}|\d{7,}|CI-\d+)/i);if(m)refs.add(refKey((l.name.match(/\/ Sheet (CI-\d+)/i)||[])[1]||m[1]));}
 }
 return refs;
}
function classifyEntries(entries,group,docs,payables){const known=existingRefs(group,docs,payables),seen=new Set();return entries.map(r=>{const key=refKey(r.reference);const status=r.paid?'Paid / excluded':r.ambiguous?'Needs unique reference':known.has(key)||seen.has(key)?'Already recorded':'New payable';seen.add(key);return {...r,status};});}
function redBand(canvas,y,height){const ctx=canvas.getContext('2d',{willReadFrequently:true}),top=Math.max(0,Math.floor(y)),h=Math.min(canvas.height-top,Math.max(1,Math.ceil(height)));if(h<=0)return false;const data=ctx.getImageData(0,top,canvas.width,h).data;let red=0;for(let i=0;i<data.length;i+=4)if(data[i]>160&&data[i]>data[i+1]*1.5&&data[i]>data[i+2]*1.5&&data[i]-data[i+1]>65)red++;return red/(canvas.width*h)>.005;}
let E,rows=[],tab='documents',container,request=0;
async function save(key,value){if(!await E.storageSet(key,value))throw Error('Save failed. Please retry before leaving this page.');}
async function list(prefix){if(E.supabaseClient){const out=[];for(let i=0;;i+=500){const {data,error}=await E.supabaseClient.from('ecohub_kv').select('key,value').like('key',prefix+'%').order('key').range(i,i+499);if(error)throw error;out.push(...data.map(r=>r.value));if(data.length<500)break;}return out;}const keys=await E.storageListKeys(prefix),out=[];for(let i=0;i<keys.length;i+=25)out.push(...await Promise.all(keys.slice(i,i+25).map(k=>E.storageGet(k))));return out.filter(Boolean);}
async function payable(r){
 const key='payable:'+r.payableId,old=await E.storageGet(key);
 const live=!E.state.settings.supplierDocumentsOnly&&r.production&&!r.removed&&!r.cancelled&&!r.needsQuantityReview&&(!r.historicalAtReset||r.reactivated);
 if(!live&&!old)return;
 const paid=Number(old?.amountPaid||0),total=Number(r.quantity)*Number(r.rate);
 if(total<paid)throw Error('Printing total cannot be lower than payments already recorded.');
 const p={...old,id:r.payableId,sourceType:'Printing Tracker',sourceId:r.id,quotationNumber:r.quotationNumber,itemId:r.itemId,quotationDate:r.quotationDate,client:r.client,productName:r.productName,supplierName:r.supplierName||'Printing Supplier',supplierCategory:'PRINTING',qtyOrdered:r.quantity,qtyToPurchase:r.quantity,supplierPurchaseQuantity:r.quantity,supplierUnitCost:r.rate,totalSupplierCost:total,amountPaid:paid,remainingBalance:Math.max(0,total-paid),fixedTotal:true,stage:'Actual',dateOrderedFromSupplier:r.productionDate||E.todayISO(),paymentDueDate:r.paymentDueDate||old?.paymentDueDate||'',paymentStatus:paid>=total?'Fully Paid':paid?'Partially Paid':'Unpaid',archived:!live,cancelled:!live,needsReviewDueToCancellation:!live&&paid>0};
 await save(key,p);const i=E.state.payables.findIndex(x=>x.id===p.id);if(i<0)E.state.payables.push(p);else E.state.payables[i]=p;
}
async function sync(q){
 const existing=(await list('printingtracker:')).filter(r=>r.quotationNumber===q.number),seen=new Set();
 for(const it of (q.items||[]).filter(printed)){
  let r=existing.find(r=>r.itemId===it.id);if(!r){const id='print-'+(await digest(q.number+'|'+it.id)).slice(0,32);r={id,payableId:id,itemId:it.id,rate:.8,quantity:Number(it.qty)||0,sourceUnit:it.unit||'Piece',needsQuantityReview:!!it.unit&&!/^(piece|pcs?)$/i.test(it.unit),historicalAtReset:false};}
  seen.add(r.id);r={...r,quotedQty:Number(it.qty)||0,client:q.company||q.customer||'',quotationDate:q.date,quotationNumber:q.number,productName:it.name||it.description,orderStatus:q.orderStatus,quotationStatus:q.quotationStatus,production:active.includes(q.orderStatus),cancelled:cancelled(q),removed:false,updatedAt:new Date().toISOString()};
  if(!r.quantityCustomized)r.quantity=r.quotedQty;
  r.total=Math.round(r.quantity*r.rate*100)/100;
  await save('printingtracker:'+r.id,r);await payable(r);
 }
 for(const r of existing)if(!seen.has(r.id)){r.removed=true;await save('printingtracker:'+r.id,r);await payable(r);}
}
function input(label,id,value='',type='text'){return '<label style="display:grid;gap:5px">'+label+'<input id="'+id+'" type="'+type+'" value="'+esc(value)+'" '+(type==='number'?'min="0" step="0.01"':'')+'></label>';}
async function page(c){container=c;const token=++request;c.innerHTML='<div class="card">Loading supplier records…</div>';try{rows=await list('printingtracker:');if(token!==request||!c.isConnected)return;render(c);}catch(e){c.textContent=e.message;}}
function render(c){
 c.innerHTML='<style>[data-supplier-due] td{background:#fff0f0;color:#8d1717}[data-supplier-due] .due-label{background:#c71919;color:white;padding:5px 8px;border-radius:6px;font-weight:800} .sw-paid-label{background:#fff3a6;padding:5px 8px;border-radius:6px}</style><div class="topbar"><div><p class="eyebrow">Supplier Payables</p><h2>Supplier Payables</h2></div><button class="btn" id="sw-refresh">Refresh</button></div><label style="display:grid;gap:6px;max-width:360px;margin-bottom:16px">Supplier<select id="sw-supplier-group">'+Object.entries(supplierGroups).map(([id,name])=>'<option value="'+id+'" '+(id===selectedSupplier?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label><div class="actions"><button class="btn" id="sw-docs">Supplier PDF / Photo</button><button class="btn" id="sw-print">Printing Tracker</button><button class="btn" id="sw-pay">Payables & Payments</button></div><p>Current payables follow supplier documents. Review their references, due dates and unpaid balances before payment.</p><div id="sw-body"></div>';
 c.querySelector('#sw-refresh').onclick=()=>page(c);c.querySelector('#sw-docs').onclick=()=>{tab='documents';render(c)};c.querySelector('#sw-print').onclick=()=>{tab='printing';render(c)};c.querySelector('#sw-pay').onclick=()=>{tab='payments';render(c)};c.querySelector('#sw-supplier-group').onchange=e=>{selectedSupplier=e.target.value;tab='documents';render(c);};
 if(tab==='printing')renderPrinting(c.querySelector('#sw-body'));else {if(tab!=='payments')renderUpload(c.querySelector('#sw-body'));renderSupplierHistory(c.querySelector('#sw-body'));}
}
function payableDue(p,today=E.todayISO()){return !p.archived&&!p.cancelled&&p.sourceReportedPaid!==true&&documentBalance(p)>.004&&(p.sourceMarkedDue===true||!!p.paymentDueDate&&p.paymentDueDate<=today);}
function dueLabel(p){return documentBalance(p)<=.004?'Paid':p.sourceReportedPaid===true?'Source PAID — review local balance':payableDue(p)?'DUE / TO PAY':p.paymentDueDate?'Upcoming':'Due date not set';}
function documentBalance(p){
 const total=Number(p.totalSupplierCost)||0,paid=Number(p.amountPaid)||0;
 return p.paymentStatus==='Fully Paid'?0:Math.max(0,Number(p.remainingBalance??(total-paid))||0);
}
function documentSummary(d,payables){
 const linked=payables.filter(p=>p.sourceType==='Supplier Document'&&p.sourceId===d.id&&!p.archived&&!p.cancelled);
 const total=linked.length?linked.reduce((sum,p)=>sum+(Number(p.totalSupplierCost)||0),0):Number(d.total)||0;
 const paid=linked.reduce((sum,p)=>sum+(Number(p.amountPaid)||0),0);
 const balance=linked.reduce((sum,p)=>sum+documentBalance(p),0);
 return {linked,total,paid,balance,status:!linked.length?'No active payables':balance<=.004?'Paid':paid>0?'Partial Payment':'To Pay'};
}
async function documentHistory(c){
 const h=document.createElement('div');h.className='card';h.textContent='Loading uploaded documents…';c.append(h);
 try{
  const [docs,payables,payments]=await Promise.all([list('supplierDocument:'),list('payable:'),list('supplierPayment:')]);
  if(!h.isConnected)return;
  E.state.payables=payables;E.state.supplierPayments=payments;
  const models=docs.map(d=>({d,...documentSummary(d,payables)}));
  h.innerHTML='<h3>Uploaded supplier documents</h3><div style="overflow:auto"><table class="data"><thead><tr><th>Date</th><th>Supplier</th><th>Reference</th><th>Total</th><th>Paid</th><th>Remaining</th><th>Status</th><th>Payment</th><th>Original</th></tr></thead><tbody>'+
   (models.map((m,i)=>'<tr><td>'+esc(m.d.date)+'</td><td>'+esc(m.d.supplier)+'</td><td>'+esc(m.d.reference)+'</td><td>'+money(m.total)+'</td><td>'+money(m.paid)+'</td><td><b>'+money(m.balance)+'</b></td><td><span class="pill '+(m.balance<=.004?'green':m.paid>0?'orange':'red')+'">'+esc(m.status)+'</span></td><td><button class="btn small" data-document-payment="'+i+'">'+(m.balance>.004?'Record Payment':'Payment History')+'</button></td><td>'+
    (/^data:(application\/pdf|image\/(jpeg|png|webp));base64,/.test(m.d.dataUrl||'')?'<a class="btn small" download="'+esc(m.d.filename)+'" href="'+esc(m.d.dataUrl)+'">Download</a>':'Unavailable')+'</td></tr>').join('')||'<tr><td colspan="9">No supplier documents uploaded yet.</td></tr>')+
   '</tbody></table></div><div data-document-payment-panel></div>';
  h.querySelectorAll('[data-document-payment]').forEach(button=>button.onclick=()=>renderDocumentPayment(h,models[Number(button.dataset.documentPayment)],c));
 }catch(err){h.textContent=err.message;}
}
function renderDocumentPayment(h,model,c){
 const {d,linked,balance}=model;
 const slot=h.querySelector('[data-document-payment-panel]');
 const open=linked.filter(p=>documentBalance(p)>.004).sort((a,b)=>String(a.paymentDueDate||'9999').localeCompare(String(b.paymentDueDate||'9999')));
 const dueBalance=open.filter(p=>payableDue(p)).reduce((sum,p)=>sum+documentBalance(p),0);
 const ids=new Set(linked.map(p=>p.id));
 const history=supplierPaymentHistory(linked,E.state.supplierPayments||[]);
 const accounts=E.state.settings.cashAccounts||[],methods=E.state.settings.paymentMethods||['Bank Transfer','Cash'];
 slot.innerHTML='<div style="border-top:1px solid var(--line);margin-top:18px;padding-top:16px"><h3>'+esc(d.reference)+' — Payments</h3>'+
  (open.length?'<form data-document-pay-form><label><input type="checkbox" data-payment-select-all> Select All Due</label> <button class="btn small" type="button" data-payment-clear>Clear Selection</button><p data-payment-selected role="status"></p><div class="table-wrap"><table class="data"><thead><tr><th>Select</th><th>Reference / DR</th><th>Due Date</th><th>Paid</th><th>Remaining</th></tr></thead><tbody>'+open.map(p=>'<tr><td><input type="checkbox" name="payable" value="'+esc(p.id)+'" '+(payableDue(p)?'checked':'disabled')+' aria-label="Select '+esc(p.referenceNumber||p.productName||p.id)+'"></td><td>'+esc(p.referenceNumber||p.productName||p.id)+'</td><td>'+esc(p.paymentDueDate||'Not set')+'</td><td>'+money(p.amountPaid)+'</td><td>'+money(documentBalance(p))+'</td></tr>').join('')+'</tbody></table></div><div class="grid" style="margin-top:12px">'+
  '<label>Payment Date<input name="date" type="date" value="'+esc(E.todayISO())+'" required></label>'+
  '<label>Amount<input name="amount" type="number" min="0.01" step="0.01" max="'+dueBalance.toFixed(2)+'" value="'+dueBalance.toFixed(2)+'" required></label>'+
  '<label>Bank / Paid From<select name="account" required>'+accounts.map(a=>'<option>'+esc(a)+'</option>').join('')+'</select></label>'+
  '<label>Method<select name="method">'+methods.map(m=>'<option>'+esc(m)+'</option>').join('')+'</select></label>'+
  '<label>Reference<input name="reference"></label><label>Remarks<input name="remarks"></label></div>'+
  '<p>Only currently due unpaid lines are selectable. Upcoming lines remain in history and become payable on their due date.</p><button class="btn primary" type="submit">Save Payment & Post to Finance</button><p role="status" data-document-pay-status></p></form>':'<p>This document has no remaining unpaid balance.</p>')+
  '<h4>Payment History</h4><div class="table-wrap"><table class="data"><thead><tr><th>Date</th><th>Paid From</th><th>Amount Applied</th><th>Reference</th><th>Finance Record</th></tr></thead><tbody>'+
  (history.map(({payment,amount})=>'<tr><td>'+esc(payment.paymentDate)+'</td><td>'+esc(payment.account||'Not recorded')+'</td><td>'+money(amount)+'</td><td>'+esc(payment.referenceNumber||'—')+'</td><td>'+esc(payment.ledgerEntryId||'No link recorded')+'</td></tr>').join('')||'<tr><td colspan="5">No payments recorded yet.</td></tr>')+
  '</tbody></table></div></div>';
 const form=slot.querySelector('form');
 if(form){
  form.dataset.requestId=crypto.randomUUID();
  const all=form.querySelector('[data-payment-select-all]');
  function updatePaymentSelection(){
   const eligible=[...form.querySelectorAll('[name="payable"]:not(:disabled)')],selected=eligible.filter(el=>el.checked),ids=new Set(selected.map(el=>el.value));
   const total=open.filter(p=>ids.has(p.id)).reduce((sum,p)=>sum+documentBalance(p),0);
   all.checked=eligible.length>0&&selected.length===eligible.length;all.indeterminate=selected.length>0&&selected.length<eligible.length;all.disabled=!eligible.length;
   form.elements.amount.max=total.toFixed(2);form.elements.amount.value=total.toFixed(2);
   form.querySelector('[data-payment-selected]').textContent=selected.length+' selected — '+money(total);
   form.querySelector('button[type="submit"]').disabled=form.dataset.saving==='true'||!selected.length;
  }
  all.onchange=()=>{form.querySelectorAll('[name="payable"]:not(:disabled)').forEach(el=>el.checked=all.checked);updatePaymentSelection();};
  form.querySelector('[data-payment-clear]').onclick=()=>{form.querySelectorAll('[name="payable"]').forEach(el=>el.checked=false);updatePaymentSelection();};
  form.addEventListener('change',event=>{if(event.target.name==='payable')updatePaymentSelection();});updatePaymentSelection();
  form.onsubmit=async event=>{
   event.preventDefault();
   const button=form.querySelector('button[type="submit"]'),status=form.querySelector('[data-document-pay-status]');
   if(button.disabled||form.dataset.saving==='true')return;
   const selected=[...form.querySelectorAll('[name="payable"]:checked')].map(el=>el.value);
   const amount=Number(form.elements.amount.value),total=open.filter(p=>selected.includes(p.id)).reduce((sum,p)=>sum+documentBalance(p),0);
   if(!selected.length||!Number.isFinite(amount)||amount<=0||Math.abs(amount*100-Math.round(amount*100))>.00001||amount>total+.004){status.textContent='Select unpaid lines and enter an amount within their remaining balance.';return;}
   if(!form.elements.date.value||!form.elements.account.value){status.textContent='Choose the payment date and source bank/account.';return;}
   const payload={requestId:form.dataset.requestId,supplierGroup:supplierGroup(linked[0]||{}),payableIds:selected,amount,date:form.elements.date.value,account:form.elements.account.value,method:form.elements.method.value,reference:form.elements.reference.value.trim(),remarks:form.elements.remarks.value.trim()};
   form.dataset.saving='true';button.disabled=true;status.textContent='Saving payment…';
   try{
    if(!E.supabaseClient)throw Error('Cloud connection required to record payment.');
    const {data,error}=await E.supabaseClient.rpc('record_supplier_payment',{payload});
    if(error)throw error;
    if(!data?.payment||!data?.ledger)throw Error('Could not confirm the saved result. Retry this payment to check.');
    E.state.cashLedger=E.state.cashLedger||[];
    if(!E.state.cashLedger.some(e=>e.id===data.ledger.id))E.state.cashLedger.push(data.ledger);
    if(!E.state.supplierPayments.some(p=>p.id===data.payment.id))E.state.supplierPayments.unshift(data.payment);
    E.toast(money(data.payment.amountPaid)+' supplier payment saved from '+data.payment.account);
    if(h.isConnected){h.remove();await renderSupplierHistory(c);}
   }catch(error){status.textContent=error.message||'Payment could not be confirmed. Retry the same payment.';form.dataset.saving='false';button.disabled=false;}
  };
 }
 slot.scrollIntoView({behavior:'smooth',block:'start'});
}
function renderPrinting(c){
 const visible=rows.filter(r=>!r.removed),qty=visible.filter(r=>!r.cancelled&&!r.needsQuantityReview).reduce((a,r)=>a+Number(r.quantity||0),0);
 c.innerHTML='<div class="card"><h3>Printing Tracker</h3><p>Total tracked: '+qty.toLocaleString()+' cups with confirmed units; '+visible.filter(r=>r.needsQuantityReview).length+' rows need cup-count review. Default rate: ₱0.80/cup. Historical rows do not create new debt unless you explicitly activate them.</p><input id="sw-search" placeholder="Search client or quotation"><div style="overflow:auto"><table class="data"><thead><tr><th>Quotation / Client</th><th>Product</th><th>Status</th><th>Quoted cups</th><th>Printing cups</th><th>Rate</th><th>Total</th><th>Payable</th><th></th></tr></thead><tbody>'+visible.map(r=>'<tr data-search="'+esc((r.quotationNumber+' '+r.client).toLowerCase())+'"><td>'+esc(r.quotationNumber)+'<br>'+esc(r.client)+'</td><td>'+esc(r.productName)+'</td><td>'+esc(r.orderStatus)+(r.needsQuantityReview?'<br>Check unit / cup count':'')+'</td><td>'+Number(r.quotedQty||0).toLocaleString()+'</td><td>'+Number(r.quantity||0).toLocaleString()+'</td><td>'+money(r.rate)+'</td><td>'+money(r.total??r.quantity*r.rate)+'</td><td>'+esc(r.cancelled?'Cancelled':r.historicalAtReset&&!r.reactivated?'Historical — excluded':r.production?'In payables':'Not in production')+'</td><td><button class="btn small" data-edit="'+esc(r.id)+'">Edit</button></td></tr>').join('')+'</tbody></table></div></div>';
 c.querySelector('#sw-search').oninput=e=>c.querySelectorAll('[data-search]').forEach(tr=>tr.hidden=!tr.dataset.search.includes(e.target.value.toLowerCase()));
 c.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>editPrinting(rows.find(r=>r.id===b.dataset.edit),c));
}
function editPrinting(r,c){const box=document.createElement('div');box.className='card';box.innerHTML='<h3>'+esc(r.quotationNumber)+' — Printing</h3><p>These quantities affect printing cost only. Client quotation and sales amounts stay as issued.</p><div class="grid">'+input('Actual cups for printing','sw-qty',r.quantity,'number')+input('Cost per cup (PHP)','sw-rate',r.rate,'number')+input('Printing supplier','sw-supplier',r.supplierName||'Printing Supplier')+input('Due date','sw-due',r.paymentDueDate||'','date')+'</div><label><input id="sw-activate" type="checkbox" '+(r.reactivated?'checked':'')+'> Include historical order in current payables when in production</label><p id="sw-error"></p><button class="btn primary" id="sw-save">Save printing changes</button> <button class="btn" id="sw-cancel">Cancel</button>';c.prepend(box);box.querySelector('#sw-cancel').onclick=()=>box.remove();box.querySelector('#sw-save').onclick=async e=>{e.target.disabled=true;try{const quantity=Number(box.querySelector('#sw-qty').value),rate=Number(box.querySelector('#sw-rate').value);if(!Number.isInteger(quantity)||quantity<0||!Number.isFinite(rate)||rate<0)throw Error('Enter a whole cup count and a valid nonnegative rate.');const n={...r,quantity,rate,total:Math.round(quantity*rate*100)/100,quantityCustomized:true,needsQuantityReview:false,reactivated:box.querySelector('#sw-activate').checked,supplierName:box.querySelector('#sw-supplier').value.trim(),paymentDueDate:box.querySelector('#sw-due').value,updatedAt:new Date().toISOString()};const old=await E.storageGet('payable:'+n.payableId);if(Number(old?.amountPaid||0)>n.total)throw Error('Total cannot be lower than payments already recorded.');await save('printingtracker:'+n.id,n);await payable(n);await page(container);}catch(err){box.querySelector('#sw-error').textContent=err.message;e.target.disabled=false;}};}
const scripts=new Map();function load(url,test){if(test())return Promise.resolve();if(!scripts.has(url))scripts.set(url,new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=url;s.onload=resolve;s.onerror=()=>{scripts.delete(url);reject(Error('Document reader could not load. Check connection and retry.'));};document.head.append(s);}));return scripts.get(url);}
async function ocr(source){
 await load('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',()=>!!window.Tesseract);
 const result=await Tesseract.recognize(source,'eng');let canvas=source;
 try{if(source instanceof Blob){const bitmap=await createImageBitmap(source);canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);bitmap.close();}
 if(canvas?.getContext&&result.data.lines?.length)return result.data.lines.map(line=>(redBand(canvas,line.bbox.y0,line.bbox.y1-line.bbox.y0)?'[DUE-RED] ':'')+line.text).join('\n');}catch(_){/* All OCR values remain reviewable if color inspection is unavailable. */}
 return result.data.text;
}
async function extract(file){
 if(file.type!=='application/pdf'&&!/\.pdf$/i.test(file.name))return ocr(file);
 await load('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',()=>!!window.pdfjsLib);pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
 const pdf=await pdfjsLib.getDocument({data:await file.arrayBuffer()}).promise;if(pdf.numPages>20){await pdf.destroy();throw Error('Please upload a document with at most 20 pages.');}
 let text='';try{for(let n=1;n<=pdf.numPages;n++){
  const p=await pdf.getPage(n),content=await p.getTextContent(),v=p.getViewport({scale:1.5}),canvas=document.createElement('canvas');canvas.width=Math.ceil(v.width);canvas.height=Math.ceil(v.height);await p.render({canvasContext:canvas.getContext('2d'),viewport:v}).promise;
  let line='',lastY,top=0,bottom=0;const lines=[];
  function flush(){if(line.trim())lines.push((redBand(canvas,top,Math.max(1,bottom-top))?'[DUE-RED] ':'')+line.trim());line='';}
  for(const it of content.items){if(!it.str)continue;const y=it.transform[5],height=Math.max(4,it.height||Math.abs(it.transform[3])||10),point=v.convertToViewportPoint(it.transform[4],y),t=point[1]-height*1.5,b=point[1]+2;
   if(lastY!==undefined&&Math.abs(y-lastY)>4)flush();if(!line){top=t;bottom=b;}else{top=Math.min(top,t);bottom=Math.max(bottom,b);}line+=' '+it.str;lastY=y;
  }flush();let t=lines.join('\n');if(t.replace(/\s/g,'').length<20)t=await ocr(canvas);text+=t+'\n';canvas.width=1;canvas.height=1;
 }}finally{await pdf.destroy();}return text;
}
function statement(text){
 if(!/amount\s*paid/i.test(text)||!/(?:balance|outstanding)/i.test(text))return null;
 const flat=text.replace(/\s+/g,' '),rows=[],amount='(?:₱|PHP|P)?\\s*([\\d,]+\\.\\d{2})';
 const pattern=new RegExp('(CI-\\d+)\\s+(\\d{1,2}/\\d{1,2}/\\d{4})\\s+(.+?)\\s+'+amount+'\\s+'+amount+'\\s+'+amount+'\\s+(CI-\\d+)','gi');
 for(const m of flat.matchAll(pattern)){
  const values=m.slice(4,7).map(v=>Number(v.replace(/,/g,''))),[total,paid,balance]=values;
  if(!values.every(Number.isFinite)||paid<0||balance<0||Math.abs(total-paid-balance)>.011)continue;
  rows.push({reference:m[1],date:m[2],client:m[3].trim(),total,paid,balance,sheet:m[7]});
 }
 if(!rows.length)return null;
 const unpaid=rows.filter(r=>r.balance>0),sum=key=>Math.round(rows.reduce((s,r)=>s+r[key],0)*100)/100;
 return {rows,unpaid,total:sum('total'),paid:sum('paid'),balance:sum('balance'),lines:unpaid.map(r=>r.reference+(r.sheet!==r.reference?' / Sheet '+r.sheet:'')+' — '+r.client+' ('+r.date+') unpaid balance | 1 | '+r.balance.toFixed(2)).join('\n')};
}
function suggest(text){const summary=statement(text);if(summary)return summary.lines;return text.split('\n').flatMap(line=>{if(/total|balance|vat|tax|discount|subtotal/i.test(line))return [];const m=line.trim().match(/^(.*?[A-Za-z].*?)\s+(\d[\d,]*(?:\.\d+)?)\s+(?:pcs?\s+)?(?:₱|PHP)?\s*(\d[\d,]*(?:\.\d+)?)\s+(?:₱|PHP)?\s*(\d[\d,]*(?:\.\d+)?)$/i);if(!m)return [];const n=m.slice(2).map(x=>Number(x.replace(/,/g,'')));return Math.abs(n[0]*n[1]-n[2])<1?[m[1]+' | '+n[0]+' | '+n[1]]:[];}).join('\n');}
function supplierPaymentHistory(payables,payments){
 const ids=new Set(payables.map(p=>p.id)),out=payments.map(payment=>({payment,amount:(payment.relatedPayables||[]).filter(x=>ids.has(x.payableId)).reduce((s,x)=>s+Number(x.amount||0),0)})).filter(x=>x.amount>0);
 for(const p of payables){
  const recorded=payments.flatMap(payment=>(payment.relatedPayables||[]).filter(x=>x.payableId===p.id).map(x=>({date:payment.paymentDate,amount:Number(x.amount)||0})));let accounted=recorded.reduce((s,x)=>s+x.amount,0);
  for(const h of p.paymentHistory||[]){const amount=Number(h.amount)||0;if(amount<=0||recorded.some(x=>x.date===h.date&&Math.abs(x.amount-amount)<.005))continue;out.push({payment:{paymentDate:h.date,account:'Not recorded in historical entry',referenceNumber:p.referenceNumber||p.productName,ledgerEntryId:''},amount});accounted+=amount;}
  const gap=Number(p.amountPaid||0)-accounted;if(gap>.004)out.push({payment:{paymentDate:p.lastPaymentDate||'',account:'Historical paid balance — account not recorded',referenceNumber:p.referenceNumber||p.productName,ledgerEntryId:''},amount:gap});
 }
 return out.sort((a,b)=>String(b.payment.paymentDate||'').localeCompare(String(a.payment.paymentDate||'')));
}
async function renderSupplierHistory(c){
 const h=document.createElement('div');h.className='card';h.dataset.supplierHistory='';h.textContent='Loading supplier history…';c.append(h);const group=selectedSupplier;
 try{
  const [docs,payables,payments]=await Promise.all([list('supplierDocument:'),list('payable:'),list('supplierPayment:')]);if(!h.isConnected)return;
  E.state.payables=payables;E.state.supplierPayments=payments;
  const visible=payables.filter(p=>p.sourceType==='Supplier Document'&&supplierGroup(p)===group&&!p.archived&&!p.cancelled),ids=new Set(visible.map(p=>p.id));
  const history=supplierPaymentHistory(visible,payments);
  const models=docs.filter(d=>supplierGroup(d)===group).map(d=>({d,...documentSummary(d,payables)})).sort((a,b)=>String(b.d.date).localeCompare(String(a.d.date)));
  h.innerHTML='<h3>'+esc(supplierGroups[group])+' — Account History</h3><div class="kpi-grid"><div class="kpi">Recorded payables<div class="val">'+money(visible.reduce((s,p)=>s+Number(p.totalSupplierCost||0),0))+'</div></div><div class="kpi">Paid<div class="val">'+money(visible.reduce((s,p)=>s+Number(p.amountPaid||0),0))+'</div></div><div class="kpi">Remaining<div class="val">'+money(visible.reduce((s,p)=>s+documentBalance(p),0))+'</div></div></div><h4>Payables</h4><label>Show <select data-supplier-filter><option value="due">Due / To Pay</option><option value="upcoming">Upcoming unpaid</option><option value="all">All records / Paid</option></select></label><p data-due-total></p><div class="actions" style="flex-wrap:wrap;gap:10px;margin:12px 0"><label><input type="checkbox" data-supplier-select-all> Select All Due</label><button class="btn small" data-supplier-clear>Clear Selection</button><button class="btn primary" data-supplier-pay-selected disabled>Pay Selected</button><span data-supplier-selected role="status">0 selected</span></div><div class="table-wrap"><table class="data"><thead><tr><th>Select</th><th>Date</th><th>Invoice / DR</th><th>Due</th><th>Total</th><th>Paid</th><th>Remaining</th><th>Status / Review</th><th></th></tr></thead><tbody>'+visible.map((p,i)=>'<tr data-supplier-payable="'+i+'" '+(payableDue(p)?'data-supplier-due':'')+'><td><input type="checkbox" data-supplier-select="'+i+'" '+(payableDue(p)?'':'disabled')+' aria-label="Select '+esc(p.referenceNumber||p.productName)+'"></td><td>'+esc(p.quotationDate)+'</td><td>'+esc(p.referenceNumber||p.productName)+'</td><td>'+esc(p.paymentDueDate||'Not set')+'</td><td>'+money(p.totalSupplierCost)+'</td><td>'+money(p.amountPaid)+'</td><td>'+money(documentBalance(p))+'</td><td><b class="'+(payableDue(p)?'due-label':'')+'">'+esc(dueLabel(p))+'</b>'+(p.sourceAmountNeedsReview?'<br>Amount review: file '+money(p.sourceStatementAmount)+'; saved '+money(p.totalSupplierCost):'')+'</td><td><button class="btn small" data-supplier-line="'+i+'">'+(payableDue(p)?'Record Payment':'History')+'</button></td></tr>').join('')+'</tbody></table></div><h4>Uploaded supplier documents</h4><div class="table-wrap"><table class="data"><thead><tr><th>Date</th><th>Reference</th><th>New debt recorded</th><th>Paid</th><th>Remaining</th><th>Payment</th><th>Original</th></tr></thead><tbody>'+models.map((m,i)=>'<tr><td>'+esc(m.d.date)+'</td><td>'+esc(m.d.reference)+(m.d.importEntries?'<details><summary>Import rows</summary>'+m.d.importEntries.map(r=>esc(r.reference)+' — '+esc(r.importStatus)+' — '+money(r.amount)).join('<br>')+'</details>':'')+'</td><td>'+money(m.total)+'</td><td>'+money(m.paid)+'</td><td>'+money(m.balance)+'</td><td><button class="btn small" data-document-payment="'+i+'">Payments / History</button></td><td>'+(/^data:(application\/pdf|image\/(jpeg|png|webp));base64,/.test(m.d.dataUrl||'')?'<a class="btn small" download="'+esc(m.d.filename)+'" href="'+esc(m.d.dataUrl)+'">Download</a>':'Unavailable')+'</td></tr>').join('')+'</tbody></table></div><h4>Payment History</h4><div class="table-wrap"><table class="data"><thead><tr><th>Date</th><th>Paid From</th><th>Amount</th><th>Reference</th><th>Finance Record</th></tr></thead><tbody>'+history.map(({payment,amount})=>'<tr><td>'+esc(payment.paymentDate)+'</td><td>'+esc(payment.account||'Not recorded')+'</td><td>'+money(amount)+'</td><td>'+esc(payment.referenceNumber)+'</td><td>'+esc(payment.ledgerEntryId||'No link recorded')+'</td></tr>').join('')+'</tbody></table></div><div data-document-payment-panel></div>';
  const selectAll=h.querySelector('[data-supplier-select-all]'),paySelected=h.querySelector('[data-supplier-pay-selected]');
  function selectedPayables(){return [...h.querySelectorAll('[data-supplier-select]:checked')].map(el=>visible[Number(el.dataset.supplierSelect)]).filter(p=>payableDue(p));}
  function updateSupplierSelection(){const eligible=visible.filter(p=>payableDue(p)),selected=selectedPayables();selectAll.checked=eligible.length>0&&selected.length===eligible.length;selectAll.indeterminate=selected.length>0&&selected.length<eligible.length;selectAll.disabled=!eligible.length;paySelected.disabled=!selected.length;h.querySelector('[data-supplier-selected]').textContent=selected.length+' selected — '+money(selected.reduce((sum,p)=>sum+documentBalance(p),0));}
  selectAll.onchange=()=>{h.querySelectorAll('[data-supplier-select]').forEach(el=>el.checked=!el.disabled&&selectAll.checked);updateSupplierSelection();};
  h.querySelector('[data-supplier-clear]').onclick=()=>{h.querySelectorAll('[data-supplier-select]').forEach(el=>el.checked=false);updateSupplierSelection();};
  h.querySelectorAll('[data-supplier-select]').forEach(el=>el.onchange=updateSupplierSelection);
  paySelected.onclick=()=>{const linked=selectedPayables();if(!linked.length)return;renderDocumentPayment(h,{d:{reference:supplierGroups[group]+' — Selected Due'},linked,balance:linked.reduce((sum,p)=>sum+documentBalance(p),0)},c);};
  const filter=h.querySelector('[data-supplier-filter]');function filterRows(){const mode=filter.value;h.querySelectorAll('[data-supplier-payable]').forEach(tr=>{const p=visible[Number(tr.dataset.supplierPayable)],due=payableDue(p),label=tr.querySelector('b'),check=tr.querySelector('[data-supplier-select]');if(check){check.disabled=!due;if(!due)check.checked=false;}tr.toggleAttribute('data-supplier-due',due);if(label){label.textContent=dueLabel(p);label.className=due?'due-label':documentBalance(p)<=.004||p.sourceReportedPaid===true?'sw-paid-label':'';}const button=tr.querySelector('[data-supplier-line]');if(button)button.textContent=due?'Record Payment':'History';tr.hidden=mode==='due'?!payableDue(p):mode==='upcoming'?(documentBalance(p)<=.004||payableDue(p)):false;});h.querySelector('[data-due-total]').textContent='Due / To Pay now: '+money(visible.filter(p=>payableDue(p)).reduce((sum,p)=>sum+documentBalance(p),0))+'. Unpaid balances turn red on their due date; PAID records are excluded.';updateSupplierSelection();}filter.onchange=filterRows;filterRows();const dueTimer=setInterval(()=>{if(!h.isConnected)clearInterval(dueTimer);else filterRows();},30000);
  h.querySelectorAll('[data-document-payment]').forEach(b=>b.onclick=()=>renderDocumentPayment(h,models[Number(b.dataset.documentPayment)],c));
  h.querySelectorAll('[data-supplier-line]').forEach(b=>b.onclick=()=>{const p=visible[Number(b.dataset.supplierLine)];renderDocumentPayment(h,{d:{reference:p.referenceNumber||p.productName},linked:[p],balance:documentBalance(p)},c);});
 }catch(err){h.textContent=err.message;}
}
function renderUpload(c){
 const group=selectedSupplier;
 c.innerHTML='<div class="card"><h3>Upload to '+esc(supplierGroups[group])+'</h3><p>Choose the supplier above, then upload a PDF, JPG, PNG or WebP (up to 8 MB). Red / DUE means to pay. PAID rows are excluded; existing references are matched without duplicating debt. Review new unpaid rows before saving.</p><input id="sw-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp"><button class="btn" id="sw-read">Read document</button><p id="sw-status" role="status"></p><div id="sw-review"></div></div>';
 c.querySelector('#sw-read').onclick=async e=>{
  const f=c.querySelector('#sw-file').files[0],status=c.querySelector('#sw-status');if(!f){status.textContent='Choose a supplier document.';return;}
  const mime=f.type||(/\.pdf$/i.test(f.name)?'application/pdf':'');
  if(f.size>8*1024*1024||!['application/pdf','image/jpeg','image/png','image/webp'].includes(mime)){status.textContent='Use a PDF, JPG, PNG or WebP up to 8 MB.';return;}
  e.target.disabled=true;c.querySelector('#sw-review').innerHTML='';status.textContent='Reading document…';
  try{const hash=await digest(await f.arrayBuffer()),previous=await E.storageGet('supplierDocument:'+hash);if(previous?.status==='recorded'&&!(previous.importVersion===2&&previous.redPolicyVersion!==3)){status.textContent='This file is already recorded under '+(supplierGroups[supplierGroup(previous)]||previous.supplier)+'. No new debt added. Open its history below.';return;}
   let text='',error='';try{text=await extract(f);}catch(err){error=err.message;}
   status.textContent=error?'Automatic reading failed: '+error+' Review the total or enter invoice rows below.':'Reading complete. New, existing, due and paid rows are shown below.';
   await review(c.querySelector('#sw-review'),f,hash,text,group);
  }catch(err){status.textContent=err.message;}finally{e.target.disabled=false;}
 };
}
async function review(c,file,hash,text,group){
 const [docs,payables]=await Promise.all([list('supplierDocument:'),list('payable:')]);
 let entries=tracker(text)||statementEntries(text),single=!entries;
 let name;try{name=decodeURIComponent(file.name).replace(/\.pdf$|\.(?:jpe?g|png|webp)$/i,'');}catch(_){name=file.name;}
 const match=[...text.matchAll(/(?:grand total|total amount|amount due|net total|balance due)\s*[:₱PHP\s]*([\d,]+(?:\.\d{1,2})?)/gi)].pop();
 if(!entries)entries=[{reference:name,date:E.todayISO(),due:'',name:'Reviewed document balance',amount:match?Number(match[1].replace(/,/g,'')):0,paid:false,ambiguous:false}];
 const reference=name,documentDate=entries.map(r=>r.date).filter(Boolean).sort().at(-1)||E.todayISO();
 c.innerHTML='<p><b>Supplier: '+esc(supplierGroups[group])+'</b></p><details><summary>Extracted document text</summary><pre style="white-space:pre-wrap">'+esc(text||'No readable text. Enter the reviewed amount and invoice reference below.')+'</pre></details><div class="grid">'+input('Document label / reference','sd-ref',reference)+input('Document date','sd-date',documentDate,'date')+'</div>'+(single?'<p>No item table was detected. You can record the confirmed invoice total as one payable balance; item quantities are not required. Confirm the invoice reference and amount against the original.</p>':'<p>Each row is a document balance, not a stock quantity. Red / DUE rows remain unpaid. Existing references are matched, and PAID rows will not create another payable.</p>')+'<div data-import-rows></div><p><label><input id="sd-verified" type="checkbox"> I checked the supplier, invoice references, dates and unpaid amounts against the original.</label></p><p id="sd-error" role="status"></p><button class="btn primary" id="sd-save">Save New Payables</button>';
 function draw(){
  entries=classifyEntries(entries,group,docs,payables);
  const valid=entries.filter(r=>r.status==='New payable'),total=valid.reduce((s,r)=>s+r.amount,0);
  c.querySelector('[data-import-rows]').innerHTML='<p><b>'+valid.length+' new payable rows — '+money(total)+'</b>; '+entries.filter(r=>r.status==='Already recorded').length+' already recorded; '+entries.filter(r=>r.paid).length+' paid/excluded.</p><div class="table-wrap"><table class="data"><thead><tr><th>Invoice / DR reference</th><th>Order date</th><th>Due date</th><th>Unpaid amount</th><th>Due status / import</th><th></th></tr></thead><tbody>'+entries.map((r,i)=>'<tr data-import-row="'+i+'" '+(!r.paid&&(r.sourceMarkedDue||r.due&&r.due<=E.todayISO())?'data-supplier-due':'')+'><td><input data-row-field="reference" value="'+esc(r.reference)+'" '+(r.paid?'disabled':'')+'><br>'+esc(r.name)+'</td><td><input data-row-field="date" type="date" value="'+esc(r.date)+'" '+(r.paid?'disabled':'')+'></td><td><input data-row-field="due" type="date" value="'+esc(r.due)+'" '+(r.paid?'disabled':'')+'></td><td><input data-row-field="amount" type="number" min="0" step="0.01" value="'+r.amount+'" '+(r.paid?'disabled':'')+'></td><td>'+(!r.paid&&(r.sourceMarkedDue||r.due&&r.due<=E.todayISO())?'<b class="due-label">DUE / TO PAY</b><br>':r.paid?'<span class="sw-paid-label">PAID</span><br>':'Upcoming<br>')+esc(r.status)+'</td><td><button class="btn small" data-exclude="'+i+'">Exclude</button></td></tr>').join('')+'</tbody></table></div>';
  c.querySelectorAll('[data-import-row]').forEach(tr=>tr.querySelectorAll('[data-row-field]').forEach(el=>el.onchange=()=>{const r=entries[Number(tr.dataset.importRow)],key=el.dataset.rowField;r[key]=key==='amount'?Number(el.value):el.value.trim();if(key==='reference')r.ambiguous=false;c.querySelector('#sd-verified').checked=false;draw();}));
  c.querySelectorAll('[data-exclude]').forEach(b=>b.onclick=()=>{entries.splice(Number(b.dataset.exclude),1);c.querySelector('#sd-verified').checked=false;draw();});
 }
 draw();
 c.querySelector('#sd-save').onclick=async e=>{
  const status=c.querySelector('#sd-error');e.target.disabled=true;
  try{
   if(!c.querySelector('#sd-verified').checked)throw Error('Confirm your review first.');
   if(!entries.length||entries.some(r=>!r.reference||!isoDate(r.date)||!Number.isFinite(r.amount)||r.amount<0||(!r.paid&&r.amount===0)||Math.abs(r.amount*100-Math.round(r.amount*100))>.00001||r.status==='Needs unique reference'))throw Error('Complete valid dates, unique invoice/DR references and amounts.');
   if(!E.supabaseClient)throw Error('Cloud connection is required.');
   const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
   const payload={hash,supplierGroup:group,reference:c.querySelector('#sd-ref').value.trim(),date:c.querySelector('#sd-date').value,filename:file.name,mimeType:file.type||'application/pdf',dataUrl,text,entries,verified:true,reprocess:true,redPolicyVersion:3};
   const {data,error}=await E.supabaseClient.rpc('import_supplier_document',{payload});if(error)throw error;if(!data?.document)throw Error('Save could not be confirmed. Retry this document.');
   E.state.payables=await list('payable:');
   c.innerHTML='<p><b>'+esc(supplierGroups[group])+': '+(data.added||[]).length+' new payables recorded — '+money((data.added||[]).reduce((s,p)=>s+Number(p.totalSupplierCost||0),0))+'.</b> '+(data.skipped||[]).length+' existing/paid rows skipped. No payment was recorded.</p>';
   const host=c.closest('#sw-body');if(host){host.querySelectorAll('[data-supplier-history]').forEach(h=>h.remove());await renderSupplierHistory(host);}
  }catch(err){status.textContent=err.message||'Save failed. Retry the same document.';e.target.disabled=false;}
 };
}
function boot(){E=window.__ecohub;if(!E?.syncPayablesForQuotation||!window.__ecohubSupplierPayablesSplitV1){setTimeout(boot,100);return;}if(E.supplierDocumentWorkflow)return;E.supplierDocumentWorkflow=true;

 const baseOutstanding=E.computeOutstandingSupplierPayables;
 E.computeOutstandingSupplierPayables=function(){
   if(!E.state.settings.supplierDocumentsOnly)return baseOutstanding();
   return E.state.payables.filter(p=>p.sourceType==='Supplier Document'&&!p.archived&&!p.cancelled&&p.paymentStatus!=='Fully Paid')
     .reduce((sum,p)=>sum+Math.max(0,Number(p.remainingBalance??(Number(p.totalSupplierCost||0)-Number(p.amountPaid||0)))||0),0);
 };
 E.supplierWorkflowClassic=E.renderPayables;E.renderPayables=page;const base=E.syncPayablesForQuotation;E.syncPayablesForQuotation=async q=>{const out=await base(q);await sync(q);return out;};
 // Never persist default demo salesperson names over the owner-maintained roster.
 const setter=E.storageSet;E.storageSet=async function(k,v){if(k==='settings:main')v={...v,salespersons:['Laurence','Anthony','Marcky','Xander']};return setter(k,v);};
 const remove=E.removePayablesForQuotation;if(remove)E.removePayablesForQuotation=async function(number,q){const result=await remove(number,q);for(const r of(await list('printingtracker:')).filter(r=>r.quotationNumber===number)){r.removed=true;await save('printingtracker:'+r.id,r);await payable(r);}return result;};
 E.supplierWorkflow={sync,printed,suggest,payable,tracker,statement,statementEntries,classifyEntries,supplierGroup,extract,review,supplierPaymentHistory,payableDue,dueLabel};
}
boot();
})();


