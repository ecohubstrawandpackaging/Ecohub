insert into public.ecohub_kv(key,value)
select 'auditArchive:salary-month-start-20261230:policy',jsonb_build_object('value',value,'archivedAt',now(),'reason','Owner changed salary recognition to first day of each month') from public.ecohub_kv where key='profit_policy:owner_settlement' on conflict(key) do nothing;
update public.ecohub_kv set value=value||jsonb_build_object('maryAnnSchedule','month_start','source','Owner requested first-day monthly Mary Ann salary payable to Lance','updatedAt',now()) where key='profit_policy:owner_settlement';
create or replace function public.ensure_owner_salary_monthend()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare
 policy jsonb; period_start date; posting_date date; local_today date:=(now() at time zone 'Asia/Manila')::date;
 period_key text; expense_id text; saved_expense jsonb; existing_salary text; created_count int:=0; review_count int:=0;
begin
 if current_user not in ('postgres','supabase_admin') and not exists(select 1 from public.ecohub_internal_users where user_id=auth.uid()) then
  raise exception 'Internal access required' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('ecohub-owner-salary-monthend',0));
 select value into policy from public.ecohub_kv where key='profit_policy:owner_settlement';
 if policy is null or coalesce((policy->>'enabled')::boolean,false)=false then return jsonb_build_object('created',0,'review',0); end if;
 if coalesce(policy->>'maryAnnStartPeriod','') !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Invalid salary start period'; end if;
 if coalesce((policy->>'maryAnnMonthlyAmount')::numeric,0)<=0 then raise exception 'Invalid monthly salary amount'; end if;
 period_start:=(policy->>'maryAnnStartPeriod'||'-01')::date;
 while period_start<=local_today loop
  posting_date:=period_start;
  exit when posting_date>local_today;
  period_key:=to_char(period_start,'YYYY-MM');expense_id:='mary-ann-lance-'||period_key;
  select value into saved_expense from public.ecohub_kv where key='expense:'||expense_id;
  if saved_expense is null then
   select key into existing_salary from public.ecohub_kv
   where key like 'expense:%' and left(coalesce(value->>'date',''),7)=period_key
    and coalesce((value->>'amount')::numeric,0)>0
    and concat_ws(' ',value->>'payee',value->>'description') ~* '\m(mary[[:space:]]*ann|anne?)\M'
    and concat_ws(' ',value->>'category',value->>'description') ~* '(salary|wage)'
   order by key limit 1;
   if existing_salary is not null then
    insert into public.ecohub_kv(key,value) values ('owner_salary_review:'||period_key,jsonb_build_object('period',period_key,'existingExpenseKey',existing_salary,'reason','Existing Mary Ann / Ann salary found; verify funding before adding a Lance payable','createdAt',now())) on conflict(key) do nothing;
    review_count:=review_count+1;
    period_start:=(period_start+interval '1 month')::date;continue;
   end if;
   saved_expense:=jsonb_build_object('id',expense_id,'date',posting_date::text,'recognitionPeriod',period_key,
    'category','Salaries and Wages','description','Mary Ann monthly salary — payable to Lance','payee','Mary Ann',
    'amount',(policy->>'maryAnnMonthlyAmount')::numeric,'method','Owner Advance','account','Advanced by Lance',
    'allocationScope','company_general','fundingSource','owner_advance','reimbursementTo','Lance',
    'recurringPolicyId','mary_ann_salary','nonCashAccrual',true,'createdAt',now());
   insert into public.ecohub_kv(key,value) values ('expense:'||expense_id,saved_expense) on conflict(key) do nothing;
   created_count:=created_count+1;
  end if;
  insert into public.ecohub_kv(key,value) values ('owner_payable:'||expense_id,jsonb_build_object(
   'id',expense_id,'creditor','Lance','sourceType','Mary Ann Salary Advance','expenseId',expense_id,
   'period',period_key,'date',posting_date::text,'amount',(saved_expense->>'amount')::numeric,
   'settlementBeneficiaryKey','lance_reimbursement','paymentBasis','Confirmed profit_payout records for this period',
   'createdAt',now())) on conflict(key) do nothing;
  period_start:=(period_start+interval '1 month')::date;
 end loop;
 return jsonb_build_object('created',created_count,'review',review_count,'asOf',local_today);
end;
$function$;
revoke all on function public.ensure_owner_salary_monthend() from public,anon;
grant execute on function public.ensure_owner_salary_monthend() to authenticated;

-- Daily retry at 00:05 Asia/Manila; each month is due starting day one.
select cron.schedule('ecohub-mary-ann-monthend','5 16 * * *','select public.ensure_owner_salary_monthend();');
