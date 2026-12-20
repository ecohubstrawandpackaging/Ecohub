(function(){'use strict';
const N=v=>Math.max(0,Number(v)||0),money=v=>'₱'+N(v).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
const rates={PET:{12:[3.45,3.35,3.30],16:[3.95,3.90,3.85],20:[4.85,4.75,4.70],24:[5.05,4.95,4.90]},Y:{8:[2.40,2.35,2.25],12:[2.90,2.60,2.50],16:[3.15,2.85,2.50],22:[3.45,3.15,3.10]},U:{8:[2.40,2.35,2.25],12:[2.90,2.60,2.50],16:[3.15,2.85,2.50],22:[3.45,3.15,3.10]},DW:{8:[4.95,4.85,4.80],12:[5.75,5.65,5.60],16:[6.15,6.05,5.95]}};
function cleanText(raw){return String(raw).replace(/\bflad\b/gi,'flat').replace(/\b(flat|dome|strawless)\s+lif\b/gi,'$1 lid').replace(/straw\s*less/gi,'strawless').trim();}
function diameter(r){if(r.type==='DW'&&r.lid==='hot')return 0;return N(r.diameter)||(['Y','U'].includes(r.type)?95:r.type==='PET'?98:0);}
function cupLabel(r){const color=r.raw.match(/\b(white|kraft|brown|black)\b/i)?.[1];return (diameter(r)?'M'+diameter(r)+'-':'')+r.size+'oz '+(r.type==='DW'?'Double Wall':r.type==='Paper'?'Paper':r.type)+' Cup W/Print'+(color?' — '+color.charAt(0).toUpperCase()+color.slice(1).toLowerCase():'');}
function lidLabel(r){if(r.lid==='hot')return 'PS Hot / Sip Cup Lids '+r.size+'oz'+(/white/i.test(r.raw)?' — White':'');return diameter(r)+'mm-'+r.lid.charAt(0).toUpperCase()+r.lid.slice(1)+' Lid';}
function isRequestNote(raw){return /^(?:all\b|note\b|notes\b|please\b|print(?:ing)?\s*(?:on|:)|(?:one|two|both|2)[ -]sides?\b)/i.test(raw.trim())&&!/\d+\s*(?:oz|ounces?|pcs?|pieces)\b/i.test(raw);}
function requestNotes(text){return String(text).split(/[\n;]+/).map(x=>x.trim()).filter(x=>x&&isRequestNote(x));}
function quantity(text){const t=String(text).replace(/\d+(?:\.\d+)?\s*[- ]*(?:oz|ounces?|mm)\b/gi,' ').replace(/\b\d+\s*(?:colors?|sides?)\b/gi,' ');const number='(\\d[\\d,]*(?:\\.\\d+)?)';let m=t.match(new RegExp(number+'\\s*(k|pcs?|pieces)\\b','i'));if(m)return Number(m[1].replace(/,/g,''))*(m[2].toLowerCase()==='k'?1000:1);m=t.match(new RegExp('^\\s*'+number+'\\s*(k)?\\b','i'))||t.match(new RegExp('[-:×x]\\s*'+number+'\\s*$','i'))||t.match(/\b(\d[\d,]{2,})\s*$/);return m?Number(m[1].replace(/,/g,''))*(m[2]?.toLowerCase()==='k'?1000:1):0;}
function parse(text){const rows=String(text).split(/[\n;]+/).map(raw=>raw.replace(/^\s*(?:[-•*]\s*|\d+[.)]\s+)/,'').trim()).filter(raw=>raw&&!isRequestNote(raw)).map(raw=>{
 const t=cleanText(raw),oz=t.match(/(\d+)\s*[- ]*(?:oz|ounces?)/i),mm=t.match(/(\d{2,3})\s*mm/i),type=/double\s*wall(?:ed)?|\bdw(?=\s*[-]?\s*\d|\b)/i.test(t)?'DW':/\by\s*[- ]*(?:cups?|\d)|ppy/i.test(t)?'Y':/\bu\s*[- ]*(?:cups?|\d)/i.test(t)?'U':/pet|plastic/i.test(t)?'PET':/white\s*cups?|paper\s*cups?|cups?\s*white/i.test(t)?'Paper':'';
 const kind=/\b(?:lids?|strawless)\b/i.test(t)&&!type&&!/\bcups?\b/i.test(t)?'lid':'cup';
 const noLid=/without\s*(?:any\s*)?lids?|no\s*lids?|cups?\s*only/i.test(t),lid=noLid?'none':type==='DW'?'hot':/dome/i.test(t)?'dome':/flat/i.test(t)?'flat':/hot|sip|PS\s*(?:top|lid)/i.test(t)?'hot':/strawless/i.test(t)?'strawless':kind==='lid'?'unknown':'strawless';
 const lidStart=t.search(/\b(?:with|including)\s+(?:\d[\d,.]*\s*(?:k|pcs?|pieces)?\s*)?(?:flat|dome|strawless|hot|sip|white|lids?)/i),lidPart=lidStart>=0?t.slice(lidStart):'',lidCount=lidPart?quantity(lidPart.replace(/^(?:with|including)\s+/i,'')):0;
 const qty=quantity(kind==='cup'&&lidStart>=0?t.slice(0,lidStart):t)||quantity(t);
 return {raw,kind,type,size:oz?Number(oz[1]):0,diameter:mm?Number(mm[1]):0,quantity:qty,lid,lidQuantity:kind==='lid'?qty:noLid?0:lidCount||qty,lidQuantityExplicit:kind==='lid'||/^\s*(?:with|including)\s+\d/i.test(lidPart),ambiguous:/plastic/i.test(t)&&!/pet|98\s*mm/i.test(t),additionalLid:kind==='lid'};
 });
 const coldRows=rows.filter(r=>r.kind==='cup'&&r.type!=='DW');const cold=Array.from(new Set(coldRows.map(diameter)));
 rows.forEach(r=>{if(r.kind==='lid'&&!r.diameter&&r.lid!=='hot'&&cold.length===1&&cold[0]>0){r.diameter=cold[0];r.inferredDiameter=true;}});return rows;
}
function price(r){if(r.kind==='lid')return 0;if(r.type==='PET'&&diameter(r)!==98||['Y','U'].includes(r.type)&&diameter(r)!==95)return 0;return rates[r.type]?.[r.size]?.[r.quantity>=10000?2:r.quantity>=5000?1:0]||0;}
function lidPrice(r){if(r.lid==='none')return 0;if(r.lid==='hot')return 1.4;const d=diameter(r),x={98:{strawless:1.15,dome:1.1,flat:1},95:{strawless:1.1,dome:.95,flat:.9}};return x[d]?.[r.lid]||0;}
function family(name){return /double\s*wall|\bDW\b/i.test(name)?'DW':/\bY\s*[- ]?\d|\bY\s*Cup/i.test(name)?'Y':/\bU\s*[- ]?Cup|\d+oz U Cups/i.test(name)?'U':/pet/i.test(name)?'PET':/paper\s*cup|white\s*cup/i.test(name)?'Paper':'';}
function bundled(p){return /(?:w\s*\/|with|&)\s*(?:paper\s*)?lids?|w\s*\/\s*lid\s*&/i.test(p.name||'');}
function product(r,products,lid=false){
 if(lid&&r.lid==='none')return null;
 let candidates=products.filter(p=>{
  const name=p.name||'';if(p.status==='Inactive')return false;
  if(lid){
   if(r.lid==='hot')return /PS.*(?:Sip|Lids)/i.test(name)&&new RegExp(r.size+'\\s*oz','i').test(name);
   return diameter(r)>0&&new RegExp('(?:^|[^0-9])'+diameter(r)+'\\s*mm','i').test(name)&&new RegExp(r.lid,'i').test(name);
  }
  const mm=Number((name.match(/(\d{2,3})\s*mm|M(\d{2,3})/i)||[]).slice(1).find(Boolean)||(['Y','U'].includes(r.type)?95:0));
  return String(/(\d+)\s*oz/i.exec(name)?.[1])===String(r.size)&&family(name)===r.type&&/print/i.test(name)&&(!diameter(r)||mm===diameter(r))&&!bundled(p);
 });
 const maintained=candidates.filter(p=>!p.historicalAutoCreated);return maintained.length===1?maintained[0]:candidates.length===1?candidates[0]:null;
}
function printed(q){return (q.items||[]).some(i=>/cup|\bDW\b/i.test([i.name,i.description,i.category].join(' '))&&/print/i.test(i.name+' '+i.description+' '+i.category));}
function policy(q,total){if(!printed(q))return '';const dp=Math.round(total*50)/100,remaining=Math.round((total-dp)*100)/100;return '<div class="qb-p-notes" data-print-payment-policy><b>Printed Order Payment Terms</b><p>50% down payment is required before production. The remaining 50% must be settled before order release.</p><p><b>Required 50% down payment: '+money(dp)+'</b><br>Remaining 50% before release: '+money(remaining)+'</p><p>One-time screen plate fee: ₱500 for a new plate/design. Existing reusable plates do not require a new plate charge. A plate fee is included in the total only when listed as a quotation item.</p></div>';}
function mount(container,q,api){
 const E=window.__ecohub,esc=v=>E.escapeHtml(String(v??''));let preview=[],notes=[];
 const panel=document.createElement('section');panel.className='card quick-quote-panel';panel.innerHTML='<style>.quick-quote-panel{min-width:0;max-width:100%;box-sizing:border-box}.quick-quote-panel .table-wrap{max-width:100%;overflow-x:auto}.quick-quote-panel [data-quick-error]{white-space:pre-line}.quick-quote-panel button{white-space:normal}.quick-quote-panel [data-request-notes]{white-space:pre-line;padding:10px;background:#f0f4ed;border-radius:8px}@media(max-width:900px){.quick-quote-panel table.data,.quick-quote-panel tbody,.quick-quote-panel tr,.quick-quote-panel td{display:block;width:100%;box-sizing:border-box;min-width:0}.quick-quote-panel thead{display:none}.quick-quote-panel tr{border:1px solid #d8dfd2;border-radius:10px;margin:12px 0;padding:12px}.quick-quote-panel td{border:0!important;padding:6px 0!important;overflow-wrap:anywhere}.quick-quote-panel td[data-label]:before{content:attr(data-label);display:block;font-weight:700;font-size:12px;margin-bottom:4px}.quick-quote-panel input[data-field],.quick-quote-panel select[data-field]{width:100%!important;max-width:100%;min-height:42px;box-sizing:border-box}.quick-quote-panel [data-quick-add]{width:100%}}</style><details><summary style="cursor:pointer;font-weight:800">Quick Paste Quotation — paste the client request</summary><p>Printed cups by default. Review cup family, size, lids, MOQ and prices from your supplied guide before adding.</p><textarea data-quick-text rows="5" style="width:100%" placeholder="12 oz double walled white cups with white lids - 500 pcs"></textarea><button class="btn" data-quick-read>Read &amp; Preview</button><div data-quick-preview></div><p data-quick-error role="status"></p></details>';container.querySelector('#q-add-item').before(panel);

 const policyBox=document.createElement('div');container.querySelector('#t-grand').closest('div').after(policyBox);
 function enrich(r){
  if(r.type==='DW'&&r.lid!=='none')r.lid='hot';
  const p=r.kind==='lid'?null:product(r,E.state.products),l=product(r,E.state.products,true);
  const catalogPrice=p?N(p.sellingPrice):0;
  return {...r,price:price(r)||(r.type==='Paper'?catalogPrice:0),lidPrice:lidPrice(r)||(l?N(l.sellingPrice):0),cost:p?E.productCostPerPiece(p):0,lidCost:l?E.productCostPerPiece(l):0};
 }
 const updatePolicy=()=>{policyBox.innerHTML=policy(q,E.quotationTotals(q).grand);};updatePolicy();container.addEventListener('input',()=>setTimeout(updatePolicy,0));container.addEventListener('change',()=>setTimeout(updatePolicy,0));
 function field(key,value,type='number',disabled=false,readonly=false){return '<input data-field="'+key+'" type="'+type+'" '+(type==='number'?'step="'+(['quantity','lidQuantity','size','diameter'].includes(key)?'1':'0.0001')+'" min="0" ':'')+'value="'+esc(value)+'" '+(disabled?'disabled ':'')+(readonly?'readonly ':'')+'style="width:95px">';}
 function select(key,choices,value,disabled=false){return '<select data-field="'+key+'" '+(disabled?'disabled':'')+'>'+choices.map(v=>'<option value="'+esc(v)+'" '+(v===value?'selected':'')+'>'+esc(v||'Choose')+'</option>').join('')+'</select>';}
 const labels=['Client request','Item type','Cup family','Size (oz; cups / PS lids)','Lid diameter (mm)','Quantity (pcs)','Lid type','Included lid quantity (pcs)','Cup selling price / pc','Lid selling price / pc','Cup supplier cost / pc','Lid supplier cost / pc',''];
 function draw(){
  const plate=panel.querySelector('[data-quick-plate]')?.checked||false;
  panel.querySelector('[data-quick-error]').textContent='';
  panel.querySelector('[data-quick-preview]').innerHTML=(notes.length?'<div data-request-notes><b>Request notes (not quotation items)</b><br>'+notes.map(esc).join('<br>')+'</div>':'')+'<p>Cup and lid prices are separate. Additional lids are a lid-only item. Review any missing size, diameter or catalog cost below.</p><div class="table-wrap"><table class="data"><thead><tr>'+labels.map(v=>'<th>'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+preview.map((r,i)=>{
   const lidOnly=r.kind==='lid',noLid=r.lid==='none',p=lidOnly?null:product(r,E.state.products),l=product(r,E.state.products,true);
   const info=lidOnly?'Additional lids only — no cup will be added.':noLid?'Cup only — no lid will be added.':'Pairing: '+(r.lid==='hot'?'PS hot/sip lids, '+r.size+'oz':diameter(r)?diameter(r)+'mm '+r.lid+' lids':'choose matching lid diameter');
   return '<tr data-quick-row="'+i+'"><td>'+esc(r.raw)+'<br><b>'+esc(info)+'</b>'+(r.ambiguous?'<br>Confirm PET versus Y/U.':'')+(r.inferredDiameter?'<br>Lid diameter matched from cup requests; confirm before adding.':'')+(!lidOnly?'<br>MOQ: '+(r.type==='DW'?500:1000)+' pcs/size'+(r.quantity<(r.type==='DW'?500:1000)?' — BELOW MOQ, confirm exception':''):'')+(!lidOnly&&!r.cost?'<br>Cup cost needs review; bundled cup-and-lid catalog costs are not copied onto separate items.':'')+'</td><td>'+select('kind',['cup','lid'],r.kind)+'</td><td>'+select('type',['','PET','Y','U','DW','Paper'],r.type,lidOnly)+'</td><td>'+field('size',r.size,'number',lidOnly&&r.lid!=='hot')+'</td><td>'+field('diameter',diameter(r),'number',noLid||r.lid==='hot')+'</td><td>'+field('quantity',r.quantity)+'</td><td>'+select('lid',r.type==='DW'&&!lidOnly?['none','hot']:lidOnly?['strawless','dome','flat','hot','unknown']:['none','strawless','dome','flat','hot','unknown'],r.lid)+'</td><td>'+field('lidQuantity',r.lidQuantity,'number',lidOnly||noLid)+'</td><td>'+field('price',r.price,'number',lidOnly)+'</td><td>'+field('lidPrice',r.lidPrice,'number',noLid)+'</td><td>'+field('cost',r.cost,'number',lidOnly,!!p&&r.cost>0)+'</td><td>'+field('lidCost',r.lidCost,'number',noLid,!!l&&r.lidCost>0)+'</td><td><button class="btn small" data-remove="'+i+'">Remove</button></td></tr>';
  }).join('')+'</tbody></table></div><label><input type="checkbox" data-quick-plate> Add ₱500 one-time plate fee (new plate/design only)</label><p><label><input type="checkbox" data-quick-reviewed> I reviewed the cup types, lids, quantities, prices, supplier costs and any MOQ exceptions.</label></p><button class="btn primary" data-quick-add>Add Reviewed Items to Quotation</button>';
  panel.querySelector('[data-quick-plate]').checked=plate;
  panel.querySelectorAll('[data-quick-row]').forEach(tr=>{
   Array.from(tr.cells).forEach((td,i)=>{if(labels[i])td.dataset.label=labels[i];});
   tr.querySelectorAll('[data-field]').forEach(input=>input.onchange=()=>{
    const r=preview[Number(tr.dataset.quickRow)],key=input.dataset.field,oldType=r.type;
    r[key]=['kind','type','lid'].includes(key)?input.value:N(input.value);
    if(key==='lidQuantity')r.lidQuantityExplicit=true;if(key==='diameter')r.inferredDiameter=false;
    if(key==='type'&&r.type!==oldType){r.diameter=0;r.inferredDiameter=false;if(r.type==='DW'&&r.lid!=='none')r.lid='hot';else if(oldType==='DW'&&r.lid==='hot')r.lid='strawless';}
    if(key==='kind'){r.additionalLid=r.kind==='lid';if(r.kind==='lid'){r.type='';r.lid=r.lid==='none'?'unknown':r.lid;}}
    if(key==='quantity'&&(r.kind==='lid'||!r.lidQuantityExplicit))r.lidQuantity=r.quantity;
    if(key==='lid'){if(r.lid==='none')r.lidQuantity=0;else if(!r.lidQuantity)r.lidQuantity=r.quantity;}
    if(['type','size','quantity','lid','diameter','kind'].includes(key)){
     const previousCost=r.cost,previousLidCost=r.lidCost;Object.assign(r,enrich(r));
     if(key==='quantity'){r.cost=previousCost;r.lidCost=previousLidCost;}
     draw();
    }else{panel.querySelector('[data-quick-reviewed]').checked=false;}
   });
  });
  panel.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{preview.splice(Number(b.dataset.remove),1);draw();});
  panel.querySelector('[data-quick-add]').onclick=()=>{
   const error=panel.querySelector('[data-quick-error]'),issues=[];
   if(!preview.length)issues.push('No cup or lid items found.');
   preview.forEach((r,i)=>{
    const missing=[],lidOnly=r.kind==='lid',withLid=r.lid!=='none';
    if(!Number.isInteger(r.quantity)||r.quantity<=0)missing.push('positive whole-piece quantity');
    if(!lidOnly){if(!r.type)missing.push('cup family');if(!r.size)missing.push('cup size (oz)');if(r.price<=0)missing.push('cup selling price');if(r.cost<=0)missing.push('cup supplier cost');}
    if(withLid){if(r.lid==='unknown')missing.push('lid type');if(r.lid==='hot'&&!r.size)missing.push('PS lid size (oz)');if(r.lid!=='hot'&&!diameter(r))missing.push('matching lid diameter (mm)');if(r.lidPrice<=0)missing.push('lid selling price');if(r.lidCost<=0)missing.push('lid supplier cost');if(!lidOnly&&(!Number.isInteger(r.lidQuantity)||r.lidQuantity<=0))missing.push('lid quantity');}
    else if(lidOnly)missing.push('lid type');
    if(missing.length)issues.push('Item '+(i+1)+' ('+r.raw+'): enter '+missing.join(', ')+'.');
   });
   if(issues.length){error.textContent=issues.join('\n');return;}
   if(!panel.querySelector('[data-quick-reviewed]').checked){error.textContent='Review the details and confirm the checkbox first.';return;}
   const newItems=[];
   for(const r of preview){
    for(const isLid of r.kind==='lid'?[true]:r.lid==='none'?[false]:[false,true]){
     const p=product(r,E.state.products,isLid),it=api.blankItem();
     Object.assign(it,{code:p?.code||'',name:isLid?lidLabel(r):cupLabel(r),description:isLid?lidLabel(r):cupLabel(r),quickOriginalRequest:r.raw,cupDiameter:diameter(r),category:isLid?'Lids':'Printed Cups',qty:isLid?(r.kind==='lid'?r.quantity:r.lidQuantity):r.quantity,unit:'Piece',price:isLid?r.lidPrice:r.price,cost:isLid?r.lidCost:r.cost,quickQuote:true,quickAdditionalLid:isLid&&r.kind==='lid',quickCostReview:!p});
     if(isLid&&r.kind!=='lid'){
      const prior=newItems.find(x=>x.category==='Lids'&&!x.quickAdditionalLid&&x.name===it.name&&x.code===it.code&&x.price===it.price&&x.cost===it.cost);
      if(prior){prior.qty+=it.qty;prior.quickOriginalRequest+='; '+r.raw;}else newItems.push(it);
     }else newItems.push(it);
    }
   }
   if(panel.querySelector('[data-quick-plate]').checked&&!q.items.some(i=>i.quickPlateFee||/screen.*charge|plate.*fee/i.test(i.name||i.description||''))){const it=api.blankItem(),p=E.state.products.find(p=>/screen.*charge|plate.*fee/i.test(p.name));Object.assign(it,{code:p?.code||'',name:'Screen Charge (one-time plate fee)',description:'Screen Charge (one-time plate fee)',qty:1,price:500,cost:p?E.productCostPerPiece(p):0,isService:true,quickPlateFee:true});newItems.push(it);}
   q.items=q.items.filter(i=>i.code||i.name||i.description||N(i.price)||N(i.discount)||N(i.qty)!==1);q.items.push(...newItems);q.quickRequestNotes=Array.from(new Set([...(q.quickRequestNotes||[]),...notes]));q.printedPaymentPolicy=true;api.renderRows();api.changed();updatePolicy();panel.querySelector('[data-quick-preview]').innerHTML='';panel.querySelector('[data-quick-text]').value='';error.textContent='Added '+newItems.length+' quotation lines. Cups and lids are priced separately.';
  };
 }
 panel.querySelector('[data-quick-read]').onclick=()=>{const text=panel.querySelector('[data-quick-text]').value;notes=requestNotes(text);preview=parse(text).map(enrich);draw();};
}
function patch(html){function replace(a,b){if(!html.includes(a))throw Error('Quick quotation integration target missing');html=html.replace(a,b);}
 replace('    if(!isNew){ renderPaymentsSection(container); wirePaymentAddButton(container); }','    if(!isNew){ renderPaymentsSection(container); wirePaymentAddButton(container); }');
 replace('    renderItemRows(container);\n    recalcTotals(container);\n    if(!isNew)', '    renderItemRows(container);\n    recalcTotals(container);\n    window.__quickQuotes.mount(container,q,{blankItem,renderRows:()=>renderItemRows(container),changed:()=>{markEditorDirty();recalcTotals(container);queueQuotationDraft(container,q);}});\n    if(!isNew)');
 replace('      <div class="qb-p-sign"><div>Prepared by</div>', '      ${window.__quickQuotes.policy(q,t.grand)}<div class="qb-p-sign"><div>Prepared by</div>');return html;}
window.__quickQuotes={parse,requestNotes,price,lidPrice,policy,patch,mount,diameter,cupLabel,lidLabel,product};
})();



