(function(){
'use strict';
const number=v=>Math.max(0,Number(v)||0),cents=v=>Math.round(number(v)*100),peso=v=>'₱'+number(v).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
function init(q){q.discountVersion=1;q.overallDiscountMode=q.overallDiscountMode==='percent'?'percent':'amount';q.overallDiscountValue=number(q.overallDiscountValue);for(const it of q.items||[]){if(!it.lineDiscountMode){it.lineDiscountMode='amount';it.lineDiscountValue=number(it.discount);} }apply(q);}
function apply(q){
 if(!q||(!q.discountVersion&&!(q.items||[]).some(it=>it.lineDiscountMode)))return;
 const items=q.items||[],balances=[];let total=0;
 for(const it of items){const gross=cents(number(it.qty)*number(it.price));if(!it.lineDiscountMode){it.lineDiscountMode='amount';it.lineDiscountValue=number(it.discount);}const own=Math.min(gross,it.lineDiscountMode==='percent'?Math.round(gross*Math.min(100,number(it.lineDiscountValue))/100):cents(it.lineDiscountValue));it.lineDiscountAmount=own/100;balances.push(gross-own);total+=gross-own;}
 const target=Math.min(total,q.overallDiscountMode==='percent'?Math.round(total*Math.min(100,number(q.overallDiscountValue))/100):cents(q.overallDiscountValue)),alloc=balances.map(v=>total?Math.floor(target*v/total):0);let left=target-alloc.reduce((s,v)=>s+v,0);
 for(let i=0;left>0&&i<alloc.length;i++)if(alloc[i]<balances[i]){alloc[i]++;left--;}
 items.forEach((it,i)=>{it.overallDiscountShare=alloc[i]/100;it.discount=(cents(it.lineDiscountAmount)+alloc[i])/100;});q.overallDiscountAmount=target/100;
}
function label(it){return peso(it.discount)+(it.lineDiscountMode==='percent'?' ('+Math.min(100,number(it.lineDiscountValue))+'% line)':'')+(it.overallDiscountShare?' incl. overall share '+peso(it.overallDiscountShare):'');}
function patch(html){
 function replace(old,value){if(!html.includes(old))throw Error('Quotation discount patch target not found.');html=html.replace(old,value);}
 replace('function quotationTotals(q){','function quotationTotals(q){ window.__quotationDiscounts.apply(q);');
 replace('function renderEditor(container){\n    const q = current;','function renderEditor(container){\n    const q = current; window.__quotationDiscounts.init(q);');
 replace('<td><input class="c-discount" type="number" min="0" step="0.01" value="${it.discount}"></td>',`<td><select class="c-discount-mode" aria-label="Line discount type"><option value="amount" \${it.lineDiscountMode!=='percent'?'selected':''}>₱ Amount</option><option value="percent" \${it.lineDiscountMode==='percent'?'selected':''}>% Percent</option></select><input class="c-discount" aria-label="Line discount value" type="number" min="0" \${it.lineDiscountMode==='percent'?'max="100"':''} step="0.01" value="\${it.lineDiscountValue??it.discount}"><small class="c-discount-applied"></small></td>`);
 replace("tr.querySelector('.c-discount').addEventListener('input', e=>{ item.discount=parseFloat(e.target.value)||0; markEditorDirty(); rowAmount(tr,item); recalcTotals(container); });",`tr.querySelector('.c-discount').addEventListener('input', e=>{item.lineDiscountValue=Math.max(0,parseFloat(e.target.value)||0);if(item.lineDiscountMode==='percent'&&item.lineDiscountValue>100){item.lineDiscountValue=100;e.target.value=100;}markEditorDirty();recalcTotals(container);queueQuotationDraft(container,current);});
 tr.querySelector('.c-discount-mode').addEventListener('change',e=>{item.lineDiscountMode=e.target.value;item.lineDiscountValue=0;tr.querySelector('.c-discount').value=0;if(e.target.value==='percent')tr.querySelector('.c-discount').max=100;else tr.querySelector('.c-discount').removeAttribute('max');markEditorDirty();recalcTotals(container);queueQuotationDraft(container,current);});`);
 replace('<span>Discount Total</span>',`<span>Total Discount (line + overall)</span>`);
 replace('<div style="display:flex;justify-content:space-between;padding:5px 0;color:var(--ink-soft);"><span>Subtotal</span>',`<div class="field"><label>Overall Discount (after line discounts, before VAT)</label><select id="q-discount-mode"><option value="amount" \${q.overallDiscountMode!=='percent'?'selected':''}>₱ Amount</option><option value="percent" \${q.overallDiscountMode==='percent'?'selected':''}>% Percent</option></select><input id="q-discount-value" type="number" min="0" step="0.01" value="\${q.overallDiscountValue||0}"><small id="q-discount-applied"></small></div><div style="display:flex;justify-content:space-between;padding:5px 0;color:var(--ink-soft);"><span>Subtotal</span>`);
 replace("E.qs('#f-vat-enabled', container).addEventListener",`E.qs('#q-discount-mode',container).addEventListener('change',e=>{q.overallDiscountMode=e.target.value;q.overallDiscountValue=0;container.querySelector('#q-discount-value').value=0;markEditorDirty();recalcTotals(container);queueQuotationDraft(container,q);});
 E.qs('#q-discount-value',container).addEventListener('input',e=>{q.overallDiscountValue=Math.max(0,parseFloat(e.target.value)||0);if(q.overallDiscountMode==='percent'&&q.overallDiscountValue>100){q.overallDiscountValue=100;e.target.value=100;}markEditorDirty();recalcTotals(container);queueQuotationDraft(container,q);});
 E.qs('#f-vat-enabled', container).addEventListener`);
 replace('const t = E.quotationTotals(current);',`const t = E.quotationTotals(current);
 for(const tr of container.querySelectorAll('#q-items-body tr[data-id]')){const it=current.items.find(x=>x.id===tr.dataset.id);if(it){rowAmount(tr,it);const info=tr.querySelector('.c-discount-applied');if(info)info.textContent='Applied '+peso(it.discount);}}
 const applied=container.querySelector('#q-discount-applied');if(applied)applied.textContent='Overall applied: '+peso(current.overallDiscountAmount||0);
 const value=container.querySelector('#q-discount-value');if(value){if(current.overallDiscountMode==='percent')value.max=100;else value.removeAttribute('max');}`);
 replace('${peso(it.discount)}</td>','${window.__quotationDiscounts.label(it)}</td>');
 replace("<tr><td>Discount Total</td><td style=\"text-align:right\">-${peso(t.discountTotal)}</td></tr>","<tr><td>Discount Total</td><td style=\"text-align:right\">-${peso(t.discountTotal)}</td></tr>${q.overallDiscountAmount>0 ? `<tr><td>Overall discount ${q.overallDiscountMode==='percent'?Math.min(100,Number(q.overallDiscountValue)||0)+'%':''} (included above)</td><td style=\"text-align:right\">${peso(q.overallDiscountAmount)}</td></tr>` : ''}");
 return html;
}
window.__quotationDiscounts={init,apply,label,patch};
})();
