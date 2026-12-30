create or replace function public.record_marcky_owner_distribution(payload jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare
 payout_id text:=payload->>'id'; ledger_id text:=payload->>'ledgerEntryId'; period_key text:=payload->>'period';
 source_account text:=payload->>'account'; paid_date date; amount numeric; policy jsonb; target numeric; legacy_paid numeric; recorded_paid numeric;
 previous jsonb; saved_ledger jsonb; payout jsonb; ledger jsonb; settings jsonb; stamp timestamptz:=now();
begin
 if auth.uid() is null or not exists(select 1 from public.ecohub_internal_users where user_id=auth.uid()) then raise exception 'Internal access required' using errcode='42501'; end if;
 if coalesce(payout_id,'') !~ '^[a-zA-Z0-9_-]{1,128}$' or coalesce(ledger_id,'') !~ '^[a-zA-Z0-9_-]{1,128}$' then raise exception 'Invalid payment reference'; end if;
 if coalesce(period_key,'') !~ '^\d{4}-(0[1-9]|1[0-2])$' or period_key<'2026-11' then raise exception 'Choose a valid salary period from November 2026'; end if;
 if coalesce(payload->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Choose a payment date'; end if;
 paid_date:=(payload->>'date')::date;amount:=(payload->>'amount')::numeric;
 if amount is null or amount<=0 or amount<>round(amount,2) then raise exception 'Enter a positive payment amount with at most two decimal places'; end if;
 perform pg_advisory_xact_lock(hashtextextended('profit-payout:'||payout_id,0));
 perform pg_advisory_xact_lock(hashtextextended('marcky-owner:'||period_key,0));
 select value into previous from public.ecohub_kv where key='profit_payout:'||payout_id;
 if previous is not null then
  select value into saved_ledger from public.ecohub_kv where key='cashledger:'||ledger_id;
  if previous->>'beneficiaryKey'='marky_owner' and previous->>'period'=period_key and previous->>'ledgerEntryId'=ledger_id and previous->>'account'=source_account and previous->>'date'=paid_date::text and (previous->>'amount')::numeric=amount
    and saved_ledger->>'profitPayoutId'=payout_id and (saved_ledger->>'cashOut')::numeric=amount and saved_ledger->>'account'=source_account then
   return jsonb_build_object('payout',previous,'ledger',saved_ledger,'reused',true);
  end if;
  raise exception 'Payment reference already exists with different details';
 end if;
 if exists(select 1 from public.ecohub_kv where key='cashledger:'||ledger_id) then raise exception 'Finance reference already exists'; end if;
 select value into settings from public.ecohub_kv where key='settings:main';
 if not exists(select 1 from jsonb_array_elements_text(coalesce(settings->'cashAccounts','[]'::jsonb)) a where a=source_account) then raise exception 'Choose a configured Finance account'; end if;
 select value into policy from public.ecohub_kv where key='profit_policy:owner_settlement';
 target:=case when period_key='2026-11' then 4500 when period_key>=coalesce(policy->>'markyStartPeriod','2026-12') then coalesce((policy->>'markyMonthlyAmount')::numeric,7500) else 6000 end;
 select coalesce(sum((value->>'amount')::numeric),0) into legacy_paid from public.ecohub_kv
 where key like 'owner_salary:%' and left(coalesce(value->>'date',''),7)=period_key and lower(coalesce(value->>'owner','rence')) in ('rence','renz');
 target:=greatest(target,legacy_paid);
 select coalesce(sum((value->>'amount')::numeric),0) into recorded_paid from public.ecohub_kv
 where key like 'profit_payout:%' and value->>'beneficiaryKey'='marky_owner' and value->>'period'=period_key;
 -- Legacy salary records already linked to a newer payout are counted only once.
 select coalesce(sum((o.value->>'amount')::numeric),0) into legacy_paid from public.ecohub_kv o
 where o.key like 'owner_salary:%' and left(coalesce(o.value->>'date',''),7)=period_key and lower(coalesce(o.value->>'owner','rence')) in ('rence','renz')
 and not exists(select 1 from public.ecohub_kv p where p.key like 'profit_payout:%' and p.value->>'beneficiaryKey'='marky_owner' and coalesce(o.value->>'ledgerEntryId','')<>'' and p.value->>'ledgerEntryId'=o.value->>'ledgerEntryId');
 if amount>target-recorded_paid-legacy_paid then raise exception 'Payment exceeds remaining Marcky allocation: %',greatest(0,target-recorded_paid-legacy_paid); end if;
 payout:=jsonb_build_object('id',payout_id,'period',period_key,'beneficiaryKey','marky_owner','beneficiaryName','Marcky — charged to Rence','amount',amount,'date',paid_date::text,'account',source_account,
  'referenceNumber',coalesce(payload->>'referenceNumber',''),'remarks',coalesce(payload->>'remarks',''),'ledgerEntryId',ledger_id,'createdAt',stamp,
  'allocationScope','owner_distribution','chargedTo','Rence','companyExpense',false,'liabilityRepayment',false,
  'calculationSnapshot',coalesce(payload->'calculationSnapshot','{}'::jsonb)||jsonb_build_object('renceSalary',target,'targetAllocation',target));
 ledger:=jsonb_build_object('id',ledger_id,'date',paid_date::text,'time',to_char(stamp at time zone 'Asia/Manila','HH24:MI'),'transactionType','Owner Withdrawal',
  'source','Profit Distribution — Marcky (Rence share)','referenceNumber',coalesce(payload->>'referenceNumber',''),'clientOrSupplier','Marcky','account',source_account,
  'cashIn',0,'cashOut',amount,'remarks',coalesce(nullif(payload->>'remarks',''),'Marcky payment charged to Rence after profit allocation'),
  'createdAt',stamp,'recordedBy',auth.uid()::text,'history','[]'::jsonb,'profitPayoutId',payout_id,'profitPeriod',period_key,'allocationScope','owner_distribution','chargedTo','Rence','companyExpense',false);
 insert into public.ecohub_kv(key,value) values ('profit_payout:'||payout_id,payout),('cashledger:'||ledger_id,ledger);
 return jsonb_build_object('payout',payout,'ledger',ledger,'reused',false,'remaining',target-recorded_paid-legacy_paid-amount);
end;
$function$;
revoke all on function public.record_marcky_owner_distribution(jsonb) from public,anon;
grant execute on function public.record_marcky_owner_distribution(jsonb) to authenticated;
