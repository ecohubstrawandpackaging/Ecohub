(function(){
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>'₱'+Number(v||0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
const active=['For Production','Ongoing Production','For Quality Check','Ready for Release','Shipped','Delivered','Completed'];
const printed=it=>!(/bag|screen|plate|delivery|straw/i.test(it.name||it.description||'')&&!/cup/i.test(it.name||it.description||''))&&(/printed cups|print \(cups\)/i.test(it.category||'')||(/cup/i.test(it.name||it.description||'')&&/print/i.test(it.name||it.description||'')));
const cancelled=q=>q.orderStatus==='Cancelled'||['Cancelled','Rejected'].includes(q.quotationStatus);
const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof text==='string'?new TextEncoder().encode(text):text))).map(v=>v.toString(16).padStart(2,'0')).join('');
let E,rows=[],tab='documents',container,request=0;
async function save(key,value){if(!await E.storageSet(key,value))throw Error('Save failed. Please retry before leaving this page.');}
async function list(prefix){const keys=await E.storageListKeys(prefix),out=[];for(let i=0;i<keys.length;i+=25)out.push(...await Promise.all(keys.slice(i,i+25).map(k=>E.storageGet(k))));return out.filter(Boolean);}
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
 c.innerHTML='<div class="topbar"><div><p class="eyebrow">Supplier Payables</p><h2>Supplier Documents & Printing</h2></div><button class="btn" id="sw-refresh">Refresh</button></div><div class="actions"><button class="btn" id="sw-docs">Supplier PDF / Photo</button><button class="btn" id="sw-print">Printing Tracker</button><button class="btn" id="sw-pay">Payables & Payments</button></div><p>Current payables follow supplier documents. Review their references, due dates and unpaid balances before payment.</p><div id="sw-body"></div>';
 c.querySelector('#sw-refresh').onclick=()=>page(c);c.querySelector('#sw-docs').onclick=()=>{tab='documents';render(c)};c.querySelector('#sw-print').onclick=()=>{tab='printing';render(c)};c.querySelector('#sw-pay').onclick=()=>E.supplierWorkflowClassic(c);
 if(tab==='printing')renderPrinting(c.querySelector('#sw-body'));else {renderUpload(c.querySelector('#sw-body'));documentHistory(c.querySelector('#sw-body'));}
}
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
 const ids=new Set(linked.map(p=>p.id));
 const history=(E.state.supplierPayments||[]).map(payment=>({payment,amount:(payment.relatedPayables||[]).filter(p=>ids.has(p.payableId)).reduce((sum,p)=>sum+(Number(p.amount)||0),0)})).filter(x=>x.amount>0);
 const accounts=E.state.settings.cashAccounts||[],methods=E.state.settings.paymentMethods||['Bank Transfer','Cash'];
 slot.innerHTML='<div style="border-top:1px solid var(--line);margin-top:18px;padding-top:16px"><h3>'+esc(d.reference)+' — Payments</h3>'+
  (open.length?'<form data-document-pay-form><div class="table-wrap"><table class="data"><thead><tr><th>Select</th><th>Reference / DR</th><th>Due Date</th><th>Paid</th><th>Remaining</th></tr></thead><tbody>'+open.map(p=>'<tr><td><input type="checkbox" name="payable" value="'+esc(p.id)+'" checked aria-label="Select '+esc(p.referenceNumber||p.productName||p.id)+'"></td><td>'+esc(p.referenceNumber||p.productName||p.id)+'</td><td>'+esc(p.paymentDueDate||'Not set')+'</td><td>'+money(p.amountPaid)+'</td><td>'+money(documentBalance(p))+'</td></tr>').join('')+'</tbody></table></div><div class="grid" style="margin-top:12px">'+
  '<label>Payment Date<input name="date" type="date" value="'+esc(E.todayISO())+'" required></label>'+
  '<label>Amount<input name="amount" type="number" min="0.01" step="0.01" max="'+balance.toFixed(2)+'" value="'+balance.toFixed(2)+'" required></label>'+
  '<label>Bank / Paid From<select name="account" required>'+accounts.map(a=>'<option>'+esc(a)+'</option>').join('')+'</select></label>'+
  '<label>Method<select name="method">'+methods.map(m=>'<option>'+esc(m)+'</option>').join('')+'</select></label>'+
  '<label>Reference<input name="reference"></label><label>Remarks<input name="remarks"></label></div>'+
  '<p>Enter the amount paid. Payment applies to the selected lines in due-date order.</p><button class="btn primary" type="submit">Save Payment & Post to Finance</button><p role="status" data-document-pay-status></p></form>':'<p>This document has no remaining unpaid balance.</p>')+
  '<h4>Payment History</h4><div class="table-wrap"><table class="data"><thead><tr><th>Date</th><th>Paid From</th><th>Amount Applied</th><th>Reference</th><th>Finance Record</th></tr></thead><tbody>'+
  (history.map(({payment,amount})=>'<tr><td>'+esc(payment.paymentDate)+'</td><td>'+esc(payment.account||'Not recorded')+'</td><td>'+money(amount)+'</td><td>'+esc(payment.referenceNumber||'—')+'</td><td>'+esc(payment.ledgerEntryId||'No link recorded')+'</td></tr>').join('')||'<tr><td colspan="5">No payments recorded yet.</td></tr>')+
  '</tbody></table></div></div>';
 const form=slot.querySelector('form');
 if(form){
  form.dataset.requestId=crypto.randomUUID();
  form.addEventListener('change',event=>{
   if(event.target.name!=='payable')return;
   const selected=new Set([...form.querySelectorAll('[name="payable"]:checked')].map(el=>el.value));
   const total=open.filter(p=>selected.has(p.id)).reduce((sum,p)=>sum+documentBalance(p),0);
   form.elements.amount.max=total.toFixed(2);form.elements.amount.value=total.toFixed(2);
  });
  form.onsubmit=async event=>{
   event.preventDefault();
   const button=form.querySelector('button[type="submit"]'),status=form.querySelector('[data-document-pay-status]');
   if(button.disabled)return;
   const selected=[...form.querySelectorAll('[name="payable"]:checked')].map(el=>el.value);
   const amount=Number(form.elements.amount.value),total=open.filter(p=>selected.includes(p.id)).reduce((sum,p)=>sum+documentBalance(p),0);
   if(!selected.length||!Number.isFinite(amount)||amount<=0||Math.abs(amount*100-Math.round(amount*100))>.00001||amount>total+.004){status.textContent='Select unpaid lines and enter an amount within their remaining balance.';return;}
   if(!form.elements.date.value||!form.elements.account.value){status.textContent='Choose the payment date and source bank/account.';return;}
   const payload={requestId:form.dataset.requestId,payableIds:selected,amount,date:form.elements.date.value,account:form.elements.account.value,method:form.elements.method.value,reference:form.elements.reference.value.trim(),remarks:form.elements.remarks.value.trim()};
   button.disabled=true;status.textContent='Saving payment…';
   try{
    if(!E.supabaseClient)throw Error('Cloud connection required to record payment.');
    const {data,error}=await E.supabaseClient.rpc('record_supplier_payment',{payload});
    if(error)throw error;
    if(!data?.payment||!data?.ledger)throw Error('Could not confirm the saved result. Retry this payment to check.');
    E.state.cashLedger=E.state.cashLedger||[];
    if(!E.state.cashLedger.some(e=>e.id===data.ledger.id))E.state.cashLedger.push(data.ledger);
    if(!E.state.supplierPayments.some(p=>p.id===data.payment.id))E.state.supplierPayments.unshift(data.payment);
    E.toast(money(data.payment.amountPaid)+' supplier payment saved from '+data.payment.account);
    if(h.isConnected){h.remove();await documentHistory(c);}
   }catch(error){status.textContent=error.message||'Payment could not be confirmed. Retry the same payment.';button.disabled=false;}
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
async function ocr(source){await load('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',()=>!!window.Tesseract);const result=await Tesseract.recognize(source,'eng');return result.data.text;}
async function extract(file){if(file.type!=='application/pdf')return ocr(file);await load('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',()=>!!window.pdfjsLib);pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';const pdf=await pdfjsLib.getDocument({data:await file.arrayBuffer()}).promise;if(pdf.numPages>20)throw Error('Please upload a document with at most 20 pages.');let text='';try{for(let n=1;n<=pdf.numPages;n++){const p=await pdf.getPage(n),content=await p.getTextContent();let line='',lastY;const lines=[];for(const it of content.items){const y=it.transform[5];if(lastY!==undefined&&Math.abs(y-lastY)>4){lines.push(line);line='';}line+=' '+it.str;lastY=y;}lines.push(line);let t=lines.join('\n');if(t.replace(/\s/g,'').length<20){const v=p.getViewport({scale:1.5}),canvas=document.createElement('canvas');canvas.width=v.width;canvas.height=v.height;await p.render({canvasContext:canvas.getContext('2d'),viewport:v}).promise;t=await ocr(canvas);}text+=t+'\n';}}finally{await pdf.destroy();}return text;}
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
function renderUpload(c){
 c.innerHTML='<div class="card"><h3>Upload Supplier Quotation / Invoice</h3><p>PDF, JPG, PNG, or WebP, up to 8 MB. Read the document, then review the extracted details before recording a payable. Uploading does not record a payment or stock receipt.</p><input id="sw-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp"><button class="btn" id="sw-read">Read document</button><p id="sw-status" role="status"></p><div id="sw-review"></div></div>';
 c.querySelector('#sw-read').onclick=async e=>{const f=c.querySelector('#sw-file').files[0],status=c.querySelector('#sw-status');if(!f){status.textContent='Choose a supplier document.';return;}if(f.size>8*1024*1024||!['application/pdf','image/jpeg','image/png','image/webp'].includes(f.type)){status.textContent='Use a PDF, JPG, PNG, or WebP up to 8 MB.';return;}e.target.disabled=true;c.querySelector('#sw-review').innerHTML='';status.textContent='Reading document…';try{const hash=await digest(await f.arrayBuffer()),previous=await E.storageGet('supplierDocument:'+hash);if(previous?.status==='recorded')throw Error('This document is already recorded. Open Payables & Payments to review it.');let text='',error='';try{text=await extract(f);}catch(err){error=err.message;}status.textContent=error?'Automatic reading failed: '+error+' Enter details from the original document below.':'Reading complete. Review the suggested balances / items and every amount before saving.';review(c.querySelector('#sw-review'),f,hash,text);}catch(err){status.textContent=err.message;}finally{e.target.disabled=false;}};
}
function review(c,file,hash,text){
 const summary=statement(text);
 const totalMatch=[...text.matchAll(/(?:grand total|total amount|amount due|net total)\s*[:₱PHP\s]*([\d,]+(?:\.\d{1,2})?)/gi)].pop();
 c.innerHTML='<details><summary>Extracted document text</summary><pre style="white-space:pre-wrap">'+esc(text||'No readable text. Enter the details manually.')+'</pre></details><div class="grid">'+input('Supplier name','sd-supplier')+input('Document / invoice reference','sd-ref')+input('Document date','sd-date',E.todayISO(),'date')+input('Due date','sd-due','','date')+input('Unpaid payable total (PHP)','sd-total',summary?summary.balance:(totalMatch?totalMatch[1].replace(/,/g,''):''),'number')+'</div><label>Reviewed items — one line per product: Description | Quantity | Unit cost<textarea id="sd-lines" rows="8" style="width:100%">'+esc(suggest(text))+'</textarea></label><p>Include freight, tax, or discounts as separate lines. Quantities and unit costs must reconcile exactly to the supplier document total.</p><label><input type="checkbox" id="sd-verified"> I checked the supplier, reference, items, and total against the original document.</label><p role="status" id="sd-error"></p><button class="btn primary" id="sd-save">Record supplier payable</button>';
 if(summary){
  const note=document.createElement('p');note.textContent='Statement detected: '+summary.rows.length+' references; '+summary.unpaid.length+' unpaid. Document charges '+money(summary.total)+'; previously paid '+money(summary.paid)+'; remaining payable '+money(summary.balance)+'. Each suggested line represents a statement balance, not a physical cup quantity. Confirm the supplier, document reference, date and due date before saving.';c.querySelector('#sd-lines').closest('label').before(note);
 }
 c.querySelector('#sd-save').onclick=async e=>{e.target.disabled=true;try{const val=id=>c.querySelector(id).value.trim(),supplier=val('#sd-supplier'),reference=val('#sd-ref'),date=val('#sd-date'),due=val('#sd-due'),total=Number(val('#sd-total'));if(!supplier||!reference||!date||!val('#sd-total')||!Number.isFinite(total)||total<=0||!c.querySelector('#sd-verified').checked)throw Error('Complete the supplier, reference, date and total, then confirm your review.');const lines=val('#sd-lines').split('\n').filter(l=>l.trim()).map(l=>{const p=l.split('|').map(x=>x.trim()),qty=Number(p[1]?.replace(/,/g,'')),cost=Number(p[2]?.replace(/,/g,''));if(p.length!==3||!p[0]||!p[1]||!p[2]||!Number.isFinite(qty)||qty<=0||!Number.isFinite(cost))throw Error('Use Description | Quantity | Unit cost for each item.');return {name:p[0],qty,cost,total:Math.round(qty*cost*100)/100};});if(!lines.length||Math.abs(lines.reduce((a,l)=>a+l.total,0)-total)>.009)throw Error('Item totals must equal the document total. Add freight, tax, or discount lines as needed.');
 const docs=await list('supplierDocument:');if(docs.some(d=>d.status==='recorded'&&(d.id===hash||(String(d.supplier).toLowerCase()===supplier.toLowerCase()&&String(d.reference).toLowerCase()===reference.toLowerCase()))))throw Error('This document or supplier reference is already recorded.');
 const group='document-'+(await digest(supplier.toLowerCase()+'|'+reference.toLowerCase())).slice(0,32),data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
 const doc={id:hash,supplier,reference,date,due,total,lines,filename:file.name,mimeType:file.type,dataUrl:data,extractedText:text,statementSummary:summary?{charges:summary.total,paid:summary.paid,balance:summary.balance,references:summary.rows}:null,status:'recorded',createdAt:new Date().toISOString()};
 const records=[{key:'supplierDocumentRef:'+group,value:{documentId:hash,supplier,reference}},{key:'supplierDocument:'+hash,value:doc}];
 const p={id:group,sourceType:'Supplier Document',sourceId:hash,sourceDocument:file.name,referenceNumber:reference,supplierName:supplier,supplierCategory:'PACKAGING',quotationDate:date,dateOrderedFromSupplier:date,paymentDueDate:due,productName:'Supplier document '+reference,sourceNotes:lines.map(l=>l.name+' × '+l.qty).join('; '),documentItems:lines,qtyOrdered:1,qtyToPurchase:1,supplierPurchaseQuantity:1,supplierUnitCost:total,totalSupplierCost:total,amountPaid:0,remainingBalance:total,fixedTotal:true,stage:'Actual',paymentStatus:'Unpaid',archived:false,cancelled:false};records.push({key:'payable:'+group,value:p});
 if(!E.supabaseClient)throw Error('Cloud connection is required to record supplier documents.');
 // A single INSERT is atomic. Unique keys reject repeated uploads or concurrent saves,
 // and existing paid rows can never be overwritten by an upload retry.
 const result=await E.supabaseClient.from('ecohub_kv').insert(records);
 if(result.error)throw Error(result.error.code==='23505'?'This document or supplier reference is already recorded. Refresh Payables & Payments.':result.error.message||'Cloud save failed; please retry.');
 c.innerHTML='<p>Supplier payable recorded: '+esc(reference)+' — '+money(total)+'. Open Payables & Payments to manage payment.</p>';
 }catch(err){c.querySelector('#sd-error').textContent=err.message;e.target.disabled=false;}};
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
 E.supplierWorkflow={sync,printed,suggest,payable};
}
boot();
})();

