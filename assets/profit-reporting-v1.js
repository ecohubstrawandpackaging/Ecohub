(function(){'use strict';
const n=v=>Number.isFinite(Number(v))?Number(v):0,iso=v=>String(v||'').slice(0,10);
const payments=q=>(Array.isArray(q?.payments)?q.payments:[]).filter(p=>n(p?.amount)>0);
function historical(q){return !!q?.historicalSettled&&n(q.historicalSettlementAmount)>0&&!!iso(q.historicalSettlementDate);}
function fulfilled(q){return ['completed','delivered'].includes(String(q?.orderStatus||'').trim().toLowerCase())&&!['cancelled','declined','rejected','expired'].includes(String(q?.quotationStatus||'').toLowerCase());}
function fulfilledDate(q){return String(q?.orderStatus||'').toLowerCase()==='completed'?iso(q.completedDate||q.completedAt||q.deliveredDate):iso(q?.deliveredDate);}
function recognitionDate(q){if(iso(q?.financialRecognitionDate))return iso(q.financialRecognitionDate);const dates=payments(q).map(p=>iso(p.financialReportingDate||p.date||p.createdAt)).concat(historical(q)?[iso(q.historicalSettlementDate)]:[],[fulfilledDate(q)]).filter(Boolean).sort();return dates.at(-1)||iso(q?.date||q?.createdAt);}
function recognized(q,totalsFn,paymentFn){
 if(!q||!fulfilled(q)||['cancelled','declined','rejected','expired'].includes(String(q.quotationStatus||'').toLowerCase()))return false;
 const t=totalsFn(q),p=paymentFn?paymentFn(q):{grand:t.grand,remainingBalance:Math.max(0,n(t.grand)-(q.payments||[]).reduce((s,p)=>s+n(p.amount),0))};
 return n(p.grand)>0&&(payments(q).length>0||historical(q))&&(historical(q)||n(p.remainingBalance)<=.004);
}
function totals(q,totalsFn){const live=totalsFn(q),s=q?.historicalSettled&&q.profitSummary;if(!s||!Number.isFinite(Number(s.netSales))||!Number.isFinite(Number(s.cogs)))return live;const net=n(s.netSales),cogs=n(s.cogs);return {...live,net,cogs,grossProfit:Number.isFinite(Number(s.grossProfit))?n(s.grossProfit):net-cogs,subtotal:net+n(live.discountTotal)};}
function expenses(list,month){return (list||[]).filter(e=>!month||iso(e.date).slice(0,7)===month).reduce((s,e)=>s+n(e.amount),0);}
function salesRows(quotations,totalsFn,paymentFn){
 const rows=[];for(const q of quotations||[]){if(!recognized(q,totalsFn,paymentFn))continue;const t=totals(q,totalsFn),items=Array.isArray(q.items)&&q.items.length?q.items:[{name:'Historical financial summary',qty:0,price:0,cost:0,category:'Historical'}];
 const weights=items.map(it=>Math.max(0,n(it.qty)*n(it.price)-n(it.discount))),costs=items.map(it=>n(it.qty)*n(it.cost)),netSum=weights.reduce((s,x)=>s+x,0),costSum=costs.reduce((s,x)=>s+x,0);let netLeft=n(t.net),costLeft=n(t.cogs),profitLeft=n(t.grossProfit);
 items.forEach((it,i)=>{const last=i===items.length-1,net=last?netLeft:n(t.net)*(netSum?weights[i]/netSum:1/items.length),cogs=last?costLeft:n(t.cogs)*(costSum?costs[i]/costSum:1/items.length),profit=last?profitLeft:net-cogs;netLeft-=net;costLeft-=cogs;profitLeft-=profit;const discount=n(it.discount);rows.push({quotationNo:q.number,date:recognitionDate(q),quotationDate:q.date,customer:q.customer,company:q.company,salesperson:q.salesperson,product:it.name||it.description,category:it.category||'',qty:n(it.qty),price:n(it.price),gross:net+discount,discount,net,cost:n(it.cost),cogs,grossProfit:profit,orderStatus:q.orderStatus,quotationStatus:q.quotationStatus});});
 }return rows.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
}
function audit(q,month,totalsFn,paymentFn,options={}){
 const start=String(options.startPeriod||'2026-12')+'-01',asOf=options.asOf||new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Manila'});
 const cutoff=month?new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10):asOf,end=cutoff<asOf?cutoff:asOf;
 const none={weight:0,currentWeight:0,paidPct:0,date:'',events:[]};if(!q)return none;const live=totalsFn(q);
 if(['cancelled','declined','rejected','expired'].includes(String(q.quotationStatus||'').trim().toLowerCase())||String(q.orderStatus||'').trim().toLowerCase()==='cancelled'||n(live.grand)<=0)return none;
 const legacyDate=recognitionDate(q),legacy=recognized(q,totalsFn,paymentFn)&&(legacyDate<start||historical(q));
 if(legacy){const events=legacyDate<=end?[{date:legacyDate,weight:1}]:[];return{weight:events.filter(e=>!month||e.date.slice(0,7)===month).reduce((s,e)=>s+e.weight,0),currentWeight:events.length?1:0,paidPct:events.length?100:0,date:legacyDate,events};}
 const receipts=payments(q).map(p=>({amount:n(p.amount),date:iso(p.financialReportingDate||p.date||p.createdAt)})).filter(p=>/^\d{4}-\d{2}-\d{2}$/.test(p.date)&&p.date<=end).sort((a,b)=>a.date.localeCompare(b.date));
 const events=[];let paid=0,weight=0;
 for(const receipt of receipts){paid+=receipt.amount;const next=paid*100+.00001>=n(live.grand)*80?1:paid>0?.5:0;if(next>weight){events.push({date:receipt.date<start?start:receipt.date,weight:next-weight});weight=next;}}
 const selected=events.filter(e=>!month||e.date.slice(0,7)===month);
 return{weight:selected.reduce((s,e)=>s+e.weight,0),currentWeight:weight,paidPct:Math.min(100,paid/n(live.grand)*100),date:selected.at(-1)?.date||'',events};
}
function patch(html){
 function replace(a,b){if(!html.includes(a))throw Error('Profit reporting integration target missing');html=html.replace(a,b);}
 replace("  function isRevenueRecognized(q){\n    return !!q && q.orderStatus==='Completed';\n  }", "  function isRevenueRecognized(q){return window.__profitReporting.recognized(q,quotationTotals,quotationPaymentInfo);}");
 const start=html.indexOf('  function computeSalesRows(){'),end=html.indexOf('  function computePendingOrders(){',start);if(start<0||end<start)throw Error('Sales rows target missing');html=html.slice(0,start)+'  function computeSalesRows(){return window.__profitReporting.salesRows(state.quotations,quotationTotals,quotationPaymentInfo);}\n\n'+html.slice(end);
 replace('    const grossProfit = netSales - cogs;', '    const grossProfit = monthSalesRows.reduce((sum,row)=>sum+row.grossProfit,0);');
 replace('    const operatingExpenses = monthExpenses.reduce((s,e)=>s+(Number(e.amount)||0),0);', '    const operatingExpenses = window.__profitReporting.expenses(state.expenses,monthKeyOf(ym));');
 replace("    const completedOrdersCount = state.quotations.filter(q=>isRevenueRecognized(q) && inMonth(q.completedDate||q.date, ym)).length;", "    const completedOrdersCount = state.quotations.filter(q=>isRevenueRecognized(q) && inMonth(window.__profitReporting.recognitionDate(q),ym)).length;\n    const fulfilledUnpaidThisMonth=state.quotations.filter(q=>window.__profitReporting.fulfilled(q)&&!isRevenueRecognized(q)&&inMonth(window.__profitReporting.fulfilledDate(q)||q.date,ym)).length;");
 replace('      confirmedOrders, avgOrderValue, potentialSales, pendingOrdersCount, completedOrdersCount,', '      confirmedOrders, avgOrderValue, potentialSales, pendingOrdersCount, completedOrdersCount, fulfilledUnpaidThisMonth,');
 for(const [old,label]of [['Completed Gross Sales','Recognized Gross Sales'],['Completed Discounts','Recognized Discounts'],['Completed Net Sales','Recognized Net Sales'],['Completed COGS','Recognized COGS'],['Realized Gross Profit','Gross Profit (Before Expenses)'],['Net Income','Net Profit (After Expenses)'],['Receivable Profit — Open Orders','Receivable Profit — Unsettled Orders'],['Completed Orders This Month','Recognized Transactions']])replace("['"+old+"',","['"+label+"',");
 replace("['Confirmed Orders This Month', d.confirmedOrders, false]", "['Fulfilled · Awaiting Payment', d.fulfilledUnpaidThisMonth, false]");
 replace('New quotation counts use the quotation date. Sales, COGS, and realized profit appear only after Order Status becomes Completed and are grouped by completion month. Open-order profit stays under Receivable Profit until completion.', 'Dashboard and Sales Records use the same recognized sales: Delivered/Completed and fully paid. Reporting uses the later of fulfillment or final payment, with audited historical dates preserved. Net profit = gross profit less operating expenses for the selected month.');
 return html;
}
window.__profitReporting={audit,recognized,recognitionDate,fulfilled,fulfilledDate,totals,expenses,salesRows,patch};
})();
