CREATE OR REPLACE FUNCTION public.record_supplier_payment(payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 request_id text:=payload->>'requestId';
 payment_key text;
 ledger_id text;
 old_payment jsonb;
 row_record record;
 pay jsonb;
 supplier text;
 supplier_group text:=nullif(payload->>'supplierGroup','');
 account_name text:=payload->>'account';
 payment_date date;
 amount numeric;
 remaining numeric;
 owed numeric;
 applied numeric;
 allocations jsonb:='[]'::jsonb;
 updated_rows jsonb:='[]'::jsonb;
 payment jsonb;
 ledger jsonb;
 ids text[];
 expected_count integer;
 actual_count integer:=0;
 total_owed numeric:=0;
begin
 if auth.uid() is null or not exists(select 1 from public.ecohub_internal_users where user_id=auth.uid()) then
  raise exception 'Internal EcoHub account required';
 end if;
 if supplier_group is not null and supplier_group not in ('PACKAGING','STRAW','PRINTING') then raise exception 'Choose one configured supplier';end if;
 if request_id is null or request_id !~ '^[a-zA-Z0-9_-]{12,100}$' then raise exception 'Invalid payment request'; end if;
 perform pg_advisory_xact_lock(hashtextextended('supplier-payment:'||request_id,0));
 payment_key:='supplierPayment:sp-'||request_id;
 ledger_id:='cl-sp-'||request_id;
 select value into old_payment from public.ecohub_kv where key=payment_key;
 if found then
  if old_payment->'requestPayload' is distinct from payload then raise exception 'Payment request already saved. Refresh before recording another payment.'; end if;
  return jsonb_build_object('payment',old_payment,'ledger',(select value from public.ecohub_kv where key='cashledger:'||ledger_id),'replayed',true);
 end if;
 amount:=(payload->>'amount')::numeric;
 if amount is null or amount<=0 or amount<>round(amount,2) or amount::text in ('NaN','Infinity','-Infinity') then raise exception 'Enter a positive amount with at most two decimal places'; end if;
 payment_date:=(payload->>'date')::date;
 if payment_date is null then raise exception 'Payment date required'; end if;
 if not exists(select 1 from public.ecohub_kv, jsonb_array_elements_text(value->'cashAccounts') a where key='settings:main' and a=account_name) then raise exception 'Choose a configured Finance account'; end if;
 select array_agg(distinct value) into ids from jsonb_array_elements_text(payload->'payableIds');
 expected_count:=coalesce(array_length(ids,1),0);
 if expected_count=0 or expected_count>200 then raise exception 'Select payable lines'; end if;
 -- Lock every selected payable in key order before checking balances.
 for row_record in select key,value from public.ecohub_kv where key=any(select 'payable:'||x from unnest(ids) x) order by key for update loop
  pay:=row_record.value;actual_count:=actual_count+1;
  if coalesce((pay->>'historicalSettled')::boolean,false) or coalesce((pay->>'archived')::boolean,false) or coalesce((pay->>'cancelled')::boolean,false) or pay->>'paymentStatus'='Fully Paid' then raise exception 'Selected payable is no longer open. Refresh and retry.'; end if;
  if supplier_group is not null then
   if pay->>'sourceType' is distinct from 'Supplier Document' or public.ecohub_supplier_group(pay) is distinct from supplier_group then raise exception 'Select payable lines from one supplier account';end if;
   if coalesce((pay->>'sourceReportedPaid')::boolean,false) or not (coalesce((pay->>'sourceMarkedDue')::boolean,false) or coalesce(nullif(pay->>'paymentDueDate','')::date <= (now() at time zone 'Asia/Manila')::date,false)) then raise exception 'Only currently due unpaid payables may be selected';end if;
   supplier:=case supplier_group when 'PACKAGING' then 'Packaging Supplier' when 'STRAW' then 'Straw Supplier' else 'Printed Cups Supplier' end;
  else
   if supplier is null then supplier:=coalesce(pay->>'supplierName','Supplier');end if;
   if supplier<>coalesce(pay->>'supplierName','Supplier') then raise exception 'Select lines from one supplier';end if;
  end if;
  owed:=greatest(0,coalesce((pay->>'remainingBalance')::numeric,(pay->>'totalSupplierCost')::numeric-coalesce((pay->>'amountPaid')::numeric,0)));
  total_owed:=total_owed+owed;
 end loop;
 if actual_count<>expected_count then raise exception 'Selected payable could not be found'; end if;
 if amount>total_owed then raise exception 'Payment exceeds the latest unpaid balance. Refresh and retry.'; end if;
 remaining:=amount;
 for row_record in select key,value from public.ecohub_kv where key=any(select 'payable:'||x from unnest(ids) x) order by nullif(value->>'paymentDueDate','') nulls last,key loop
  exit when remaining<=0;
  pay:=row_record.value;
  owed:=greatest(0,coalesce((pay->>'remainingBalance')::numeric,(pay->>'totalSupplierCost')::numeric-coalesce((pay->>'amountPaid')::numeric,0)));
  applied:=least(remaining,owed);
  if applied<=0 then continue; end if;
  pay:=pay||jsonb_build_object('amountPaid',coalesce((pay->>'amountPaid')::numeric,0)+applied,'remainingBalance',owed-applied,'paymentStatus',case when owed-applied=0 then 'Fully Paid' else 'Partially Paid' end,'lastPaymentDate',payment_date);
  update public.ecohub_kv set value=pay where key=row_record.key returning value into pay;
  updated_rows:=updated_rows||jsonb_build_array(pay);
  allocations:=allocations||jsonb_build_array(jsonb_build_object('payableId',pay->>'id','quotationNumber',coalesce(pay->>'referenceNumber',pay->>'quotationNumber',''),'product',pay->>'productName','amount',applied));
  remaining:=remaining-applied;
 end loop;
 payment:=jsonb_build_object('id','sp-'||request_id,'supplier',supplier,'supplierGroup',supplier_group,'paymentDate',payment_date,'batch','Selected Supplier Payables','amountPaid',amount,'method',payload->>'method','account',account_name,'referenceNumber',coalesce(payload->>'reference',''),'remarks',coalesce(payload->>'remarks',''),'relatedPayables',allocations,'ledgerEntryId',ledger_id,'createdAt',now(),'requestPayload',payload);
 ledger:=jsonb_build_object('id',ledger_id,'date',payment_date,'time',to_char(now() at time zone 'Asia/Manila','HH24:MI'),'transactionType','Supplier Payment','source','Supplier Payables','clientOrSupplier',supplier,'account',account_name,'cashIn',0,'cashOut',amount,'referenceNumber',coalesce(payload->>'reference',''),'remarks',coalesce(nullif(payload->>'remarks',''),'Supplier payment from Payables'),'supplierPaymentId','sp-'||request_id,'createdAt',now(),'history','[]'::jsonb);
 insert into public.ecohub_kv(key,value) values(payment_key,payment),('cashledger:'||ledger_id,ledger);
 return jsonb_build_object('payment',payment,'ledger',ledger,'payables',updated_rows,'replayed',false);
end;
$function$;

revoke all on function public.record_supplier_payment(jsonb) from public,anon;
grant execute on function public.record_supplier_payment(jsonb) to authenticated;
