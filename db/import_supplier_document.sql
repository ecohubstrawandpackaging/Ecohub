create or replace function public.ecohub_supplier_group(r jsonb) returns text
language sql immutable security invoker set search_path=public,pg_temp as $$
 select coalesce(nullif(r->>'supplierGroup',''),case coalesce(r->>'sourceId',r->>'id')
 when '06a03fe826cf491051a347d0d80da6bdf9b7bc74ae0b571679f65b39702f8944' then 'PACKAGING'
 when '7d2a2bffa3ae37f68caac37adf0cdbebf3d23bbe3b9d71a8192018b939e172ec' then 'STRAW'
 when '932476ea6c23b3c22772db1cd7bbbc0144eaa2ffa7bac4b2acb540dc2932fb7a' then 'PRINTING'
 else case when coalesce(r->>'supplier',r->>'supplierName','') ~* 'noel|printing|printed cups' or r->>'sourceType'='Printing Tracker' then 'PRINTING'
 when coalesce(r->>'supplier',r->>'supplierName','') ~* 'straw' then 'STRAW' else coalesce(r->>'supplierCategory','PACKAGING') end end)
$$;
create or replace function public.import_supplier_document(payload jsonb) returns jsonb
language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 g text:=payload->>'supplierGroup';h text:=payload->>'hash';supplier text;doc jsonb;old_doc jsonb;r jsonb;p jsonb;rowkey text;norm text;entryref text;entry_date date;due_date date;amount numeric;known boolean;seen text[]:='{}';entries jsonb:='[]';added jsonb:='[]';skipped jsonb:='[]';total numeric:=0;source_total numeric:=0;legacy record;items jsonb;row_status text;reprocessing boolean:=false;marker jsonb;matched record;
begin
 if auth.uid() is null or not exists(select 1 from public.ecohub_internal_users where user_id=auth.uid()) then raise exception 'Internal EcoHub account required';end if;
 if g not in ('PACKAGING','STRAW','PRINTING') or g is null then raise exception 'Choose a supplier';end if;
 if h is null or h !~ '^[a-f0-9]{64}$' then raise exception 'Invalid document hash';end if;
 if payload->>'redPolicyVersion' is distinct from '3' then raise exception 'Supplier due rules were updated. Refresh Supplier Payables before importing.';end if;
 if jsonb_typeof(payload->'entries')<>'array' or jsonb_array_length(payload->'entries')=0 or jsonb_array_length(payload->'entries')>500 then raise exception 'Review 1 to 500 document rows';end if;
 if coalesce((payload->>'verified')::boolean,false)<>true then raise exception 'Review the supplier document first';end if;
 perform pg_advisory_xact_lock(hashtextextended('supplier-document-import:'||g,0));
 perform pg_advisory_xact_lock(hashtextextended('supplier-document-hash:'||h,0));
 select value into old_doc from public.ecohub_kv where key='supplierDocument:'||h;
 if found then
  if public.ecohub_supplier_group(old_doc)<>g then raise exception 'This file already belongs to another supplier';end if;
  reprocessing:=coalesce((payload->>'reprocess')::boolean,false) and old_doc->>'importVersion'='2' and coalesce(old_doc->>'redPolicyVersion','')<>'3';
  if not reprocessing then return jsonb_build_object('document',old_doc,'added','[]'::jsonb,'skipped','[]'::jsonb,'replayed',true);end if;
  insert into public.ecohub_kv(key,value) values('auditArchive:supplier-due-policy-v3:'||h,jsonb_build_object('createdAt',now(),'reason','Correct red/DUE classification per owner; preserve payment amounts','document',old_doc,'lineRefs',(select jsonb_agg(jsonb_build_object('key',key,'value',value)) from public.ecohub_kv where key like 'supplierDocumentLineRef:%' and value->>'documentId'=h),'payables',(select jsonb_agg(jsonb_build_object('key',key,'value',value)) from public.ecohub_kv where key like 'payable:%' and public.ecohub_supplier_group(value)=g))) on conflict(key) do nothing;
 end if;
 supplier:=case g when 'PACKAGING' then 'Packaging Supplier' when 'STRAW' then 'Straw Supplier' else 'Printed Cups Supplier' end;
 for r in select value from jsonb_array_elements(payload->'entries') loop
  entryref:=trim(r->>'reference');norm:=regexp_replace(lower(entryref),'[^a-z0-9]','','g');
  if coalesce(norm,'')='' or length(entryref)>200 then raise exception 'Each row needs its own invoice / DR reference';end if;
  entry_date:=(nullif(r->>'date',''))::date;due_date:=(nullif(r->>'due',''))::date;
  if entry_date is null then raise exception 'Order / document date required for %',entryref;end if;
  amount:=(r->>'amount')::numeric;
  if amount is null or amount<0 or amount<>round(amount,2) or amount::text in ('NaN','Infinity','-Infinity') then raise exception 'Invalid amount for %',entryref;end if;
  rowkey:='supplierDocumentLineRef:'||md5(g||'|'||norm);
  select value into marker from public.ecohub_kv where key=rowkey;
  known:=norm=any(seen) or (marker is not null and not (reprocessing and marker->>'documentId'=h and marker->>'status'='Paid / excluded' and coalesce((r->>'sourceMarkedDue')::boolean,false) and not coalesce((r->>'paid')::boolean,false)));
  if not known then
   known:=exists(select 1 from public.ecohub_kv k where k.key like 'payable:%' and public.ecohub_supplier_group(k.value)=g and regexp_replace(lower(k.value->>'referenceNumber'),'[^a-z0-9]','','g')=norm);
  end if;
  if not known then
   for legacy in select value from public.ecohub_kv where key like 'supplierDocument:%' and public.ecohub_supplier_group(value)=g and (not reprocessing or value->>'id'<>h) loop
    known:=exists(select 1 from jsonb_array_elements(coalesce(legacy.value->'importEntries','[]')) x where regexp_replace(lower(x->>'reference'),'[^a-z0-9]','','g')=norm)
     or exists(select 1 from jsonb_array_elements(coalesce(legacy.value->'statementSummary'->'references','[]')) x where regexp_replace(lower(coalesce(x->>'sheet',x->>'reference')),'[^a-z0-9]','','g')=norm)
     or exists(select 1 from jsonb_array_elements(coalesce(legacy.value->'lines','[]')) x where regexp_replace(lower(coalesce(substring(x->>'name' from '/ Sheet (CI-[0-9]+)'),substring(x->>'name' from '^(TRACKER-[A-Z-]+-[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{7,}|CI-[0-9]+)'))),'[^a-z0-9]','','g')=norm)
     or (legacy.value->'importEntries' is null and legacy.value->'statementSummary' is null and regexp_replace(lower(legacy.value->>'reference'),'[^a-z0-9]','','g')=norm);
    exit when known;
   end loop;
  end if;
  seen:=array_append(seen,norm);
  if coalesce((r->>'paid')::boolean,false) or amount=0 then row_status:='Paid / excluded';
  elsif known then row_status:='Already recorded';else row_status:='New payable';end if;
  entries:=entries||jsonb_build_array(r||jsonb_build_object('importStatus',row_status));
  source_total:=source_total+amount;
  if known then
   for matched in select key,value from public.ecohub_kv where key like 'payable:%' and public.ecohub_supplier_group(value)=g and regexp_replace(lower(value->>'referenceNumber'),'[^a-z0-9]','','g')=norm for update loop
    update public.ecohub_kv set value=matched.value||jsonb_build_object('sourceMarkedDue',coalesce((r->>'sourceMarkedDue')::boolean,false),'sourceReportedPaid',coalesce((r->>'paid')::boolean,false),'sourceStatusDocument',h,'sourceStatementAmount',amount,'sourceAmountNeedsReview',abs((matched.value->>'totalSupplierCost')::numeric-amount)>.004,'sourceStatusPolicy',3) where key=matched.key;
   end loop;
  end if;
  if row_status<>'New payable' then
   skipped:=skipped||jsonb_build_array(jsonb_build_object('reference',entryref,'reason',row_status));
   -- Remember previously paid source rows as well, so another statement cannot recreate them as debt.
   insert into public.ecohub_kv(key,value) values(rowkey,jsonb_build_object('supplierGroup',g,'reference',entryref,'documentId',h,'status',row_status,'redPolicyVersion',3)) on conflict(key) do update set value=excluded.value where reprocessing and public.ecohub_kv.value->>'documentId'=h and coalesce((r->>'sourceMarkedDue')::boolean,false) and not coalesce((r->>'paid')::boolean,false);
   continue;
  end if;
  items:=coalesce(r->'items',jsonb_build_array(jsonb_build_object('name',coalesce(r->>'name',entryref),'qty',1,'cost',amount,'total',amount)));
  p:=jsonb_build_object('id','import-'||md5(g||'|'||norm),'sourceType','Supplier Document','sourceId',h,'sourceDocument',payload->>'filename','referenceNumber',entryref,'supplierName',supplier,'supplierGroup',g,'supplierCategory',g,'quotationDate',entry_date,'dateOrderedFromSupplier',entry_date,'paymentDueDate',coalesce(due_date::text,''),'productName',coalesce(nullif(r->>'name',''),entryref),'documentItems',items,'sourceMarkedDue',coalesce((r->>'sourceMarkedDue')::boolean,false),'sourceStatusPolicy',3,'sourceNotes','Imported document balance; not a physical stock quantity','qtyOrdered',1,'qtyToPurchase',1,'supplierPurchaseQuantity',1,'supplierUnitCost',amount,'totalSupplierCost',amount,'amountPaid',0,'remainingBalance',amount,'fixedTotal',true,'stage','Actual','paymentStatus','Unpaid','archived',false,'cancelled',false,'createdAt',now());
  insert into public.ecohub_kv(key,value) values('payable:'||(p->>'id'),p);
  insert into public.ecohub_kv(key,value) values(rowkey,jsonb_build_object('supplierGroup',g,'reference',entryref,'documentId',h,'payableId',p->>'id','status','Recorded')) on conflict(key) do update set value=excluded.value;
  added:=added||jsonb_build_array(p);total:=total+amount;
 end loop;
 if coalesce(payload->>'dataUrl','') !~ '^data:(application/pdf|image/(jpeg|png|webp));base64,' or length(payload->>'dataUrl')>12000000 then raise exception 'Original document file is required (up to 8 MB)';end if;
 doc:=jsonb_build_object('id',h,'supplier',supplier,'supplierGroup',g,'reference',coalesce(nullif(trim(payload->>'reference'),''),payload->>'filename'),'date',(payload->>'date')::date,'due','','total',total+coalesce((old_doc->>'total')::numeric,0),'sourceTotal',source_total,'filename',payload->>'filename','mimeType',payload->>'mimeType','dataUrl',payload->>'dataUrl','extractedText',payload->>'text','importEntries',entries,'lines',(select coalesce(jsonb_agg(jsonb_build_object('name',x->>'reference','qty',1,'cost',(x->>'totalSupplierCost')::numeric,'total',(x->>'totalSupplierCost')::numeric)),'[]') from jsonb_array_elements(added) x),'status','recorded','importVersion',2,'redPolicyVersion',3,'createdAt',coalesce(old_doc->>'createdAt',now()::text),'correctedAt',case when reprocessing then now() else null end);
 if reprocessing then doc:=doc||jsonb_build_object('lines',coalesce(old_doc->'lines','[]')||coalesce(doc->'lines','[]'));end if;
 insert into public.ecohub_kv(key,value) values('supplierDocument:'||h,doc) on conflict(key) do update set value=excluded.value;
 return jsonb_build_object('document',doc,'added',added,'skipped',skipped,'replayed',false);
end $$;
revoke all on function public.ecohub_supplier_group(jsonb) from public,anon;
grant execute on function public.ecohub_supplier_group(jsonb) to authenticated;
revoke all on function public.import_supplier_document(jsonb) from public,anon;
grant execute on function public.import_supplier_document(jsonb) to authenticated;
