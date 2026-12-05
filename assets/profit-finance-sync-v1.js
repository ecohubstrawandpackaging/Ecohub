(function(){
'use strict';
const KEY='ecohub:finance-changed:v1',CHANNEL='ecohub-finance-v1';
const number=v=>Number(v)||0;
async function readPrefix(client,prefix){
 const rows=[],size=300;
 for(let from=0;;from+=size){
  const {data,error}=await client.from('ecohub_kv').select('key,value').like('key',prefix+'%').order('key').range(from,from+size-1);
  if(error)throw error;
  if(!Array.isArray(data)||data.some(x=>!x.value))throw Error('Incomplete Finance records.');
  rows.push(...data.map(x=>x.value));if(data.length<size)return rows;
 }
}
function audit(payouts,ledger){
 const issues=[];let matched=0;
 for(const p of payouts){
  const links=ledger.filter(l=>l.id===p.ledgerEntryId||l.profitPayoutId===p.id);
  const valid=links.length===1&&links[0].id===p.ledgerEntryId&&links[0].profitPayoutId===p.id&&links[0].account===p.account&&links[0].date===p.date&&Math.abs(number(links[0].cashOut)-number(p.amount))<.005&&number(links[0].cashIn)===0;
  if(valid)matched++;else issues.push({payout:p,reason:!links.length?'Missing Finance cash-out':links.length>1?'Multiple Finance cash-outs':'Finance link / amount / account / date mismatch'});
 }
 for(const l of ledger)if(l.profitPayoutId&&!payouts.some(p=>p.id===l.profitPayoutId))issues.push({ledger:l,reason:'Finance cash-out has no payout record'});
 return {matched,total:payouts.length,issues,checkedAt:new Date().toISOString()};
}
function notify(){
 const event={type:'finance-changed',at:Date.now()};
 try{localStorage.setItem(KEY,JSON.stringify(event));}catch(_){}
 try{const channel=new BroadcastChannel(CHANNEL);channel.postMessage(event);channel.close();}catch(_){}
 window.dispatchEvent(new Event('ecohub-finance-changed'));
}
window.__ecohubProfitFinanceSync={readPrefix,audit,notify};
function boot(){
 const E=window.__ecohub;if(!E?.renderFinance){if(document.getElementById('payoutRows'))return;setTimeout(boot,150);return;}
 if(E.profitFinanceSyncInstalled)return;E.profitFinanceSyncInstalled=true;
 let checking=false;
 const main=()=>document.getElementById('main-content');
 const visible=()=>document.visibilityState==='visible'&&main()?.querySelector('h2')?.textContent.trim()==='Finance Dashboard';
 const editing=()=>main()?.querySelector('#fin-panel-slot')?.children.length>0||main()?.querySelector('input:focus,select:focus,textarea:focus,[data-ledger-editor]');
 const signature=rows=>JSON.stringify(rows.slice().sort((a,b)=>String(a.id).localeCompare(String(b.id))));
 function decorate(container){
  if(container.querySelector('h2')?.textContent.trim()!=='Finance Dashboard')return;
  let card=container.querySelector('[data-profit-finance-sync]');
  if(!card){card=document.createElement('section');card.className='card';card.dataset.profitFinanceSync='1';container.querySelector('.topbar')?.insertAdjacentElement('afterend',card);}
  const report=E.financePayoutAudit,esc=E.escapeHtml;
  card.innerHTML='<h3>Profit Distribution → Finance</h3><p data-sync-message>'+ (report?esc(report.matched+' / '+report.total+' payouts have one matching Finance cash-out. Checked '+new Date(report.checkedAt).toLocaleString('en-PH',{timeZone:'Asia/Manila'})): 'Refresh to check payout links against Finance.')+'</p><button type="button" class="btn" data-sync-refresh>Refresh Finance &amp; Check Payouts</button>';
  if(report?.issues.length){const list=document.createElement('ul');for(const issue of report.issues){const row=issue.payout||issue.ledger,li=document.createElement('li');li.textContent=[row.date,row.beneficiaryName||row.clientOrSupplier,row.account,issue.reason].filter(Boolean).join(' · ');list.append(li);}card.append(list);card.style.borderColor='#b42318';}
  card.querySelector('button').onclick=()=>E.renderFinance(container);
 }
 const base=E.renderFinance;
 E.renderFinance=async function(container){await base(container);if(container.isConnected)decorate(container);};
 async function check(){
  if(checking||!visible()||!E.supabaseClient)return;checking=true;
  try{
   const [ledger,payouts]=await Promise.all([readPrefix(E.supabaseClient,'cashledger:'),readPrefix(E.supabaseClient,'profit_payout:')]);
   if(!visible())return;
   E.financePayoutAudit=audit(payouts,ledger);
   if(signature(ledger)!==signature(E.state.cashLedger||[])){
    if(editing()){const text=main().querySelector('[data-sync-message]');if(text)text.textContent='New Finance transactions are available. Finish your entry, then refresh Finance.';return;}
    await E.renderFinance(main());
   }else decorate(main());
  }catch(error){const text=main()?.querySelector('[data-sync-message]');if(text)text.textContent='Could not verify latest Finance records. Refresh to retry.';console.error('Payout Finance sync',error);}
  finally{checking=false;}
 }
 window.addEventListener('storage',event=>{if(event.key===KEY)check();});
 window.addEventListener('ecohub-finance-changed',check);
 window.addEventListener('pageshow',check);
 try{const channel=new BroadcastChannel(CHANNEL);channel.onmessage=check;}catch(_){}
 setInterval(check,15000);
}
boot();
})();
