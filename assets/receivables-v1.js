(function(){
  'use strict';
  const cents=value=>Math.round((Number(value)||0)*100);
  const balance=entries=>entries.reduce((sum,e)=>sum+(e.receivableKind==='advance'?cents(e.loanAmount):-cents(e.loanAmount)),0);
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let E, root, search='', filter='open', busy=false, generation=0;
  const money=value=>E.peso(value/100);
  const date=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Manila'});
  const uid=()=>crypto.randomUUID();
  const loans=()=>E.state.cashLedger.filter(e=>e.receivableKind==='advance').map(advance=>{
    const events=E.state.cashLedger.filter(e=>e.receivableLoanId===advance.receivableLoanId);
    return {advance,events,remaining:balance(events)};
  });
  function status(due,amount){
    if(amount<=0) return 'Settled';
    if(!due) return 'No due date';
    if(due<date()) return 'Overdue';
    if(due===date()) return 'Due today';
    return 'Upcoming';
  }
  function matches(name,due,amount){
    return name.toLowerCase().includes(search.toLowerCase()) &&
      (filter==='all'||filter==='open'&&amount>0||filter==='overdue'&&status(due,amount)==='Overdue'||filter==='settled'&&amount<=0);
  }
  async function fresh(){
    const [qkeys,lkeys]=await Promise.all([E.storageListKeys('quotation:'),E.storageListKeys('cashledger:')]);
    const [quotes,ledger]=await Promise.all([Promise.all(qkeys.map(k=>E.storageGet(k))),Promise.all(lkeys.map(k=>E.storageGet(k)))]);
    E.state.quotations=quotes.filter(Boolean);
    E.state.cashLedger=ledger.filter(Boolean);
  }
  function openQuote(number){
    E.navigate('quotations');
    E.openQuotationEditor(document.getElementById('main-content'),number);
  }
  function render(){
    if(!root?.isConnected) return;
    const quotes=E.state.quotations.filter(q=>E.isConfirmed(q) && !['Cancelled','Declined','Expired'].includes(q.quotationStatus))
      .map(q=>({q,p:E.quotationPaymentInfo(q)}));
    const loanRows=loans();
    const clientTotal=quotes.reduce((s,{p})=>s+cents(p.remainingBalance),0);
    const loanTotal=loanRows.reduce((s,l)=>s+l.remaining,0);
    const overdue=quotes.reduce((s,{q,p})=>s+(status(q.paymentDueDate,cents(p.remainingBalance))==='Overdue'?cents(p.remainingBalance):0),0)
      +loanRows.reduce((s,l)=>s+(status(l.advance.receivableDueDate,l.remaining)==='Overdue'?l.remaining:0),0);
    const orderedQuotes=quotes.filter(({q,p})=>matches([q.company,q.customer,q.number].join(' '),q.paymentDueDate,cents(p.remainingBalance)))
      .sort((a,b)=>(a.q.paymentDueDate||'9999').localeCompare(b.q.paymentDueDate||'9999'));
    const orderedLoans=loanRows.filter(l=>matches(l.advance.clientOrSupplier||'',l.advance.receivableDueDate,l.remaining))
      .sort((a,b)=>(a.advance.receivableDueDate||'9999').localeCompare(b.advance.receivableDueDate||'9999'));
    const accounts=E.state.settings.cashAccounts||[];
    root.innerHTML=`<div class="topbar"><div class="titleblock"><h2>Receivables</h2></div><button class="btn" id="ar-refresh">Refresh</button></div>
      <div class="kpi-grid">${[['Client Receivables',clientTotal],['Loans & Advances',loanTotal],['Total Receivables',clientTotal+loanTotal],['Overdue',overdue]].map(([label,value])=>`<div class="kpi"><div class="lbl">${label}</div><div class="val">${money(value)}</div></div>`).join('')}</div>
      <div class="actions" style="margin:16px 0"><input id="ar-search" aria-label="Search borrower or client" placeholder="Client, borrower or quotation" value="${esc(search)}"><select id="ar-filter" aria-label="Receivable status">${['open','overdue','settled','all'].map(v=>`<option value="${v}" ${v===filter?'selected':''}>${v}</option>`).join('')}</select></div>
      <div class="card"><h3>Client Payment Terms</h3><p>Balances and payments come from the quotation. Open a quotation to record collection or change its payment due date.</p><div class="table-wrap"><table class="data"><thead><tr><th>Client</th><th>Quotation</th><th>Due Date</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th></th></tr></thead><tbody>${orderedQuotes.map(({q,p})=>`<tr><td>${esc(q.company||q.customer)}</td><td>${esc(q.number)}</td><td>${esc(q.paymentDueDate||'Not set')}</td><td>${money(cents(E.quotationTotals(q).grand))}</td><td>${money(cents(p.amountPaid))}</td><td>${money(cents(p.remainingBalance))}</td><td>${status(q.paymentDueDate,cents(p.remainingBalance))}</td><td><button class="btn small" data-ar-quote="${esc(q.number)}">Open / Collect</button></td></tr>`).join('')||'<tr><td colspan="8">No matching client balances.</td></tr>'}</tbody></table></div></div>
      <div class="card"><h3>Loans & Advances</h3><p>Track money owed to EcoHub by a person or another business. Existing balances can be listed using “Already recorded” if the money movement is already in Finance.</p>
      <form id="ar-new" class="grid">
        <div class="field"><label>Borrower / Business<input name="borrower" required maxlength="160"></label></div>
        <div class="field"><label>Amount<input name="amount" type="number" min="0.01" step="0.01" required></label></div>
        <div class="field"><label>Date Lent<input name="date" type="date" value="${date()}" required></label></div>
        <div class="field"><label>Due Date<input name="due" type="date"></label></div>
        <div class="field"><label>Cash Recording<select name="cash"><option value="existing">Already recorded in Finance</option><option value="new">Record cash out now</option></select></label></div>
        <div class="field"><label>Paid From<select name="account">${accounts.map(a=>`<option>${esc(a)}</option>`).join('')}</select></label></div>
        <div class="field"><label>Notes<input name="notes" maxlength="1000"></label></div>
        <div><button class="btn primary">Add Loan / Advance</button></div>
      </form><div class="table-wrap"><table class="data"><thead><tr><th>Borrower</th><th>Date Lent</th><th>Due Date</th><th>Original</th><th>Repaid</th><th>Balance</th><th>Status</th><th></th></tr></thead><tbody>${orderedLoans.map(l=>`<tr><td>${esc(l.advance.clientOrSupplier)}</td><td>${esc(l.advance.date)}</td><td>${esc(l.advance.receivableDueDate||'Not set')}</td><td>${money(cents(l.advance.loanAmount))}</td><td>${money(cents(l.advance.loanAmount)-l.remaining)}</td><td>${money(l.remaining)}</td><td>${status(l.advance.receivableDueDate,l.remaining)}</td><td><button class="btn small" data-ar-loan="${esc(l.advance.receivableLoanId)}">Details / Repayment</button></td></tr>`).join('')||'<tr><td colspan="8">No matching loans.</td></tr>'}</tbody></table></div></div>
      <div id="ar-detail"></div><p id="ar-message" role="status"></p>`;
    root.querySelector('#ar-refresh').onclick=show;
    root.querySelector('#ar-search').oninput=event=>{
      const position=event.target.selectionStart;
      search=event.target.value;render();
      const input=root.querySelector('#ar-search');input.focus();input.setSelectionRange(position,position);
    };
    root.querySelector('#ar-filter').onchange=event=>{filter=event.target.value;render();};
    root.querySelectorAll('[data-ar-quote]').forEach(button=>button.onclick=()=>openQuote(button.dataset.arQuote));
    root.querySelectorAll('[data-ar-loan]').forEach(button=>button.onclick=()=>detail(button.dataset.arLoan));
    root.querySelector('#ar-new').onsubmit=event=>mutate(event,async form=>{
      const values=new FormData(form), amount=cents(values.get('amount')), borrower=String(values.get('borrower')).trim();
      if(!borrower||amount<=0) throw Error('Enter a borrower and positive amount.');
      const id=uid();
      await saveEntry({id:'ar-'+id,receivableLoanId:id,receivableKind:'advance',loanAmount:amount/100,
        clientOrSupplier:borrower,date:values.get('date'),receivableDueDate:values.get('due'),
        cashOut:values.get('cash')==='new'?amount/100:0,cashIn:0,account:values.get('account'),
        transactionType:'Loan Advance',source:'Receivables',remarks:String(values.get('notes')),createdAt:new Date().toISOString()});
    });
  }
  async function saveEntry(entry){
    if(!await E.storageSet('cashledger:'+entry.id,entry)) throw Error('Could not save. Check your connection and retry.');
    E.state.cashLedger.push(entry);
  }
  async function mutate(event,action){
    event.preventDefault();
    if(busy) return;
    const form=event.currentTarget, button=form.querySelector('button[type="submit"],button:not([type])');
    busy=true;if(button)button.disabled=true;
    try{await fresh();await action(form);if(form.isConnected)render();E.toast('Receivable saved');}
    catch(error){E.toast(error.message||'Could not save');}
    finally{busy=false;if(button?.isConnected)button.disabled=false;}
  }
  function detail(id){
    const loan=loans().find(l=>l.advance.receivableLoanId===id);
    if(!loan) return;
    const a=loan.advance, slot=root.querySelector('#ar-detail');
    slot.innerHTML=`<div class="card"><h3>${esc(a.clientOrSupplier)} · ${money(loan.remaining)} remaining</h3><p>${esc(a.remarks)}</p>
      <form id="ar-due"><label>Due Date <input name="due" type="date" value="${esc(a.receivableDueDate)}"></label> <button class="btn">Save Due Date</button></form>
      <h4>Repayment History</h4><ul>${loan.events.filter(e=>e.receivableKind==='repayment').map(e=>`<li>${esc(e.date)} · ${money(cents(e.loanAmount))} · ${esc(e.account)} · ${esc(e.remarks)}</li>`).join('')||'<li>No repayments recorded.</li>'}</ul>
      ${loan.remaining>0?`<form id="ar-repay" class="grid">
        <div class="field"><label>Amount<input name="amount" type="number" min="0.01" max="${loan.remaining/100}" step="0.01" required></label></div>
        <div class="field"><label>Date Received<input name="date" type="date" value="${date()}" required></label></div>
        <div class="field"><label>Received Into<select name="account">${(E.state.settings.cashAccounts||[]).map(name=>`<option>${esc(name)}</option>`).join('')}</select></label></div>
        <div class="field"><label>Cash Recording<select name="cash"><option value="new">Record cash in now</option><option value="existing">Already recorded in Finance</option></select></label></div>
        <div class="field"><label>Reference / Notes<input name="notes" maxlength="1000"></label></div><div><button class="btn primary">Record Repayment</button></div></form>`:''}</div>`;
    slot.querySelector('#ar-due').onsubmit=event=>mutate(event,async form=>{
      const current=E.state.cashLedger.find(e=>e.id===a.id);
      if(!current) throw Error('Loan record is missing. Refresh and retry.');
      const updated={...current,receivableDueDate:new FormData(form).get('due')};
      if(!await E.storageSet('cashledger:'+a.id,updated)) throw Error('Due date could not be saved.');
      Object.assign(current,updated);
    });
    const form=slot.querySelector('#ar-repay');
    if(form)form.onsubmit=event=>mutate(event,async form=>{
      const values=new FormData(form), amount=cents(values.get('amount')), current=loans().find(l=>l.advance.receivableLoanId===id);
      if(!current || amount<=0 || amount>current.remaining) throw Error('Enter an amount within the remaining balance.');
      await saveEntry({id:'ar-'+uid(),receivableLoanId:id,receivableKind:'repayment',loanAmount:amount/100,
        clientOrSupplier:a.clientOrSupplier,date:values.get('date'),cashIn:values.get('cash')==='new'?amount/100:0,cashOut:0,
        account:values.get('account'),transactionType:'Loan Repayment',source:'Receivables',remarks:String(values.get('notes')),createdAt:new Date().toISOString()});
    });
    slot.scrollIntoView({behavior:'smooth',block:'start'});
  }
  async function show(){
    const request=++generation;
    E.resetQuotationsListMode?.();
    root=document.getElementById('main-content');
    root.innerHTML='<div class="card">Loading receivables…</div>';
    try{await fresh();if(request===generation && root.textContent==='Loading receivables…')render();}
    catch(error){if(request===generation)root.textContent='Could not load receivables. Refresh and retry.';}
  }
  function boot(){
    E=window.__ecohub;
    const anchor=document.querySelector('.nav-item[data-view="finance"]');
    if(!E||!anchor){setTimeout(boot,200);return;}
    const button=document.createElement('button');
    button.className='nav-item';button.id='receivables-nav';button.type='button';
    button.innerHTML='<span class="nav-icon">₱</span><span class="nav-label">Receivables</span>';
    button.onclick=()=>{
      if(E.canLeaveQuotationEditor && !E.canLeaveQuotationEditor())return;
      show();
    };
    anchor.insertAdjacentElement('afterend',button);
  }
  if(typeof module!=='undefined')module.exports={cents,balance};
  else boot();
})();
