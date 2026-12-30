create or replace function public.ecohub_unify_partner_account()
returns trigger language plpgsql security invoker set search_path=public,pg_temp
as $function$
begin
 if new.key='settings:main' and jsonb_typeof(new.value->'cashAccounts')='array' then
  new.value:=jsonb_set(new.value,'{cashAccounts}',coalesce((
   select jsonb_agg(to_jsonb(account_name) order by first_position) from (
    select case when account_name='Partner - BDO' then 'Partner - Balance' else account_name end account_name,min(position) first_position
    from jsonb_array_elements_text(new.value->'cashAccounts') with ordinality a(account_name,position)
    group by case when account_name='Partner - BDO' then 'Partner - Balance' else account_name end
   ) accounts),'[]'::jsonb));
 elsif new.key like 'quotation:%' and jsonb_typeof(new.value->'payments')='array' then
  new.value:=jsonb_set(new.value,'{payments}',coalesce((select jsonb_agg(case when p->>'account'='Partner - BDO' then jsonb_set(p,'{account}','"Partner - Balance"'::jsonb) else p end order by position) from jsonb_array_elements(new.value->'payments') with ordinality a(p,position)),'[]'::jsonb));
 elsif (new.key like 'cashledger:%' or new.key like 'profit_payout:%' or new.key like 'expense:%' or new.key like 'supplierpayment:%') and new.value->>'account'='Partner - BDO' then
  new.value:=jsonb_set(new.value,'{account}','"Partner - Balance"'::jsonb);
 end if;
 return new;
end;
$function$;
revoke all on function public.ecohub_unify_partner_account() from public,anon;
create trigger b_ecohub_unify_partner_account before insert or update on public.ecohub_kv for each row execute function public.ecohub_unify_partner_account();

-- Keep originals for audit. No payment amounts, dates, or ledger links are changed.
insert into public.ecohub_kv(key,value)
select 'auditArchive:partner-account-unify-20261230:'||key,jsonb_build_object('originalKey',key,'value',value,'archivedAt',now(),'reason','Owner consolidated Lance collection accounts into Partner - Balance')
from public.ecohub_kv
where (key='settings:main' or key='profit_policy:owner_settlement' or ((key like 'quotation:%' or key like 'cashledger:%' or key like 'profit_payout:%' or key like 'expense:%' or key like 'supplierpayment:%') and value::text like '%Partner - BDO%'))
on conflict(key) do nothing;

update public.ecohub_kv set value=value
where key='settings:main' or ((key like 'quotation:%' or key like 'cashledger:%' or key like 'profit_payout:%' or key like 'expense:%' or key like 'supplierpayment:%') and value::text like '%Partner - BDO%');
update public.ecohub_kv set value=value||jsonb_build_object('lanceAccounts',jsonb_build_array('Partner - Balance'),'lanceAccountMappingConfirmed',true,'updatedAt',now()) where key='profit_policy:owner_settlement';
