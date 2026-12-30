(function(){
'use strict';
const URL='https://fyvogvjvivxpqztbaoct.supabase.co',KEY='sb_publishable_gnvNDN1co5qB7tBBevXziQ_pbAoBc87';
const sb=window.supabase.createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=id=>document.getElementById(id),n=v=>Number(v)||0;
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>'₱'+n(v).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
const setMoney=(id,v)=>{$(id).textContent=money(v)};
const DEFAULT_LANCE_LIABILITY={id:'lance_founder_payable',creditor:'Lance',openingAmount:29000,originPeriod:'2026-07',repaymentStartPeriod:'2026-08'};
const DEFAULT_VEHICLE_LIABILITY={id:'company_vehicle_payable',creditor:'Vehicle Financing',description:'Company vehicle purchase',openingAmount:75000,monthlyRepayment:3000,originPeriod:'2026-10',repaymentStartPeriod:'2026-11',allocationKey:'vehicle_payable',status:'Active'};
let quotes=[],expenses=[],ownerSalary=[],payouts=[],ledger=[],ownerPolicy={},settings={},liability={...DEFAULT_LANCE_LIABILITY},vehicleLiability={...DEFAULT_VEHICLE_LIABILITY},selectedMonth='',current=null,currentRecipient=null;
const RECIPIENTS=[
  {key:'xander',name:'Xander',formula:'25% of positive adjusted profit on Xander transactions'},
  {key:'marketing',name:'Marketing',formula:'10% of distributable company profit'},
  {key:'payables',name:'Lance Payable Repayment',formula:'10% reserve; repayment capped at outstanding debt'},
  {key:'rence',name:'Rence',formula:'35% of owners’ net profit, less Marky salary'},
  {key:'lance',name:'Lance',formula:'65% of owners’ net profit'},
  {key:'marky_owner',name:'Marcky — charged to Rence',formula:'Payment from Rence’s reserved share; not a company expense'}
];
function show(id){['auth','denied','app'].forEach(x=>$(x).classList.add('hidden'));$(id).classList.remove('hidden')}
function client(q){return String(q.company||q.customer||q.clientName||'Unassigned Client').trim()||'Unassigned Client'}
function salesperson(q){return String(q.salesperson||q.salesPerson||q.salesPersonName||q.agent||'—').trim()||'—'}
function orderStatus(q){return String(q&&q.orderStatus||'').trim().toLowerCase()}
function positivePayments(q){return(q&&q.payments||[]).filter(p=>n(p&&p.amount)>0)}
function paymentDate(p){return String(p&&p.financialReportingDate||p&&p.date||p&&p.createdAt||'').slice(0,10)}
function historicalSettled(q){return !!(q&&q.historicalSettled)&&n(q&&q.historicalSettlementAmount)>0&&!!String(q&&q.historicalSettlementDate||'').slice(0,10)}
const shared=window.__profitReporting;
if(!shared)throw Error('Shared profit reporting rules did not load. Refresh this page.');
function rawTotals(q){let subtotal=0,discount=0,cogs=0;for(const it of(q.items||[])){const qty=n(it.qty);subtotal+=qty*n(it.price);discount+=n(it.discount);cogs+=qty*n(it.cost)}const net=Math.max(0,subtotal-discount),vat=q.vatEnabled?net*n(q.vatRate)/100:0;return{subtotal,discountTotal:discount,net,cogs,grossProfit:net-cogs,grand:net+vat};}
function fulfillment(q){return shared.fulfilled(q)}
function paymentTotals(q){const t=rawTotals(q),paid=Math.max(positivePayments(q).reduce((sum,p)=>sum+n(p.amount),0),historicalSettled(q)?n(q.historicalSettlementAmount):0);return{grand:t.grand,paid,balance:Math.max(0,t.grand-paid),remainingBalance:Math.max(0,t.grand-paid)}}
function completed(q){return shared.recognized(q,rawTotals,paymentTotals)}
function completedDate(q){return shared.recognitionDate(q)}
function monthOf(q){return completedDate(q).slice(0,7)}
function totals(q){const t=shared.totals(q,rawTotals);return{net:t.net,cogs:t.cogs,profit:t.grossProfit}}
function expenseDate(x){return String(x.date||x.createdAt||'').slice(0,10)}
function expenseMonth(x){return expenseDate(x).slice(0,7)}
function today(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
function nowTime(){const d=new Date();return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`}
function uid(prefix){if(globalThis.crypto?.randomUUID)return prefix+globalThis.crypto.randomUUID().replaceAll('-','');return prefix+Date.now().toString(36)+Math.random().toString(36).slice(2)}
function monthName(m){return m==='ALL'?'All Time':new Date(m+'-01T00:00:00').toLocaleDateString('en-PH',{month:'long',year:'numeric'})}
function expenseScope(x){return x&&x.allocationScope==='transaction_related'?'transaction_related':'company_general'}
function expenseQuoteKey(x){if(expenseScope(x)!=='transaction_related')return'';return String(x.relatedQuotationId||x.relatedQuotationNumber||'').trim()}
function quoteKey(q){return String(q&&q.id||q&&q.number||'').trim()}
function relatedQuoteLabel(x){return String(x.relatedQuotationNumber||x.relatedQuotationId||'').trim()}
function vehicleRepayments(beforePeriod=''){return payouts.filter(x=>x.beneficiaryKey==='vehicle_payable'&&String(x.period||'')>=String(vehicleLiability.repaymentStartPeriod||'2026-11')&&(!beforePeriod||String(x.period||'')<beforePeriod)).reduce((s,x)=>s+n(x.amount),0)}
function vehicleRemaining(beforePeriod=''){return Math.max(0,n(vehicleLiability.openingAmount||75000)-vehicleRepayments(beforePeriod))}
function vehicleMonthlyTarget(period){if(period>='2026-11')return 0;if(!period||period==='ALL'||period<String(vehicleLiability.repaymentStartPeriod||'2026-11'))return 0;return Math.min(n(vehicleLiability.monthlyRepayment||3000),vehicleRemaining(period))}
function renceSalaryFor(period){
  if(period==='ALL'){
    const months=[...new Set(quotes.filter(completed).map(monthOf).concat(ownerSalary.map(expenseMonth)))];
    return months.reduce((sum,month)=>sum+renceSalaryFor(month),0);
  }
  if(period<'2026-11')return 0;
  const recorded=ownerSalary.filter(x=>expenseMonth(x)===period).reduce((sum,x)=>sum+n(x.amount),0);
  return window.__ownerSettlement.salary(period,recorded,ownerPolicy);
}
function ownerSplit(period){
 const changed=period>=String(ownerPolicy.ownerSplitStartPeriod||'2026-12');
 const lance=changed?n(ownerPolicy.lanceOwnerPct||65)/100:.5,rence=changed?n(ownerPolicy.renceOwnerPct||35)/100:.5;
 if(Math.abs(lance+rence-1)>.000001)throw Error('Owner shares must total 100%.');
 return{lance,rence,changed};
}
function periodData(){
  const needle=$('search').value.trim().toLowerCase();
  const audited=quotes.map(q=>({q,audit:shared.audit(q,selectedMonth==='ALL'?'':selectedMonth,rawTotals,paymentTotals,{asOf:today(),startPeriod:ownerPolicy.auditPaymentRuleStartPeriod||'2026-12'})})).filter(x=>x.audit.weight>0);
  const qrows=audited.map(x=>x.q);
  const erows=expenses.filter(x=>n(x.amount)>0).filter(x=>selectedMonth==='ALL'||expenseMonth(x)===selectedMonth).sort((a,b)=>expenseDate(b).localeCompare(expenseDate(a)));
  const base=audited.map(({q,audit})=>{const full=totals(q);return{q,audit,fullProfit:full.profit,t:{...full,profit:full.profit*audit.weight},isXander:salesperson(q).toLowerCase()==='xander'};});
  const relatedByQuote=new Map(),knownKeys=new Set(base.flatMap(x=>[quoteKey(x.q),String(x.q.number||'').trim()].filter(Boolean)));
  erows.forEach(x=>{const key=expenseQuoteKey(x);if(key)relatedByQuote.set(key,(relatedByQuote.get(key)||0)+n(x.amount))});
  const gross=base.reduce((s,x)=>s+x.t.profit,0),expenseTotal=shared.expenses(expenses,selectedMonth==='ALL'?'':selectedMonth);
  const models=base.map(x=>{const idKey=quoteKey(x.q),numberKey=String(x.q.number||'').trim(),linkedExpense=(relatedByQuote.get(idKey)||0)+(numberKey&&numberKey!==idKey?(relatedByQuote.get(numberKey)||0):0),adjusted=x.t.profit-linkedExpense,commission=x.isXander?Math.max(0,adjusted)*.25:0;return{...x,allocatedExpense:linkedExpense,adjusted,commission,afterXander:adjusted-commission}});
  const unassignedRelated=erows.filter(x=>expenseScope(x)==='transaction_related'&&!knownKeys.has(expenseQuoteKey(x))).reduce((s,x)=>s+n(x.amount),0);
  const afterExpenses=gross-expenseTotal,xander=models.reduce((s,x)=>s+x.commission,0),afterXanderPool=Math.max(0,afterExpenses-xander),vehiclePayable=vehicleMonthlyTarget(selectedMonth),distributable=Math.max(0,afterXanderPool-vehiclePayable);
  const split=ownerSplit(selectedMonth),poolCents=Math.round(distributable*100);
  let marketingReserve=split.changed?Math.round(poolCents*.10)/100:distributable*.10,payableReserve=split.changed?Math.round(poolCents*.10)/100:distributable*.10,ownersPool=split.changed?(poolCents-Math.round(marketingReserve*100)-Math.round(payableReserve*100))/100:distributable*.8;
  let lanceShare=split.changed?Math.round(ownersPool*100*split.lance)/100:ownersPool*split.lance,renceGross=split.changed?Math.round((ownersPool-lanceShare)*100)/100:ownersPool*split.rence,renceSalary=renceSalaryFor(selectedMonth);
  if(selectedMonth==='ALL'){
    const prior=selectedMonth,periods=[...new Set(audited.flatMap(x=>x.audit.events.map(e=>e.date.slice(0,7))).concat(erows.map(expenseMonth)))];renceGross=0;lanceShare=0;marketingReserve=0;payableReserve=0;
    try{for(const period of periods){selectedMonth=period;const d=auditedView(periodData());renceGross+=d.renceGross??d.targets.rence;lanceShare+=d.targets.lance;marketingReserve+=d.targets.marketing;payableReserve+=d.targets.payables;}}finally{selectedMonth=prior;}
    ownersPool=renceGross+lanceShare;
  }
  const targets={xander,vehicle_payable:vehiclePayable,marketing:marketingReserve,payables:payableReserve,rence:Math.max(0,renceGross-renceSalary),lance:lanceShare,marky_owner:renceSalary};
  const shown=models.filter(x=>!needle||client(x.q).toLowerCase().includes(needle)||String(x.q.number||'').toLowerCase().includes(needle)||salesperson(x.q).toLowerCase().includes(needle)).sort((a,b)=>(b.audit.date||'').localeCompare(a.audit.date||''));
  return{ownersPool,marketingReserve,payableReserve,renceGross,renceSalary,renceSalaryShortfall:Math.max(0,renceSalary-renceGross),models:shown,allModels:models,periodTransactionCount:models.length,expenses:erows,gross,expenseTotal,afterExpenses,xander,afterXanderPool,vehiclePayable,distributable,targets,unassignedRelated};
}
function payoutPeriodRows(){return payouts.filter(x=>selectedMonth==='ALL'||x.period===selectedMonth)}
function legacyMarckyPayments(){
 const linked=new Set(payouts.filter(x=>x.beneficiaryKey==='marky_owner').map(x=>x.ledgerEntryId).filter(Boolean));
 return ownerSalary.filter(x=>['rence','renz'].includes(String(x.owner||'Rence').toLowerCase())&&!linked.has(x.ledgerEntryId));
}
function paidFor(key){
 const paid=payoutPeriodRows().filter(x=>x.beneficiaryKey===key).reduce((sum,x)=>sum+n(x.amount),0);
 return key==='marky_owner'?paid+legacyMarckyPayments().filter(x=>selectedMonth==='ALL'||expenseMonth(x)===selectedMonth).reduce((sum,x)=>sum+n(x.amount),0):paid;
}
function liabilityRepayments(beforePeriod=''){return payouts.filter(x=>x.beneficiaryKey==='payables'&&String(x.period||'')>=String(liability.repaymentStartPeriod||'2026-08')&&(!beforePeriod||String(x.period||'')<beforePeriod)).reduce((s,x)=>s+n(x.amount),0)}
function liabilityRemaining(beforePeriod=''){return Math.max(0,n(liability.openingAmount||29000)-liabilityRepayments(beforePeriod))}
function latestCalculationSnapshot(){return payoutPeriodRows().filter(x=>x&&x.calculationSnapshot&&x.createdAt).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))[0]||null}
function auditedView(data){
  if(selectedMonth>='2026-11')return {...data,audited:false};
  const payout=latestCalculationSnapshot();if(!payout||selectedMonth==='ALL')return{...data,audited:false};
  const snap=payout.calculationSnapshot||{},distributable=n(snap.profitAfterVehicle??snap.profitAfterXander),vehiclePayable=n(snap.vehiclePayable),xander=n(snap.xanderCommission);
  return{...data,ownersPool:distributable*.8,renceGross:distributable*.4,renceSalary:0,renceSalaryShortfall:0,audited:true,auditPayout:payout,gross:n(snap.grossProfit),expenseTotal:n(snap.expenses),afterExpenses:n(snap.profitAfterExpenses),xander,afterXanderPool:n(snap.profitAfterXander),vehiclePayable,distributable,targets:{xander,vehicle_payable:vehiclePayable,marketing:distributable*.10,payables:distributable*.10,rence:distributable*.40,lance:distributable*.40,marky_owner:0}};
}
function adjustmentDate(q){return String(q?.reportingCorrection?.correctedAt||q?.lastUpdated||q?.updatedAt||q?.completedDate||q?.deliveredDate||'').slice(0,10)}
function reconciliationRows(){
  const payout=latestCalculationSnapshot();if(!payout||selectedMonth==='ALL')return null;
  const snap=payout.calculationSnapshot||{},cutoff=String(payout.createdAt||payout.date||'').slice(0,10),all=current.allModels||current.models||[];
  const late=all.filter(x=>adjustmentDate(x.q)>cutoff).sort((a,b)=>adjustmentDate(a.q).localeCompare(adjustmentDate(b.q)));
  const lateProfit=late.reduce((s,x)=>s+x.t.profit,0),baseGross=n(snap.grossProfit),baseExpenses=n(snap.expenses),baseXander=n(snap.xanderCommission),baseDistributable=n(snap.profitAfterVehicle??snap.profitAfterXander);
  const profitCorrection=current.gross-baseGross-lateProfit,expenseCorrection=baseExpenses-current.expenseTotal,xanderCorrection=baseXander-current.xander;
  const delta=current.distributable-baseDistributable;
  return{payout,cutoff,late,lateProfit,baseGross,baseExpenses,baseXander,baseDistributable,profitCorrection,expenseCorrection,xanderCorrection,delta};
}
function renderReconciliation(){
  const r=selectedMonth>='2026-11'?null:reconciliationRows(),section=$('reconciliationSection');if(!section)return;if(!r){section.classList.add('hidden');return}section.classList.remove('hidden');
  setMoney('reconBaseline',r.baseDistributable);setMoney('reconCurrent',current.distributable);setMoney('reconChange',r.delta);$('reconChange').className=r.delta>.004?'loss':'';
  $('reconCutoff').textContent=`Original distribution snapshot: ${r.cutoff||'—'} · ${money(r.baseDistributable)} distributable profit`;
  const detail=r.late.map(x=>({date:adjustmentDate(x.q),reference:x.q.number||'—',client:client(x.q),amount:x.t.profit,reason:'Quotation recognized or corrected after the original August distribution'}));
  if(Math.abs(r.profitCorrection)>.004)detail.push({date:'—',reference:'Cost snapshot',client:'Historical costing',amount:r.profitCorrection,reason:'Frozen completed-order profit versus later live item costing'});
  if(Math.abs(r.expenseCorrection)>.004)detail.push({date:'—',reference:'Expenses',client:'August expenses',amount:r.expenseCorrection,reason:r.expenseCorrection>0?'Recorded August expenses are lower than the original snapshot':'Recorded August expenses increased after the original snapshot'});
  if(Math.abs(r.xanderCorrection)>.004)detail.push({date:'—',reference:'Xander',client:'Commission adjustment',amount:r.xanderCorrection,reason:'Change in Xander commission reduces or increases the distributable balance'});
  $('reconRows').innerHTML=detail.length?detail.map(x=>`<tr class="pending-row"><td>${esc(x.date)}</td><td><b>${esc(x.reference)}</b></td><td>${esc(x.client)}</td><td class="num ${x.amount<0?'gain':'loss'}"><b>${x.amount<0?'−':'+'}${money(Math.abs(x.amount))}</b></td><td>${esc(x.reason)}</td></tr>`).join(''):'<tr><td colspan="5"><div class="empty">No changes after the original distribution snapshot.</div></td></tr>';
  const baseTargets={xander:r.baseXander,rence:r.baseDistributable*.4,lance:r.baseDistributable*.4,marketing:r.baseDistributable*.1,payables:r.baseDistributable*.1};
  $('reconAllocationRows').innerHTML=RECIPIENTS.map(x=>{const currentTarget=current.targets[x.key]||0,originalTarget=baseTargets[x.key]||0,change=currentTarget-originalTarget,paid=paidFor(x.key),pending=Math.max(0,currentTarget-paid);return `<tr class="${pending>.004?'pending-row':''}"><td><b>${esc(x.name)}</b></td><td class="num">${money(originalTarget)}</td><td class="num">${money(currentTarget)}</td><td class="num ${change>.004?'loss':''}">${change>=0?'+':'−'}${money(Math.abs(change))}</td><td class="num">${money(paid)}</td><td class="num ${pending>.004?'loss':''}"><b>${money(pending)}</b></td><td><span class="pill ${pending>.004?'bad':'good'}">${pending>.004?'Pending review':'Settled'}</span></td></tr>`}).join('');
}
function render(){
  current=periodData();
  if(selectedMonth!=='ALL')current.targets.payables=Math.min(current.targets.payables,liabilityRemaining(selectedMonth));
  const view=auditedView(current);current.auditView=view;
  const split=ownerSplit(selectedMonth);$('renceShareLabel').textContent=selectedMonth==='ALL'?'Rence Gross · All Periods':`Rence Gross · ${Math.round(split.rence*100)}% of Owners’ Net`;$('lanceShareLabel').textContent=selectedMonth==='ALL'?'Lance · All Periods':`Lance · ${Math.round(split.lance*100)}% of Owners’ Net`;setMoney('kOwnersPool',view.ownersPool??view.distributable*.8);
  setMoney('kRenceGross',view.renceGross??view.targets.rence);setMoney('kRenceSalary',view.renceSalary||0);setMoney('kRenceShortfall',view.renceSalaryShortfall||0);
  setMoney('kGross',view.gross);setMoney('kExpenses',view.expenseTotal);setMoney('kAfterExpenses',view.afterExpenses);setMoney('kXander',view.xander);setMoney('kVehiclePayable',view.targets.vehicle_payable);setMoney('kVehicleRemaining',vehicleRemaining());setMoney('kDistributable',view.distributable);setMoney('kRence',view.targets.rence);setMoney('kLance',view.targets.lance);setMoney('kMarketing',view.targets.marketing);setMoney('kPayables',view.targets.payables);setMoney('kPayableRemaining',liabilityRemaining());setMoney('kLanceDebtTotal',liabilityRemaining());
  $('periodLabel').textContent=monthName(selectedMonth)+(view.audited?' · Audited payout snapshot':'');$('count').textContent=current.models.length+' transaction'+(current.models.length===1?'':'s');$('expenseCount').textContent=current.expenses.length+' expense'+(current.expenses.length===1?'':'s');
  $('payoutRows').innerHTML=RECIPIENTS.map(r=>{const target=view.targets[r.key]||0,paid=paidFor(r.key),remaining=Math.max(0,target-paid),done=remaining<.005&&target>0,disabled=selectedMonth==='ALL'||remaining<.005;return `<tr class="${remaining>.004?'pending-row':''}"><td><b>${esc(r.name)}</b></td><td>${esc(selectedMonth==='ALL'&&['rence','lance'].includes(r.key)?'Owner share across reporting periods':r.key==='rence'?`${Math.round(split.rence*100)}% of owners’ net profit, less Marky salary`:r.key==='lance'?`${Math.round(split.lance*100)}% of owners’ net profit`:r.formula)}</td><td class="num"><b>${money(target)}</b></td><td class="num">${money(paid)}</td><td class="num ${remaining>.004?'loss':''}"><b>${money(remaining)}</b></td><td><span class="pill ${done?'good':target>0?'bad':'neutral'}">${done?'Fully Distributed':target>0?'Pending review':'No Allocation'}</span></td><td><button class="btn ${disabled?'':'dark'}" data-pay="${r.key}" ${disabled?'disabled':''}>${r.key==='marky_owner'?'Record Marcky Payment':'Distribute'}</button></td></tr>`}).join('');
  renderReconciliation();renderLancePosition();
  $('expenseRows').innerHTML=current.expenses.length?current.expenses.map(x=>`<tr><td>${esc(expenseDate(x)||'—')}</td><td><b>${esc(x.category||'Expense')}</b></td><td>${esc(x.description||x.payee||'—')}</td><td>${expenseScope(x)==='transaction_related'?'<span class="pill warn">Related</span>':'<span class="pill neutral">General Company</span>'}</td><td>${esc(relatedQuoteLabel(x)||'—')}</td><td>${esc(x.account||'—')}</td><td>${esc(x.method||'—')}</td><td class="num"><b>${money(x.amount)}</b></td></tr>`).join(''):'<tr><td colspan="8"><div class="empty">No recorded expenses for this period.</div></td></tr>';
  $('rows').innerHTML=current.models.length?current.models.map(x=>`<tr><td>${esc(x.audit.date||'—')}</td><td><b>${esc(x.q.number||'—')}</b></td><td><b>${esc(client(x.q))}</b></td><td>${esc(salesperson(x.q))}${x.isXander?' <span class="pill warn">25%</span>':''}</td><td class="num">${money(x.t.net)}</td><td class="num">${money(x.t.cogs)}</td><td class="num">${x.audit.paidPct.toFixed(2)}%</td><td class="num">${money(x.fullProfit)}</td><td class="num">${Math.round(x.audit.weight*100)}%</td><td class="num ${x.t.profit<0?'loss':''}">${money(x.t.profit)}</td><td class="num">${money(x.allocatedExpense)}</td><td class="num ${x.adjusted<0?'loss':''}"><b>${money(x.adjusted)}</b></td><td class="num">${money(x.commission)}</td><td class="num ${x.afterXander<0?'loss':''}">${money(x.afterXander)}</td></tr>`).join(''):'<tr><td colspan="14"><div class="empty">No paid-profit transactions for this period.</div></td></tr>';
  const legacy=legacyMarckyPayments().filter(x=>selectedMonth==='ALL'||expenseMonth(x)===selectedMonth).map(x=>({...x,period:expenseMonth(x),beneficiaryKey:'marky_owner',beneficiaryName:'Marcky — charged to Rence (previously recorded)',remarks:x.description||x.reason||'Owner distribution',legacyOwnerSalary:true}));
  const hist=payoutPeriodRows().concat(legacy).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
  $('historyRows').innerHTML=hist.length?hist.map(x=>`<tr><td>${esc(x.date||'—')}</td><td>${esc(monthName(x.period||'ALL'))}</td><td><b>${esc(x.beneficiaryKey==='payables'?'Lance Payable Repayment':x.beneficiaryKey==='vehicle_payable'?'Company Vehicle Payable':(x.beneficiaryName||x.beneficiaryKey||'—'))}</b></td><td>${esc(x.account||'—')}</td><td>${esc(x.referenceNumber||'—')}</td><td class="num"><b>${money(x.amount)}</b></td><td>${esc(x.remarks||'—')}</td></tr>`).join(''):'<tr><td colspan="7"><div class="empty">No confirmed payouts for this period.</div></td></tr>';
}
function lancePosition(){
 const period=selectedMonth,start=String(ownerPolicy.settlementStartPeriod||'2026-12');
 if(period==='ALL'||period<start||period>today().slice(0,7))return null;
 const end=period===today().slice(0,7)?today():window.__ownerSettlement.monthEnd(period);
 const view=auditedView(periodData()),payableTarget=Math.min(view.targets.payables||0,liabilityRemaining(period));
 const payablePaid=payouts.filter(p=>p.beneficiaryKey==='payables'&&p.period===period&&String(p.date||'')<=end).reduce((sum,p)=>sum+n(p.amount),0);
 const debtDue=Math.max(0,payableTarget-payablePaid);
 return{...window.__ownerSettlement.position({profitTargets:[{period,target:view.targets.lance||0}],payouts,ledger,settings,policy:ownerPolicy,debtRemaining:debtDue,period,end}),period};
}
function renderLancePosition(){
 const box=$('lancePosition');if(!box)return;const x=lancePosition();if(!x){box.classList.add('hidden');box.innerHTML='';return;}box.classList.remove('hidden');
 const row=(label,amount,strong=false)=>`<tr><td>${strong?'<b>':''}${esc(label)}${strong?'</b>':''}</td><td class="num"><b>${money(amount)}</b></td></tr>`;
 box.innerHTML=`<div class="head"><div><h2>Lance — ${esc(monthName(x.period))} Breakdown</h2><div class="mini">Selected month only · no prior-month profit or payout adjustments</div></div></div><div class="wrap"><table style="min-width:500px"><tbody>`+
 row('Net profit still due — '+monthName(x.period),x.profitRemaining)+row('Payable repayment due this month',x.debtRemaining)+row('Total to receive',x.owed,true)+row('Less: current Partner - Balance',x.held)+row('Remaining to send',x.toSend,true)+(x.toReturn>.004?row('Excess company cash held',x.toReturn):'')+'</tbody></table></div>';
}
function months(){const prior=selectedMonth,currentMonth=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Manila'}).slice(0,7),actual=[...new Set([...quotes.filter(completed).map(monthOf),...quotes.flatMap(q=>positivePayments(q).map(p=>paymentDate(p).slice(0,7))),String(ownerPolicy.auditPaymentRuleStartPeriod||'2026-12'),...expenses.map(expenseMonth)].filter(Boolean))].sort().reverse(),all=[...new Set([...actual,String(vehicleLiability.repaymentStartPeriod||'2026-11')].filter(Boolean))].sort().reverse(),defaultMonth=actual.find(m=>m<=currentMonth)||actual[0]||currentMonth;$('month').innerHTML=all.map(m=>`<option value="${esc(m)}">${esc(monthName(m))}${m>currentMonth?' · payable schedule':''}</option>`).join('')+'<option value="ALL">All Time · analysis only</option>';selectedMonth=prior&&(prior==='ALL'||actual.includes(prior))?prior:defaultMonth;$('month').value=selectedMonth}
function openPayout(key){
  const r=RECIPIENTS.find(x=>x.key===key);if(!r||selectedMonth==='ALL')return;
  const target=(current.auditView?.targets||current.targets)[key]||0,paid=paidFor(key),remaining=Math.max(0,target-paid);if(remaining<.005)return;
  currentRecipient={...r,target,paid,remaining};
  const isLancePayable=key==='payables',isVehicle=key==='vehicle_payable',isMarcky=key==='marky_owner';
  $('payoutTitle').textContent=isMarcky?'Record Marcky Payment — charged to Rence':isVehicle?'Pay Company Vehicle':isLancePayable?'Apply 10% to Lance Payable':'Distribute to '+r.name;
  $('payoutSummary').textContent=`${monthName(selectedMonth)} · Target ${money(target)} · Already paid ${money(paid)} · Remaining ${money(remaining)}${isLancePayable?` · Lance payable balance: ${money(liabilityRemaining())}`:isVehicle?` · Vehicle payable balance: ${money(vehicleRemaining())}`:''}`;
  $('payDate').value=today();$('payAmount').value=remaining.toFixed(2);
  const accounts=[...new Set([...(settings.cashAccounts||['Cash on Hand']),...ledger.map(e=>e.account).filter(Boolean)])];$('payAccount').innerHTML=accounts.map(x=>`<option>${esc(x)}</option>`).join('');
  if(isLancePayable||key==='lance'){const held=window.__ownerSettlement.accountPosition(ledger,settings,ownerPolicy.lanceAccounts||[],today()).find(a=>a.balance>0&&accounts.includes(a.account));if(held)$('payAccount').value=held.account;}
  $('payReference').value='';
  $('payRemarks').value=isMarcky?`${monthName(selectedMonth)} Marcky payment — deducted from Rence’s share; not a company expense`:isLancePayable?`${monthName(selectedMonth)} 10% allocation — repayment of company payable to Lance`:isVehicle?`${monthName(selectedMonth)} fixed ₱3,000 company vehicle repayment`:`${monthName(selectedMonth)} profit distribution — ${r.name}`;
  $('payoutModal').classList.remove('hidden')
}
function closePayout(){currentRecipient=null;$('payoutModal').classList.add('hidden')}
async function confirmPayout(){
  if(!currentRecipient||selectedMonth==='ALL'||$('payoutConfirm').disabled)return;const amount=n($('payAmount').value),account=$('payAccount').value,date=$('payDate').value;
  if(!date)return alert('Choose the payment date.');if(!account)return alert('Choose the source Finance account.');if(amount<=0)return alert('Enter a valid amount.');if(amount>currentRecipient.remaining+.005)return alert('Amount cannot exceed the remaining allocation.');
  const details=JSON.stringify([selectedMonth,currentRecipient.key,amount,account,date,$('payReference').value.trim(),$('payRemarks').value.trim()]);
  if(currentRecipient.submission&&currentRecipient.submission.details!==details)return alert('The previous save is unconfirmed. Keep the same payment details and retry, or refresh to check Payout History before starting a different payment.');
  const b=$('payoutConfirm');b.disabled=true;b.textContent='Recording…';const submission=currentRecipient.submission||(currentRecipient.submission={createdAt:new Date().toISOString(),id:uid('pp'),ledgerId:uid('clpd'),details}),{createdAt,id,ledgerId}=submission,reference=$('payReference').value.trim(),remarks=$('payRemarks').value.trim();
  const isLancePayable=currentRecipient.key==='payables',isVehicle=currentRecipient.key==='vehicle_payable',isLiability=isLancePayable||isVehicle,liabilityKey=isLancePayable?'lance_founder_payable':isVehicle?'company_vehicle_payable':'',settlementMethod=(ownerPolicy.lanceAccounts||[]).includes(account)||account.startsWith('Partner -')?'partner_offset':'cash_transfer';
  const basis=current.auditView||current,payout={id,period:selectedMonth,beneficiaryKey:currentRecipient.key,beneficiaryName:currentRecipient.name,amount,date,account,referenceNumber:reference,remarks,ledgerEntryId:ledgerId,createdAt,liabilityKey,liabilityRepayment:isLiability,settlementMethod,calculationSnapshot:{ownersPool:basis.ownersPool??basis.distributable*.8,ownerLancePct:Math.round(ownerSplit(selectedMonth).lance*100),ownerRencePct:Math.round(ownerSplit(selectedMonth).rence*100),marketingReserve:basis.marketingReserve??basis.targets.marketing,payableReserve:basis.payableReserve??basis.targets.payables,renceSalary:basis.renceSalary||0,renceGross:basis.renceGross??basis.targets.rence,grossProfit:basis.gross,expenses:basis.expenseTotal,profitAfterExpenses:basis.afterExpenses,xanderCommission:basis.xander,profitAfterXander:basis.afterXanderPool,vehiclePayable:basis.vehiclePayable,profitAfterVehicle:basis.distributable,targetAllocation:currentRecipient.target}};
  const isMarcky=currentRecipient.key==='marky_owner';
  if(isMarcky){payout.allocationScope='owner_distribution';payout.chargedTo='Rence';payout.companyExpense=false;}
  const transactionType=isMarcky?'Owner Withdrawal':isLancePayable?'Lance Payable Repayment':isVehicle?'Vehicle Payable Repayment':'Profit Distribution';
  const source=isMarcky?'Profit Distribution — Marcky (Rence share)':isLancePayable?'10% Profit Allocation — Lance Payable':isVehicle?'Fixed Monthly Allocation — Company Vehicle':'Profit Distribution — '+currentRecipient.name;
  const ledger={id:ledgerId,date,time:nowTime(),transactionType,source,referenceNumber:reference,clientOrSupplier:currentRecipient.name,account,cashIn:0,cashOut:amount,remarks:remarks||`${monthName(selectedMonth)} payment`,createdAt,recordedBy:'',history:[],profitPayoutId:id,profitPeriod:selectedMonth,liabilityKey,settlementMethod};
  try{
    const {error}=isMarcky?await sb.rpc('record_marcky_owner_distribution',{payload:payout}):await sb.from('ecohub_kv').upsert([{key:'profit_payout:'+id,value:payout},{key:'cashledger:'+ledgerId,value:ledger}],{onConflict:'key'});
    if(error)throw error;
    closePayout();
    window.__ecohubProfitFinanceSync?.notify();
    const {data:confirmed,error:readError}=await sb.from('ecohub_kv').select('key,value').in('key',['profit_payout:'+id,'cashledger:'+ledgerId]);
    const savedPayout=confirmed?.find(x=>x.key==='profit_payout:'+id)?.value,savedLedger=confirmed?.find(x=>x.key==='cashledger:'+ledgerId)?.value;
    const verified=!readError&&savedPayout&&savedLedger&&savedPayout.ledgerEntryId===ledgerId&&savedLedger.profitPayoutId===id&&savedLedger.account===account&&savedLedger.date===date&&Math.abs(n(savedLedger.cashOut)-amount)<.005&&n(savedLedger.cashIn)===0;
    await load();
    alert(verified?((isMarcky?'Marcky payment charged to Rence':isVehicle?'Vehicle payable repayment':isLancePayable?'Lance payable repayment':'Distribution')+' saved. Finance cash-out verified: '+money(amount)+' from '+account+'.'):('Payout saved, but its Finance link could not be verified. Refresh Finance & Check Payouts before recording another payment.'));
  }catch(error){
    alert('Could not confirm the save: '+error.message+'. Retry this same payment to verify / save it using the same reference.');
  }finally{b.disabled=false;b.textContent='Confirm Distribution';}
}
async function verifyInternal(session){if(!session?.user?.id)return false;const {data,error}=await sb.from('ecohub_internal_users').select('user_id').eq('user_id',session.user.id).maybeSingle();if(error)throw error;return !!data}
let refreshingReport=false,reportRefreshTimer;
async function load(){if(refreshingReport)return;refreshingReport=true;try{
  $('status').textContent='Refreshing completed transactions, expenses, payouts and Finance accounts…';
  const [q,e,p,s,li,vi,os,po,ld]=await Promise.all([
    window.__ecohubProfitFinanceSync.readPrefix(sb,'quotation:').then(rows=>({data:rows.map(value=>({value}))})),
    window.__ecohubProfitFinanceSync.readPrefix(sb,'expense:').then(rows=>({data:rows.map(value=>({value}))})),
    window.__ecohubProfitFinanceSync.readPrefix(sb,'profit_payout:').then(rows=>({data:rows.map(value=>({value}))})),
    sb.from('ecohub_kv').select('key,value').eq('key','settings:main').maybeSingle(),
    sb.from('ecohub_kv').select('key,value').eq('key','liability:lance_founder_payable').maybeSingle(),
    sb.from('ecohub_kv').select('key,value').eq('key','liability:company_vehicle_payable').maybeSingle(),
    window.__ecohubProfitFinanceSync.readPrefix(sb,'owner_salary:').then(rows=>({data:rows.map(value=>({value}))})),
    sb.from('ecohub_kv').select('value').eq('key','profit_policy:owner_settlement').maybeSingle(),
    window.__ecohubProfitFinanceSync.readPrefix(sb,'cashledger:')
  ]);
  for(const x of[q,e,p,s,li,vi,os,po])if(x.error)throw x.error;
  ownerSalary=(os.data||[]).map(x=>x.value).filter(Boolean);
  quotes=(q.data||[]).map(x=>x.value).filter(Boolean);expenses=(e.data||[]).map(x=>x.value).filter(Boolean);payouts=(p.data||[]).map(x=>x.value).filter(Boolean);settings=s.data?.value||{};liability={...DEFAULT_LANCE_LIABILITY,...(li.data?.value||{})};vehicleLiability={...DEFAULT_VEHICLE_LIABILITY,...(vi.data?.value||{})};
  ownerPolicy=po.data?.value||{};ledger=ld;
  months();render();$('status').textContent='Updated '+new Date().toLocaleString('en-PH')+' · '+current.periodTransactionCount+' audit transactions this period · '+expenses.filter(x=>n(x.amount)>0).length+' company expenses'+' · Lance payable '+money(liabilityRemaining())
}catch(e){console.error(e);$('status').textContent='Could not load distribution data: '+(e.message||e)}finally{refreshingReport=false;}}
function exportCsv(){
 const d=current||periodData(),data=[['TYPE','AUDIT DATE','REFERENCE','CLIENT / DESCRIPTION','SALESPERSON / CATEGORY','NET SALES FULL','COGS FULL','PAID %','FULL PROFIT','PROFIT % THIS PERIOD','AUDIT PROFIT','LINKED EXPENSE','ADJUSTED PROFIT','XANDER 25%','AFTER XANDER'],
 ...d.models.map(x=>['TRANSACTION',x.audit.date,x.q.number||'',client(x.q),salesperson(x.q),x.t.net,x.t.cogs,x.audit.paidPct,x.fullProfit,x.audit.weight*100,x.t.profit,x.allocatedExpense,x.adjusted,x.commission,x.afterXander]),
 ...d.expenses.map(x=>['EXPENSE',expenseDate(x),relatedQuoteLabel(x),x.description||x.payee||'',x.category||'',0,0,0,0,0,0,x.amount,0,0,0])],csv=data.map(row=>row.map(v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"').join(',')).join('\n'),blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),a=document.createElement('a');a.href=globalThis.URL.createObjectURL(blob);a.download='EcoHub-Profit-Distribution-'+selectedMonth+'.csv';a.click();setTimeout(()=>globalThis.URL.revokeObjectURL(a.href),500);
}
async function bootstrap(){try{const {data:{session}}=await sb.auth.getSession();if(!session){show('auth');return}if(!await verifyInternal(session)){show('denied');return}show('app');await load()}catch(e){console.error(e);show('auth');$('authMsg').textContent=e.message||String(e)}}
$('login').onclick=async()=>{const b=$('login');b.disabled=true;$('authMsg').textContent='Signing in…';const {error}=await sb.auth.signInWithPassword({email:$('email').value.trim(),password:$('pass').value});b.disabled=false;$('authMsg').textContent=error?error.message:'';if(!error)await bootstrap()};
$('logout').onclick=$('switchAccount').onclick=async()=>{await sb.auth.signOut();location.reload()};$('back').onclick=()=>location.href='./';$('refresh').onclick=load;$('month').onchange=e=>{selectedMonth=e.target.value;render()};$('search').oninput=render;$('csv').onclick=exportCsv;$('payoutRows').onclick=e=>{const b=e.target.closest('[data-pay]');if(b)openPayout(b.dataset.pay)};$('payoutCancel').onclick=closePayout;$('payoutConfirm').onclick=confirmPayout;$('payoutModal').onclick=e=>{if(e.target===$('payoutModal'))closePayout()};
function queueReportRefresh(){
  clearTimeout(reportRefreshTimer);
  reportRefreshTimer=setTimeout(()=>{
    if(document.visibilityState!=='visible'||$('app').classList.contains('hidden'))return;
    const payout=document.getElementById('payoutModal');
    if(payout&&!payout.classList.contains('hidden'))return;
    if(document.activeElement?.closest('#lanceAccountMap'))return;
    load();
  },350);
}
window.addEventListener('focus',queueReportRefresh);
window.addEventListener('storage',event=>{if(event.key==='ecohub:finance-changed:v1')queueReportRefresh();});
window.addEventListener('ecohub-finance-changed',queueReportRefresh);
setInterval(queueReportRefresh,15000);
document.addEventListener('visibilitychange',queueReportRefresh);
bootstrap();
})();
