begin;
do $guard$ begin
 if exists(select 1 from public.ecohub_kv where key like 'profit_payout:%' and value->>'beneficiaryKey'='lance_reimbursement' and coalesce((value->>'amount')::numeric,0)>0) then
  raise exception 'A confirmed reimbursement exists; preserve its expense and payment history before removal';
 end if;
end $guard$;
insert into public.ecohub_kv(key,value)
select 'auditArchive:manual-salary-20261230:'||key,jsonb_build_object('originalKey',key,'value',value,'archivedAt',now(),'reason','Owner removed automatic Mary Ann expense and reimbursement; salary will be encoded manually')
from public.ecohub_kv where key='profit_policy:owner_settlement'
 or (key like 'expense:%' and value->>'recurringPolicyId'='mary_ann_salary')
 or (key like 'owner_payable:mary-ann-lance-%' and value->>'sourceType'='Mary Ann Salary Advance')
on conflict(key) do nothing;
update public.ecohub_kv set value=value||jsonb_build_object(
 'enabled',false,'maryAnnSchedule','manual','ownerSplitStartPeriod','2026-12',
 'lanceOwnerPct',65,'renceOwnerPct',35,'marketingPct',10,'payableReservePct',10,
 'updatedAt',now(),'source','Owner confirmed manual salary entry and 65/35 owner split after marketing and payable reserves'
) where key='profit_policy:owner_settlement';
select cron.unschedule(jobid) from cron.job where jobname='ecohub-mary-ann-monthend';
delete from public.ecohub_kv where key like 'owner_payable:mary-ann-lance-%' and value->>'sourceType'='Mary Ann Salary Advance';
delete from public.ecohub_kv where key like 'expense:%' and value->>'recurringPolicyId'='mary_ann_salary';
commit;
