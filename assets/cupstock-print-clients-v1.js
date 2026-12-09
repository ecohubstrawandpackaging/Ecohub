(function(){
'use strict';
const n=v=>Number(v)||0,rawKey=v=>String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const aliases={beantherebrew:'beentherebrew',beantherecafe:'beentherecafe',afternooncupcafe:'afternooncafe','90s':'90scafe',sidebottle:'sidebottles',dailtchillcafe:'dailychillcafe'};
const clientKey=v=>aliases[rawKey(v)]||rawKey(v),yes=v=>v===true||v==='true';
const closed=v=>/^(cancelled|canceled|declined|rejected|expired)$/i.test(String(v||'').trim());
function accepted(q){return !closed(q.orderStatus)&&!closed(q.quotationStatus)&&(/approved/i.test(q.quotationStatus||'')||/^(approved|for production|ongoing production|for quality check|quality checking|ready for release|ready for pick-up|shipped|delivered|completed)$/i.test(q.orderStatus||''));}
function cupItem(item){
 const text=[item.name,item.description,item.productName].filter(Boolean).join(' ');
 return /\bcups?\b|\bpet\b|\bdw\b/i.test(text)&&!/cup\s+lids?\b|\b(screen|plate|charge)\b/i.test(text);
}
function printed(item,product){return cupItem(item)&&(!item.isService)&&(yes(item.printingRequired)||/print/i.test([item.name,item.description,item.category,product?.name,product?.category].join(' ')));}
function build({quotes=[],tracking=[],stocks=[],products=[]},specParser){
 const groups=new Map(),productMap=new Map(products.map(p=>[p.code,p])),quoteMap=new Map(quotes.map(q=>[String(q.number),q]));
 function specification(item){
  const p=productMap.get(item.productCode||item.code),text=[item.cupDescription,item.name,item.description,item.productName,item.cupType,p?.name].filter(Boolean).join(' '),s=specParser(text);
  if(item.cupSize&&item.cupSize!=='Unspecified')s.cupSize=item.cupSize;
  if(n(item.diameterMm))s.diameterMm=n(item.diameterMm);
  return s;
 }
 function group(name,item){
  if(!clientKey(name))return null;const s=specification(item),key=clientKey(name)+'|'+[s.cupType,s.cupSize,s.diameterMm||0].join('|');
  if(!groups.has(key))groups.set(key,{key,client:name.trim(),spec:s,description:[s.diameterMm?s.diameterMm+'mm':'',s.cupSize,s.cupType].filter(Boolean).join(' ')||'Cup specification to review',productCode:item.productCode||item.code||'',stock:0,value:0,reorder:100,records:[],orders:new Map(),sources:new Set(),lastOrder:'',lastReference:''});
  return groups.get(key);
 }
 for(const r of stocks){const g=group(r.client,r);if(!g)continue;g.client=r.client;g.stock+=Math.max(0,n(r.quantityAdded)-n(r.quantityReleased));g.value+=Math.max(0,n(r.quantityAdded)-n(r.quantityReleased))*n(r.unitCost);g.reorder=g.records.length?Math.max(g.reorder,n(r.reorderLevel)):n(r.reorderLevel);g.records.push(r);g.productCode=r.productCode||g.productCode;g.sources.add('Cup Inventory');}
 function addOrder(name,item,q,reference,date,id,source){
  const g=group(name,item);if(!g)return;g.sources.add(source);
  const job=String(reference||'')+'|'+String(id||g.description),active=!/^(completed|delivered|shipped)$/i.test(q.orderStatus||'');
  g.orders.set(job,{reference,date,active,status:q.orderStatus||'Printing'});
  if(date>=g.lastOrder){g.lastOrder=date;g.lastReference=reference||'';}
 }
 for(const q of quotes){if(!accepted(q))continue;for(const item of q.items||[]){if(n(item.qty)<=0||!printed(item,productMap.get(item.code)))continue;addOrder(q.company||q.customer||q.clientName||'',item,q,q.number,String(q.date||q.createdAt||'').slice(0,10),item.id,'Quotations');}}
 for(const t of tracking){
  if(yes(t.cancelled)||yes(t.removed)||!cupItem(t)||n(t.quantity||t.quotedQty)<=0)continue;
  const q=quoteMap.get(String(t.quotationNumber));if(q&&!accepted(q))continue;if(!q&&(closed(t.orderStatus)||closed(t.quotationStatus)))continue;
  const item=q?.items?.find(i=>i.id===t.itemId),sourceItem=item?{...t,...item}:t;
  addOrder(q?.company||q?.customer||t.client||'',sourceItem,q||t,t.quotationNumber,String(q?.date||t.quotationDate||'').slice(0,10),t.itemId||t.id,'Printing Tracker');
 }
 return [...groups.values()].map(g=>{const complete=!!g.spec.cupType&&!!g.spec.cupSize;g.openOrders=[...g.orders.values()].filter(x=>x.active).length;g.status=!complete?'Review specification':!g.records.length?'No recorded stock':g.stock<=0?'No stock':g.stock<=g.reorder?'Low stock':'In stock';g.toRestock=complete&&g.stock<=g.reorder;return g;}).sort((a,b)=>Number(b.toRestock)-Number(a.toRestock)||a.client.localeCompare(b.client)||a.description.localeCompare(b.description));
}
function purchaseFrequency(quotes,tracking,products){
 const clients=new Map(),pm=new Map(products.map(p=>[p.code,p])),linked=new Set(tracking.filter(t=>!yes(t.removed)&&!yes(t.cancelled)).map(t=>String(t.quotationNumber)+'|'+String(t.itemId)));
 for(const q of quotes){
  if(!accepted(q)||!/^(delivered|completed)$/i.test(q.orderStatus||''))continue;
  const name=q.company||q.customer||q.clientName||'',key=clientKey(name);if(!key)continue;
  let cups=0,hasPrint=false,hasOther=false;
  for(const item of q.items||[]){
   if(n(item.qty)<=0||yes(item.isService))continue;
   const p=pm.get(item.code),text=[item.name,item.description,p?.name].join(' ');
   if(/screen|plate|charge|additional.*print|single.*print|one.side.*print/i.test(text)||/^print\s*\(cups\)$/i.test(item.category||p?.category||''))continue;
   if(printed(item,p)||(cupItem(item)&&linked.has(String(q.number)+'|'+String(item.id)))){
    const unit=String(item.unit||'Piece').toLowerCase();let pieces=n(item.qty);
    if(unit==='box'){
     // Legacy quotation rows may retain a Box label while fulfillment quantities are pieces.
     const operationalPieces=item._supplierPurchaseQty!=null||item._qtyFromInventory!=null||item._qtyToPurchase!=null;
     if(yes(item.qtyInBoxes)&&n(p?.piecesPerBox)>0)pieces*=n(p.piecesPerBox);
     else if(!operationalPieces)pieces=null;
    }
    else if(!['piece','pieces','pc','pcs'].includes(unit))pieces=null;
    if(!clients.has(key))clients.set(key,{name,orders:new Map()});
    hasPrint=true;if(pieces===null)cups=null;else if(cups!==null)cups+=pieces;
   }else if(p||item.code||item.name)hasOther=true;
  }
  if(!hasPrint&&!hasOther)continue;
  if(!clients.has(key))clients.set(key,{name,orders:new Map()});
  const date=String(q.deliveredDate||q.completedDate||q.date||'').slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z')))continue;
  clients.get(key).orders.set(String(q.number||q.id),{date,month:date.slice(0,7),printing:hasPrint,other:hasOther,cups,reference:q.number,fallback:!q.deliveredDate&&!q.completedDate});
 }
 for(const client of clients.values())client.orders=[...client.orders.values()].sort((a,b)=>a.date.localeCompare(b.date));
 return clients;
}
function frequencySummary(orders,month=''){
 const rows=orders.filter(o=>!month||o.month===month),printing=rows.filter(o=>o.printing),dates=printing.map(o=>Date.parse(o.date+'T00:00:00Z'));
 return {printing:printing.length,cups:printing.reduce((sum,o)=>sum+n(o.cups),0),unknown:printing.filter(o=>o.cups===null).length,other:rows.filter(o=>o.other).length,averageDays:dates.length>1?Math.round((dates.at(-1)-dates[0])/86400000/(dates.length-1)):null};
}

function rankClients(frequency,month='ALL',metric='cups',limit=10){
 return [...frequency].map(([key,c])=>({key,name:c.name,...frequencySummary(c.orders,month==='ALL'?'':month)})).filter(c=>metric==='other'?c.other>0:c.printing>0).sort((a,b)=>b[metric]-a[metric]||b.printing-a.printing||a.name.localeCompare(b.name)).slice(0,limit||undefined);
}
function fallbackSpec(text){const oz=text.match(/(\d+)\s*oz/i),mm=text.match(/(?:M\s*|\b)(95|98)(?:\s*mm|\b)/i);return {cupSize:oz?oz[1]+'oz':'',diameterMm:mm?Number(mm[1]):0,cupType:/\bDW\b|double\s*wall/i.test(text)?'Double Wall':/\bY\s*[- ]?\s*(?:CUP|\d)/i.test(text)?'Y Cup':/\bU\s*[- ]?\s*(?:CUP|\d)/i.test(text)?'U Cup':/paper/i.test(text)?'Paper Cup':/pet|\d\s*mm|\bM\s*9[58]/i.test(text)?'Cold PET':''};}
window.__ecohubPrintedClients={build,clientKey,accepted,printed,purchaseFrequency,frequencySummary,rankClients};
let E,cached=null,inflight=null,search='',filter='restock',printingOnly=false,clientSearch='',restockOpen=false;
const openShops=new Set();
let rankingMonth='ALL',rankingMetric='cups',rankingLimit=10;
let frequencyMonth=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Manila'}).slice(0,7);
const esc=v=>E.escapeHtml(String(v??''));
async function read(prefix){
 const rows=[];for(let from=0;;from+=300){const {data,error}=await E.supabaseClient.from('ecohub_kv').select('key,value').like('key',prefix+'%').order('key').range(from,from+299);if(error)throw error;if(!Array.isArray(data)||data.some(x=>!x.value))throw Error('Incomplete printing records');rows.push(...data.map(x=>x.value));if(data.length<300)return rows;}
}
async function sources(force=false){
 if(!force&&cached&&Date.now()-cached.at<15000)return cached;
 if(inflight)return inflight;
 inflight=(async()=>{const [quotes,tracking]=await Promise.all([read('quotation:'),read('printingtracker:')]);cached={quotes,tracking,at:Date.now()};return cached;})().finally(()=>{inflight=null;});return inflight;
}
function addStock(container,g){
 E.openCupPanel(container,'form',null);const field=(id,value)=>{const el=container.querySelector('#'+id);if(el)el.value=value;};
 const p=E.state.products.find(p=>p.code===g.productCode);field('cp-client',g.client);field('cp-desc',g.description+' with print');field('cp-size',g.spec.cupSize);field('cp-type',g.spec.cupType);field('cp-product',g.productCode);field('cp-print',g.client);field('cp-cost',g.records[0]?.unitCost||(p?E.productCostPerPiece(p):0));if(g.spec.cupType==='Cold PET'&&g.spec.cupSize==='16oz'&&[95,98].includes(g.spec.diameterMm))field('cp-cost',3.2);field('cp-qtyadd',0);field('cp-remarks','Enter actual received stock quantity. Printing order quantities are not automatically counted as physical stock.');container.querySelector('#cup-panel-slot')?.scrollIntoView?.({block:'start',behavior:'smooth'});
}
function draw(section,container,data){
 const roster=build({quotes:data.quotes,tracking:data.tracking,stocks:E.state.cupStock,products:E.state.products},(window.__ecohubCupBulk?.spec||fallbackSpec)),clients=new Map();
 for(const row of roster){const key=clientKey(row.client);if(!clients.has(key))clients.set(key,{key,name:row.client,rows:[]});const client=clients.get(key);client.rows.push(row);if(row.records.length)client.name=row.client;}
 const shops=[...clients.values()].sort((a,b)=>a.name.localeCompare(b.name)),visibleShops=shops.filter(shop=>!clientSearch||rawKey(shop.name).includes(rawKey(clientSearch))||shop.key.includes(clientKey(clientSearch)));
 const rows=roster.filter(r=>(!search||rawKey(r.client+' '+r.description).includes(rawKey(search)))&&(!printingOnly||r.openOrders>0)&&(filter==='all'||filter==='restock'&&r.toRestock||filter==='none'&&r.stock<=0&&r.status!=='Review specification'||filter==='low'&&r.status==='Low stock'||filter==='stock'&&r.status==='In stock'));
 const restock=roster.filter(r=>r.toRestock);
 const frequency=purchaseFrequency(data.quotes,data.tracking,E.state.products);
 function frequencyPanel(shop){
  const orders=frequency.get(shop.key)?.orders||[],current=frequencySummary(orders,frequencyMonth),overall=frequencySummary(orders),months=[...new Set(orders.map(o=>o.month))].sort().reverse();
  return '<div style="padding:12px;border:1px solid var(--line,#ddd);border-radius:8px;margin-bottom:10px"><h4>Purchase Frequency — '+esc(frequencyMonth)+'</h4><p><b>This month:</b> Printed cups: '+current.printing+' orders · '+current.cups.toLocaleString()+' known pcs'+(current.unknown?' · '+current.unknown+' orders need unit conversion':'')+' | Packaging / straw: '+current.other+' orders</p><p><b>Overall:</b> Printed cups: '+overall.printing+' orders · '+overall.cups.toLocaleString()+' known pcs'+(overall.unknown?' · '+overall.unknown+' orders need unit conversion':'')+' | Packaging / straw: '+overall.other+' orders</p><p>Average gap between printed cup orders: '+(overall.averageDays===null?'Not enough fulfilled orders':overall.averageDays+' days')+'</p><details><summary>Monthly breakdown</summary><div class="table-wrap"><table class="data"><thead><tr><th>Month</th><th>Printed Cup Orders</th><th>Known Cup Pieces</th><th>Packaging / Straw Orders</th></tr></thead><tbody>'+months.map(month=>{const x=frequencySummary(orders,month);return '<tr><td>'+month+'</td><td>'+x.printing+'</td><td>'+x.cups.toLocaleString()+(x.unknown?' + quantity to verify':'')+'</td><td>'+x.other+'</td></tr>';}).join('')+'</tbody></table></div></details></div>';
 }

 function table(items,withClient=false){return '<div class="table-wrap"><table class="data"><thead><tr>'+(withClient?'<th>Shop</th>':'')+'<th>Cup Specification</th><th>Recorded Stock</th><th>Status</th><th>Open Printing Orders</th><th>Latest Printed Order</th><th></th></tr></thead><tbody>'+items.map(r=>'<tr>'+(withClient?'<td><b>'+esc(r.client)+'</b></td>':'')+'<td>'+esc(r.description)+'</td><td>'+r.stock.toLocaleString()+' pcs</td><td><span class="pill '+(r.toRestock?'orange':r.status==='In stock'?'green':'')+'">'+esc(r.status)+'</span></td><td>'+r.openOrders+'</td><td>'+esc(r.lastOrder||'—')+'<br>'+esc(r.lastReference)+'</td><td><button class="btn small" data-print-add="'+roster.indexOf(r)+'">Add / Restock Entry</button></td></tr>').join('')+(items.length?'':'<tr><td colspan="7">No matching cups.</td></tr>')+'</tbody></table></div>';}
 section.innerHTML='<h3>Printed Cup Clients</h3><p>Choose a shop name to view its cups and stock. Open Need to Restock when you want to review restocking.</p><div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:12px"><b>'+shops.length+' shops</b><button class="btn small" data-print-refresh>Refresh Clients &amp; Stock</button><span data-print-status style="font-size:12px">Updated '+new Date(data.at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})+'</span></div><div class="field"><label>Find a shop</label><input data-print-shop-search value="'+esc(clientSearch)+'" placeholder="Search shop name"></div><h4>List of Clients ('+visibleShops.length+')</h4><ul data-print-shop-list style="list-style:none;padding:0;margin:0 0 18px">'+visibleShops.map(shop=>'<li style="border-bottom:1px solid var(--line,#ddd)"><details data-print-shop="'+esc(shop.key)+'" '+(openShops.has(shop.key)?'open':'')+'><summary style="cursor:pointer;padding:12px 6px;font-weight:700">'+esc(shop.name)+'</summary><div style="padding:4px 6px 14px">'+frequencyPanel(shop)+table(shop.rows)+'</div></details></li>').join('')+(visibleShops.length?'':'<li>No matching shops.</li>')+'</ul><details data-print-restock '+(restockOpen?'open':'')+' style="border:1px solid var(--line,#ddd);border-radius:10px;padding:12px"><summary style="cursor:pointer;font-weight:800">Need to Restock / Verify ('+restock.length+' cup specifications) — click to open</summary><div style="margin-top:14px"><p>“No recorded stock” means there is no matching Cup Inventory entry yet. Verify the count before ordering. Low stock follows the saved reorder level.</p><div class="grid"><div class="field"><label>Client / cup</label><input data-print-client-search value="'+esc(search)+'" placeholder="Search restock list"></div><div class="field"><label>Stock status</label><select data-print-client-filter>'+[['restock','To Restock / Verify'],['none','Walang Stock / No Recorded Stock'],['low','Low Stock'],['stock','In Stock'],['all','All Cup Specifications']].map(([value,label])=>'<option value="'+value+'" '+(filter===value?'selected':'')+'>'+label+'</option>').join('')+'</select></div><div class="field"><label><input type="checkbox" data-print-open '+(printingOnly?'checked':'')+'> With open printing orders</label></div></div><p>'+rows.length+' matching cup specifications</p>'+table(rows,true)+'</div></details>';
 const ranking=document.createElement('section');ranking.className='card';ranking.dataset.printRanking='1';
 const months=[...new Set([...frequency.values()].flatMap(c=>c.orders.map(o=>o.month)))].sort().reverse(),leaders=rankClients(frequency,rankingMonth,rankingMetric,rankingLimit);
 ranking.innerHTML='<h3>Top Clients — Actual Orders</h3><div class="grid"><div class="field"><label>Period</label><select data-rank-month><option value="ALL">Overall / All Months</option>'+months.map(m=>'<option '+(m===rankingMonth?'selected':'')+'>'+m+'</option>').join('')+'</select></div><div class="field"><label>Rank by</label><select data-rank-metric>'+[['cups','Printed cup pieces'],['printing','Printed cup order frequency'],['other','Packaging / straw order frequency']].map(([v,label])=>'<option value="'+v+'" '+(v===rankingMetric?'selected':'')+'>'+label+'</option>').join('')+'</select></div><div class="field"><label>Show</label><select data-rank-limit><option value="10">Top 10</option><option value="0" '+(!rankingLimit?'selected':'')+'>All Clients</option></select></div></div><p>Delivered / Completed orders only. Each quotation counts once in each applicable category. Cup pieces use operational piece quantities. Ambiguous units are flagged for verification.</p><div class="table-wrap"><table class="data"><thead><tr><th>Rank</th><th>Shop Name</th><th>Printed Cup Orders</th><th>Printed Cup Pieces</th><th>Packaging / Straw Orders</th></tr></thead><tbody>'+leaders.map((c,i)=>'<tr><td>'+ (i+1)+'</td><td><b>'+esc(c.name)+'</b></td><td>'+c.printing+'</td><td>'+c.cups.toLocaleString()+(c.unknown?' + quantity to verify':'')+'</td><td>'+c.other+'</td></tr>').join('')+(leaders.length?'':'<tr><td colspan="5">No fulfilled orders for this selection.</td></tr>')+'</tbody></table></div>';
 section.querySelector('h3').after(ranking);ranking.querySelector('[data-rank-month]').value=rankingMonth;
 ranking.querySelector('[data-rank-month]').onchange=e=>{rankingMonth=e.target.value;draw(section,container,data);};ranking.querySelector('[data-rank-metric]').onchange=e=>{rankingMetric=e.target.value;draw(section,container,data);};ranking.querySelector('[data-rank-limit]').onchange=e=>{rankingLimit=Number(e.target.value);draw(section,container,data);};
 const period=document.createElement('div');period.className='field';period.innerHTML='<label>Purchase frequency month</label><input data-frequency-month type="month" value="'+esc(frequencyMonth)+'"><p style="font-size:12px">Frequency counts Delivered / Completed quotations once per category. Printed cup pieces exclude packaging, straw and printing fees. A mixed order appears once in each relevant category. Dates use delivery date, then completion date, then order date when neither is recorded. Stock receipts and open quotations do not count as client purchases.</p>';section.querySelector('[data-print-shop-list]').before(period);
 section.querySelector('[data-frequency-month]').onchange=e=>{if(e.target.value)frequencyMonth=e.target.value;draw(section,container,data);};
 section.querySelector('[data-print-shop-search]').oninput=e=>{clientSearch=e.target.value;const position=e.target.selectionStart;draw(section,container,data);const input=section.querySelector('[data-print-shop-search]');input.focus();try{input.setSelectionRange(position,position);}catch(_){}};
 section.querySelectorAll('[data-print-shop]').forEach(details=>details.ontoggle=()=>{if(details.open)openShops.add(details.dataset.printShop);else openShops.delete(details.dataset.printShop);});
 section.querySelector('[data-print-restock]').ontoggle=e=>{restockOpen=e.target.open;};
 section.querySelector('[data-print-client-search]').onchange=e=>{search=e.target.value;draw(section,container,data);};
 section.querySelector('[data-print-client-filter]').onchange=e=>{filter=e.target.value;draw(section,container,data);};
 section.querySelector('[data-print-open]').onchange=e=>{printingOnly=e.target.checked;draw(section,container,data);};
 section.querySelectorAll('[data-print-add]').forEach(b=>b.onclick=()=>addStock(container,roster[Number(b.dataset.printAdd)]));
 section.querySelector('[data-print-refresh]').onclick=async event=>{event.target.disabled=true;try{const [data,stocks]=await Promise.all([sources(true),read('cupstock:')]);E.state.cupStock=stocks;E.state.quotations=data.quotes;E.renderCupStock(container);}catch(error){section.querySelector('[data-print-status]').textContent='Could not refresh: '+error.message;event.target.disabled=false;}};
}
function boot(){
 E=window.__ecohub;if(!E?.renderCupStock){setTimeout(boot,150);return;}
 if(E.printedCupClientsInstalled)return;E.printedCupClientsInstalled=true;
 function attach(container){
  if(!container||container.querySelector('[data-printed-cup-clients]'))return;
  const section=document.createElement('section');section.className='card';section.dataset.printedCupClients='1';
  const top=container.querySelector('.topbar');if(top)top.after(section);else container.prepend(section);
  const loaded={quotes:E.state.quotations||[],tracking:[],at:Date.now()};
  try{draw(section,container,cached||loaded);}catch(error){section.innerHTML='<h3>Printed Cup Clients</h3><p>'+esc(error.message)+'</p>';}
  sources().then(data=>{if(section.isConnected)draw(section,container,data);}).catch(error=>{if(section.isConnected){const status=section.querySelector('[data-print-status]');if(status)status.textContent='Showing loaded records. Refresh Clients & Stock to retry the live refresh.';}});
 }
 const base=E.renderCupStock;E.renderCupStock=function(container){const result=base(container);attach(container);return result;};
 function ensureVisible(){if(typeof document==='undefined'||!document)return;const container=document.getElementById('main-content');if(/Cup Stock Inventory/i.test(container?.querySelector('h2')?.textContent||''))attach(container);}
 const observer=new MutationObserver(ensureVisible);observer.observe(document.documentElement,{childList:true,subtree:true});ensureVisible();
}
boot();
})();
