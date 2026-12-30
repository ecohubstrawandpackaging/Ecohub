(function(root){
'use strict';
const N=v=>Number(v)||0;
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Manila'});
// Effective period and partner accounts are configured in the owner's policy record.
function salary(period,recorded,policy){
 if(period<'2026-11')return 0;
 const floor=period>=(policy.markyStartPeriod||'9999-12')?N(policy.markyMonthlyAmount):period==='2026-11'?4500:6000;
 return Math.max(N(recorded),floor);
}
function periods(start,end){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(start||'')||start>end)return[];
 const result=[];let year=Number(start.slice(0,4)),month=Number(start.slice(5));
 while(`${year}-${String(month).padStart(2,'0')}`<=end){result.push(`${year}-${String(month).padStart(2,'0')}`);if(++month===13){year++;month=1}}
 return result;
}
function reimbursement(exp){return exp?.reimbursementTo==='Lance'&&exp?.fundingSource==='owner_advance'&&!exp?.cancelled&&!exp?.archived;}
function generatedExpense(period,policy){return{id:'mary-ann-lance-'+period,date:period+'-01',category:'Salaries and Wages',description:'Mary Ann monthly salary — advanced by Lance',payee:'Mary Ann',amount:N(policy.maryAnnMonthlyAmount),method:'Owner Advance',account:'Advanced by Lance',allocationScope:'company_general',fundingSource:'owner_advance',reimbursementTo:'Lance',recurringPolicyId:'mary_ann_salary',recognitionPeriod:period,createdAt:new Date().toISOString(),nonCashAccrual:true};}
async function ensureExpenses(sb,policy,existing,end=today().slice(0,7)){
 const rows=[];
 for(const period of periods(policy.maryAnnStartPeriod,end)){
  const id='mary-ann-lance-'+period;
  if(existing.some(x=>x.id===id))continue;
  // A manually recorded salary for this period must be reviewed rather than duplicated.
  if(existing.some(x=>String(x.date||'').startsWith(period)&&N(x.amount)>0&&/\b(?:mary\s*ann|anne?)\b/i.test((x.payee||'')+' '+(x.description||''))&&/salary|wage/i.test((x.category||'')+' '+(x.description||''))))continue;
  rows.push({key:'expense:'+id,value:generatedExpense(period,policy)});
 }
 if(!rows.length)return false;
 const {error}=await sb.from('ecohub_kv').upsert(rows,{onConflict:'key',ignoreDuplicates:true});if(error)throw error;return true;
}
function accountPosition(ledger,settings,accounts,end=today()){
 const resetDate=String(settings.financeResetDate||'2026-08-16'),resetTime=String(settings.financeResetTime||'10:15'),base=resetDate+'T'+resetTime;
 const isReset=e=>!!(e.financeOpeningBalance||e.balanceReset||e.adjustmentMode==='set'),stamp=e=>`${e.date||''}T${e.time||'00:00'}|${e.createdAt||''}|${e.id||''}`,value=e=>e.setBalance!=null?N(e.setBalance):N(e.cashIn)-N(e.cashOut);
 return accounts.map(account=>{
  const rows=ledger.filter(e=>e.account===account&&String(e.date||'')<=end).slice().sort((a,b)=>stamp(a).localeCompare(stamp(b)));
  const initial=rows.filter(e=>isReset(e)&&e.date===resetDate).at(-1);
  let balance=initial?value(initial):0,collections=0;
  for(const e of rows){
   const active=isReset(e)?e!==initial&&`${e.date||''}T${e.time||'00:00'}`>base:initial?stamp(e)>stamp(initial):`${e.date||''}T${e.time||'00:00'}`>=base;
   if(!active)continue;
   balance=isReset(e)?value(e):balance+N(e.cashIn)-N(e.cashOut);
   if(!isReset(e)&&e.transactionType==='Client Payment')collections+=N(e.cashIn)-N(e.cashOut);
  }
  return{account,balance,collections};
 });
}
function position({profitTargets,payouts,expenses,ledger,settings,policy,debtRemaining,end=today()}){
 const paid=key=>payouts.filter(p=>p.beneficiaryKey===key&&String(p.date||'')<=end).reduce((s,p)=>s+N(p.amount),0);
 const profitEntitlement=profitTargets.reduce((s,x)=>s+N(x.target),0),profitPaid=paid('lance'),profitRemaining=profitEntitlement-profitPaid;
 const salaryAdvances=expenses.filter(reimbursement).filter(x=>String(x.date||'')<=end).reduce((s,x)=>s+N(x.amount),0),salaryPaid=paid('lance_reimbursement'),salaryRemaining=Math.max(0,salaryAdvances-salaryPaid);
 const accounts=accountPosition(ledger,settings,policy.lanceAccounts||[],end),held=accounts.reduce((s,x)=>s+x.balance,0),owed=profitRemaining+N(debtRemaining)+salaryRemaining,net=owed-held;
 return{profitEntitlement,profitPaid,profitRemaining,salaryAdvances,salaryPaid,salaryRemaining,debtRemaining:N(debtRemaining),accounts,held,owed,net,toSend:Math.max(0,net),toReturn:Math.max(0,-net),asOf:end};
}
async function readRows(sb,prefix){const out=[];for(let offset=0;;offset+=300){const {data,error}=await sb.from('ecohub_kv').select('key,value').like('key',prefix+'%').order('key').range(offset,offset+299);if(error)throw error;out.push(...(data||[]).map(x=>x.value).filter(Boolean));if((data||[]).length<300)return out;}}
async function syncExpenses(sb,state){
 if(!sb)return;
 const {data,error}=await sb.from('ecohub_kv').select('value').eq('key','profit_policy:owner_settlement').maybeSingle();if(error)throw error;
 const policy=data?.value;if(!policy)return;
 if(await ensureExpenses(sb,policy,state.expenses||[]))state.expenses=await readRows(sb,'expense:');
}
root.__ownerSettlement={readRows,syncExpenses,salary,periods,reimbursement,generatedExpense,ensureExpenses,accountPosition,position,today};
})(typeof window==='undefined'?globalThis:window);
