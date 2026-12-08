(function(){
'use strict';
const N=v=>Number(v)||0, norm=v=>String(v||'').trim().toUpperCase().replace(/\s+/g,' '), money=v=>'₱'+N(v).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
const aliases={'DAILT CHILL CAFE':'DAILY CHILL CAFE','SIDE BOTTLE':'SIDE BOTTLES'};
function spec(text){
 const oz=text.match(/(\d+)\s*oz/i),mm=text.match(/(?:\bM\s*|\b)(\d{2,3})\s*mm/i)||text.match(/\bM\s*(95|98)\b/i);
 return {cupSize:oz?oz[1]+'oz':'',diameterMm:mm?Number(mm[1]):0,cupType:/\bDW\b|double\s*wall/i.test(text)?'Double Wall':/\bY\s*[- ]?\s*(?:CUP|\d)/i.test(text)?'Y Cup':/\bU\s*[- ]?\s*(?:CUP|\d)/i.test(text)?'U Cup':/paper/i.test(text)?'Paper Cup':/pet|\d\s*mm|\bM\s*9[58]\b/i.test(text)?'Cold PET':''};
}
function matchProduct(row,products){
 const candidates=products.filter(p=>p.status!=='Inactive'&&/print/i.test(p.name||'')&&(()=>{const x=spec(p.name||'');return x.cupSize===row.cupSize&&x.cupType===row.cupType&&(!row.diameterMm||x.diameterMm===row.diameterMm);})());
 // Prefer maintained costing products over historical auto-created duplicates.
 const maintained=candidates.filter(p=>!p.historicalAutoCreated);
 return maintained.length===1?maintained[0]:candidates.length===1?candidates[0]:null;
}
function productCost(p){return (N(p.supplierPrice)+N(p.shipping)+N(p.printing)+N(p.packaging)+N(p.handling)+N(p.other))/(N(p.piecesPerBox)||1);}
function applyProduct(row,p){
 if(!p)return row;Object.assign(row,spec(p.name),{productCode:p.code,cupDescription:p.name,supplier:p.supplier||'',unitCost:productCost(p),costSource:'Product Costing · '+p.code});
 if(row.cupType==='Cold PET'&&row.cupSize==='16oz'&&[95,98].includes(row.diameterMm)){row.unitCost=3.2;row.costSource='Owner valuation · PHP 3.20/pc';}
 return row;
}
function mergeRows(rows){
 const groups=new Map();
 for(const original of rows){
  const r={...original},key=JSON.stringify([norm(r.client),r.cupSize,r.cupType,r.diameterMm,r.productCode,N(r.unitCost)]);
  const locations=r.locationQuantities||{[r.location||'To Confirm']:r.quantity};
  if(!groups.has(key)){r.locationQuantities={...locations};groups.set(key,r);continue;}
  const group=groups.get(key);group.quantity+=r.quantity;group.rawLine+=' | '+r.rawLine;
  for(const [location,qty] of Object.entries(locations))group.locationQuantities[location]=N(group.locationQuantities[location])+N(qty);
 }
 return [...groups.values()].map(r=>{const locations=Object.keys(r.locationQuantities);r.location=locations.includes('To Confirm')?'To Confirm':locations.length===1?locations[0]:'Stock Room + Office';return r;});
}
function parse(text,products,defaultLocation='To Confirm'){
 let client='',location=defaultLocation;const rows=[],errors=[];
 String(text||'').split(/\r?\n/).forEach((raw,i)=>{
  const line=raw.trim();if(!line)return;
  const heading=norm(line);
  if(/^CUPS? INVENTORY$/.test(heading))return;
  if(['STOCK ROOM','STOCKROOM','OFFICE'].includes(heading)){location=heading==='OFFICE'?'Office':'Stock Room';client='';return;}
  const item=/(?:\d+\s*(?:mm|oz)|\bDW\b|\b[UY]\s*CUP)/i.test(line);
  if(!item){if(/\bpcs?\b|^\d+[\s,]*$/.test(line)){errors.push('Line '+(i+1)+': cup specification is missing.');return;}client=aliases[heading]||heading;return;}
  const quantity=line.match(/(?:^|[-–—:]\s*|\s+)(\d[\d,]*)\s*(?:pcs?|pieces)?\s*$/i);
  if(!client||!quantity){errors.push('Line '+(i+1)+': '+(!client?'client name is missing':'quantity is missing'));return;}
  const qty=Number(quantity[1].replace(/,/g,''));if(!Number.isSafeInteger(qty)||qty<=0){errors.push('Line '+(i+1)+': quantity must be a positive whole number.');return;}
  const row={client,location,quantity:qty,...spec(line.slice(0,quantity.index)),productCode:'',unitCost:0,costSource:'Needs costing review',sourceLine:i+1,rawLine:line};
  const product=matchProduct(row,products);if(product)applyProduct(row,product);
  row.cupDescription=row.cupDescription||[row.diameterMm?row.diameterMm+'mm':'',row.cupSize,row.cupType,'with print'].filter(Boolean).join(' ');
  rows.push(row);
 });
 if(!rows.length)errors.push('No cup quantities found. Paste a client name followed by cup size and quantity.');
 return {rows:mergeRows(rows),errors};
}
function warnings(row){return [!row.cupSize?'Size to confirm':'',!row.productCode?'Product to confirm':'',!(N(row.unitCost)>0)?'Cost to confirm':'',!row.location||row.location==='To Confirm'?'Location to confirm':''].filter(Boolean);}
function records(rows,batch,date){return rows.map((r,i)=>({id:'bulk-'+batch+'-'+(i+1),dateAdded:date,lastUpdated:date,client:r.client.trim(),location:r.location||'To Confirm',locationQuantities:r.locationQuantities||{[r.location||'To Confirm']:r.quantity},cupDescription:r.cupDescription,cupSize:r.cupSize||'Unspecified',cupType:r.cupType,diameterMm:r.diameterMm||null,printDescription:r.client.trim(),productCode:r.productCode||'',supplier:r.supplier||'',quantityAdded:Number(r.quantity),quantityReleased:0,unitCost:Number(r.unitCost),reorderLevel:100,expectedWeeklyConsumption:0,needsReview:warnings(r).length>0,costSource:r.costSource,importBatch:batch,remarks: warnings(r).join('; '),movements:[{id:'mv-'+batch+'-'+i,date,type:'Stock In',qty:Number(r.quantity),note:'Bulk physical inventory count · '+(r.location||'To Confirm'),balanceAfter:Number(r.quantity)}]}));}
window.__ecohubCupBulk={mergeRows,parse,spec,matchProduct,applyProduct,productCost,warnings,records};
let E,container,preview=null,batch='',busy=false,raw='',importOpen=false,mode='add',search='',locationFilter='';
const esc=v=>E.escapeHtml(String(v??''));
async function readStock(){
 if(!E.supabaseClient)throw Error('Connect to EcoHub to refresh inventory.');const rows=[];
 for(let from=0;;from+=300){const {data,error}=await E.supabaseClient.from('ecohub_kv').select('key,value').like('key','cupstock:%').order('key').range(from,from+299);if(error)throw error;rows.push(...data);if(data.length<300)break;}
 return rows;
}
function locationInput(){
 const form=container?.querySelector('#cp-client');if(!form||container.querySelector('#cp-location'))return;
 const record=E.state.cupStock.find(r=>r.id===E._cupPanel?.recordId),field=document.createElement('div');field.className='field';field.innerHTML='<label>Location</label><select id="cp-location">'+['Stock Room','Office','Stock Room + Office','To Confirm'].map(v=>'<option '+(v===(record?.location||'To Confirm')?'selected':'')+'>'+v+'</option>').join('')+'</select>';form.closest('.field').after(field);
}
function render(target){
 container=target;const rows=E.state.cupStock||[],remaining=r=>Math.max(0,N(r.quantityAdded)-N(r.quantityReleased)),total=rows.reduce((s,r)=>s+remaining(r),0),value=rows.reduce((s,r)=>s+remaining(r)*N(r.unitCost),0),pending=rows.filter(r=>r.needsReview||!r.unitCost).length;
 const visible=rows.filter(r=>(!search||norm([r.client,r.cupDescription,r.location].join(' ')).includes(norm(search)))&&(!locationFilter||(r.location||'To Confirm')===locationFilter));
 target.innerHTML='<div class="topbar"><div class="titleblock"><p class="eyebrow">Client Cup Stock</p><h2>Cup Stock Inventory Dashboard</h2></div><div class="actions"><button class="btn" data-refresh-cups>Refresh</button><button class="btn" data-add-cup>+ Add Cup Stock Entry</button><button class="btn primary" data-bulk-open>Paste Inventory List</button></div></div><div class="kpi-grid"><div class="kpi"><div class="lbl">Total cups</div><div class="val">'+total.toLocaleString()+'</div></div><div class="kpi"><div class="lbl">Known stock value</div><div class="val">'+money(value)+'</div></div><div class="kpi"><div class="lbl">Clients</div><div class="val">'+new Set(rows.map(r=>norm(r.client))).size+'</div></div><div class="kpi"><div class="lbl">Entries to review</div><div class="val">'+pending+'</div></div></div><div class="card"><h3>Stock by Location / Combined Counts</h3>'+['Stock Room','Office','Stock Room + Office','To Confirm'].map(loc=>{const group=rows.filter(r=>(r.location||'To Confirm')===loc);return '<p><b>'+loc+'</b> · '+group.reduce((s,r)=>s+remaining(r),0).toLocaleString()+' pcs · '+money(group.reduce((s,r)=>s+remaining(r)*N(r.unitCost),0))+'</p>';}).join('')+(pending?'<p>Entries awaiting size or cost confirmation are flagged below. Uncosted cups count in quantity; their value is still incomplete.</p>':'')+'</div><div id="cup-panel-slot"></div><div data-bulk-slot></div><div class="card"><div class="grid"><div class="field"><label>Search client or cup</label><input data-cup-search value="'+esc(search)+'"></div><div class="field"><label>Location</label><select data-cup-location><option value="">All locations</option>'+['Stock Room','Office','Stock Room + Office','To Confirm'].map(v=>'<option '+(v===locationFilter?'selected':'')+'>'+v+'</option>').join('')+'</select></div></div><div class="table-wrap"><table class="data"><thead><tr><th>Client</th><th>Location</th><th>Cup / Product</th><th>Size / Diameter</th><th>Remaining</th><th>Unit Cost</th><th>Value</th><th>Review</th><th>Actions</th></tr></thead><tbody>'+visible.map(r=>'<tr><td><b>'+esc(r.client)+'</b></td><td>'+esc(r.location||'To Confirm')+'</td><td>'+esc(r.cupDescription)+'<br><small>'+esc(r.productCode)+'</small></td><td>'+esc(r.cupSize)+(r.diameterMm?' / '+r.diameterMm+'mm':'')+'</td><td>'+remaining(r).toLocaleString()+'</td><td>'+money(r.unitCost)+'</td><td>'+money(remaining(r)*N(r.unitCost))+'</td><td>'+esc(r.needsReview?r.remarks||'Review required':!r.unitCost?'Cost to confirm':'Ready')+'</td><td>'+[['form','Edit'],['release','Release'],['adjust','Adjust'],['history','History']].map(([type,label])=>'<button class="btn small" data-cup-action="'+type+'" data-id="'+esc(r.id)+'">'+label+'</button>').join(' ')+'</td></tr>').join('')+'</tbody></table></div></div>';
 const clients=new Map();for(const row of rows){const name=norm(row.client),group=clients.get(name)||{qty:0,value:0};group.qty+=remaining(row);group.value+=remaining(row)*N(row.unitCost);clients.set(name,group);}
 const breakdown=document.createElement('details');breakdown.className='card';breakdown.innerHTML='<summary><b>Totals by Client</b></summary><div class="table-wrap"><table class="data"><thead><tr><th>Client</th><th>Total Pieces</th><th>Known Value</th></tr></thead><tbody>'+[...clients].sort((a,b)=>a[0].localeCompare(b[0])).map(([name,group])=>'<tr><td>'+esc(name)+'</td><td>'+group.qty.toLocaleString()+'</td><td>'+money(group.value)+'</td></tr>').join('')+'</tbody></table></div>';target.querySelector('#cup-panel-slot').before(breakdown);
 target.querySelector('[data-bulk-open]').onclick=()=>{importOpen=!importOpen;renderImport();};
 target.querySelector('[data-add-cup]').onclick=()=>E.openCupPanel(target,'form',null);
 target.querySelector('[data-refresh-cups]').onclick=async event=>{event.target.disabled=true;try{const data=await readStock();E.state.cupStock=data.map(x=>x.value);render(target);}catch(e){E.toast(e.message);event.target.disabled=false;}};
 target.querySelector('[data-cup-search]').onchange=event=>{search=event.target.value;render(target);};
 target.querySelector('[data-cup-location]').onchange=event=>{locationFilter=event.target.value;render(target);};
 target.querySelectorAll('[data-cup-action]').forEach(b=>b.onclick=()=>E.openCupPanel(target,b.dataset.cupAction,b.dataset.id));
 if(E._cupPanel){E._renderCupPanel(target);locationInput();}if(importOpen)renderImport();
}
function renderImport(){
 const slot=container.querySelector('[data-bulk-slot]');if(!importOpen){slot.innerHTML='';return;}
 slot.innerHTML='<section class="card"><h3>Paste Cup Inventory</h3><p>Paste location headings, client names and quantities. Matching client + cup specifications are combined across locations. Review the matched product and cost before saving.</p><textarea data-cup-paste rows="12" style="width:100%;box-sizing:border-box" placeholder="STOCK ROOM&#10;BOX CAFE&#10;98mm 16oz- 1000pcs">'+esc(raw)+'</textarea><div class="grid"><div class="field"><label>Import mode</label><select data-cup-mode><option value="add">Add these stocks</option><option value="replace">Replace all current cup stocks (physical recount)</option></select></div><div class="field"><label>Count date</label><input data-count-date type="date" value="'+E.todayISO()+'"></div></div><button class="btn" data-cup-read>Read &amp; Preview</button><p role="status" data-cup-import-status></p><div data-cup-preview></div></section>';
 slot.querySelector('[data-cup-mode]').value=mode;
 slot.querySelector('[data-cup-mode]').onchange=e=>{mode=e.target.value;preview=null;slot.querySelector('[data-cup-preview]').innerHTML='';};
 slot.querySelector('textarea').oninput=e=>{raw=e.target.value;preview=null;slot.querySelector('[data-cup-preview]').innerHTML='';};
 slot.querySelector('[data-cup-read]').onclick=async event=>{
  const button=event.target;button.disabled=true;const status=slot.querySelector('[data-cup-import-status]');status.textContent='Reading current inventory…';
  try{const prior=await readStock();raw=slot.querySelector('textarea').value;preview=parse(raw,E.state.products);preview.expected=Object.fromEntries(prior.map(x=>[x.key,x.value]));batch=crypto.randomUUID();drawPreview();status.textContent='Review the rows below before saving.';}catch(error){status.textContent=error.message;}finally{button.disabled=false;}
 };
}
function drawPreview(){
 const area=container.querySelector('[data-cup-preview]');if(!preview)return;
 area.innerHTML=(preview.errors.length?'<p style="color:#b42318">'+preview.errors.map(esc).join('<br>')+'</p>':'')+'<div class="table-wrap"><table class="data"><thead><tr><th>Client</th><th>Location</th><th>Product / Costing</th><th>Pieces</th><th>Cost / pc</th><th>Value</th><th>Review</th><th></th></tr></thead><tbody>'+preview.rows.map((r,i)=>'<tr data-preview-row="'+i+'"><td><input data-p="client" value="'+esc(r.client)+'"></td><td><select data-p="location">'+['Stock Room','Office','Stock Room + Office','To Confirm'].map(v=>'<option '+(r.location===v?'selected':'')+'>'+v+'</option>').join('')+'</select></td><td><select data-p="productCode"><option value="">Size / product to confirm</option>'+E.state.products.filter(p=>/cup|pet|dw/i.test(p.name||'')).map(p=>'<option value="'+esc(p.code)+'" '+(r.productCode===p.code?'selected':'')+'>'+esc(p.code+' · '+p.name)+'</option>').join('')+'</select><br><small>'+esc(r.rawLine)+' · '+esc(r.costSource)+'</small></td><td><input data-p="quantity" type="number" min="1" step="1" value="'+r.quantity+'" style="width:90px"></td><td><input data-p="unitCost" type="number" min="0" step="0.0001" value="'+r.unitCost+'" style="width:90px"></td><td data-row-value>'+money(r.quantity*r.unitCost)+'</td><td data-row-warning>'+esc(warnings(r).join('; ')||'Ready')+'</td><td><button class="btn small" data-remove="'+i+'">Remove</button></td></tr>').join('')+'</tbody></table></div><p data-preview-total></p><p>Replace mode archives the current cup records and applies this count once. Rows with missing size, product, cost, or location stay flagged for review.</p><button class="btn primary" data-cup-import-save>Save Reviewed Inventory</button>';
 const totals=()=>{area.querySelector('[data-preview-total]').textContent=preview.rows.length+' entries · '+preview.rows.reduce((s,r)=>s+N(r.quantity),0).toLocaleString()+' pcs · Known value '+money(preview.rows.reduce((s,r)=>s+N(r.quantity)*N(r.unitCost),0));};totals();
 area.querySelectorAll('[data-preview-row]').forEach(tr=>tr.querySelectorAll('[data-p]').forEach(input=>input.onchange=()=>{const r=preview.rows[Number(tr.dataset.previewRow)],key=input.dataset.p;r[key]=['quantity','unitCost'].includes(key)?Number(input.value):input.value;if(key==='productCode'){const p=E.state.products.find(p=>p.code===input.value);if(p)applyProduct(r,p);else{r.cupSize='';r.unitCost=0;r.costSource='Needs costing review';}preview.rows=mergeRows(preview.rows);drawPreview();return;}if(['quantity','location'].includes(key))r.locationQuantities={[r.location]:r.quantity};if(key==='unitCost')r.costSource='Reviewed unit cost';tr.querySelector('[data-row-value]').textContent=money(r.quantity*r.unitCost);tr.querySelector('[data-row-warning]').textContent=warnings(r).join('; ')||'Ready';totals();}));
 area.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{preview.rows.splice(Number(b.dataset.remove),1);drawPreview();});
 area.querySelector('[data-cup-import-save]').onclick=saveImport;
}
async function saveImport(){
 if(busy||!preview)return;const status=container.querySelector('[data-cup-import-status]');
 if(preview.errors.length||!preview.rows.length){status.textContent='Fix the unparsed lines and preview again before saving.';return;}
 if(preview.rows.some(r=>!r.client.trim()||!Number.isSafeInteger(r.quantity)||r.quantity<=0||!Number.isFinite(r.unitCost)||r.unitCost<0)){status.textContent='Check client names, whole-piece quantities and unit costs.';return;}
 const date=container.querySelector('[data-count-date]').value;if(!date){status.textContent='Choose a count date.';return;}
 busy=true;const button=container.querySelector('[data-cup-import-save]');button.disabled=true;status.textContent='Saving inventory…';
 try{
  const expected=preview.expected,items=records(preview.rows,batch,date);
  const {data,error}=await E.supabaseClient.rpc('import_cup_stock',{p_batch:batch,p_mode:mode,p_rows:items,p_expected:expected});if(error)throw error;
  E.state.cupStock=data.records;preview=null;raw='';importOpen=false;E._cupPanel=null;render(container);E.toast('Cup inventory saved · '+items.reduce((s,r)=>s+r.quantityAdded,0).toLocaleString()+' pcs');
 }catch(error){status.textContent='Inventory not confirmed: '+error.message+'. You can retry this import without duplicating it.';}
 finally{busy=false;button.disabled=false;}
}
function boot(){
 E=window.__ecohub;if(!E?.renderCupStock||!E.openCupPanel){setTimeout(boot,150);return;}
 if(E.cupBulkInstalled)return;E.cupBulkInstalled=true;
 const open=E.openCupPanel;E.openCupPanel=function(target,type,id){container=target;open(target,type,id);locationInput();};
 const set=E.storageSet;E.storageSet=async function(key,record){if(key.startsWith('cupstock:')&&container?.querySelector('#cp-save')&&container.querySelector('#cp-client')?.value.trim()===record.client){record.location=container.querySelector('#cp-location')?.value||record.location||'To Confirm';record.needsReview=!(Number(record.unitCost)>0)||!record.cupSize||record.cupSize==='Unspecified'||record.location==='To Confirm';if(!record.needsReview&&record.importBatch)record.remarks='Reviewed cup inventory';}return set(key,record);};
 E.renderCupStock=render;
}
boot();
})();
