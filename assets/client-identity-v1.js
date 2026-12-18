(function(){'use strict';
function patch(html){
 function replace(a,b){if(!html.includes(a))throw Error('Client identity integration target missing');html=html.replace(a,b);}
 const start=html.indexOf('  function findClientForQuotation(q){'),end=html.indexOf('  async function seedClientsFromQuotations(persist){',start);
 if(start<0||end<start)throw Error('Client identity helpers missing');
 html=html.slice(0,start)+`  function clientIdentityKeys(c){return [c.companyName||c.contactPerson,...(c.nameAliases||[])].map(normalizeClientName).filter(Boolean);}
  function findClientForQuotation(q){
    if(!q)return null;
    if(q.clientId){const c=state.clients.find(c=>c.id===q.clientId||(c.mergedClientIds||[]).includes(q.clientId));if(c)return c;}
    const key=normalizeClientName(q.company||q.customer);
    if(!key)return null;
    const matches=state.clients.filter(c=>clientIdentityKeys(c).includes(key));
    return matches.length===1?matches[0]:null;
  }
  function clientMatchesQuotation(c,q){const match=findClientForQuotation(q);return !!(c&&match&&match.id===c.id);}
`+html.slice(end);
 replace("const existingKeys=new Set((state.clients||[]).flatMap(c=>[c.companyName,c.contactPerson].map(normalizeClientName).filter(Boolean)));","const existingKeys=new Set((state.clients||[]).flatMap(clientIdentityKeys));");
 replace("const selected=q.clientId || (matched&&matched.id) || '';","const selected=(matched&&matched.id) || q.clientId || '';");
 replace("let c=q.clientId ? state.clients.find(x=>x.id===q.clientId) : E.findClientForQuotation(q);","let c=E.findClientForQuotation(q);");
 replace("    c.companyName=String(q.company||'').trim();\n    c.contactPerson=String(q.customer||'').trim();",`    const incomingName=String(q.company||q.customer||'').trim();
    const canonicalName=String(c.companyName||c.contactPerson||'').trim();
    const knownAlias=(c.mergedClientIds||[]).length && [canonicalName,...(c.nameAliases||[])].map(E.normalizeClientName).includes(E.normalizeClientName(incomingName));
    if(knownAlias){c.nameAliases=Array.from(new Set([...(c.nameAliases||[]),incomingName]));}
    else {c.companyName=String(q.company||'').trim();c.contactPerson=String(q.customer||'').trim();}`);
 return html;
}
window.__clientIdentity={patch};
})();
