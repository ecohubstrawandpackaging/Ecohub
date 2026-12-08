-- Atomic cup-stock bulk import. Existing RLS and internal membership apply.
create or replace function public.import_cup_stock(p_batch text,p_mode text,p_rows jsonb,p_expected jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 current_snapshot jsonb; previous jsonb; item jsonb; result_rows jsonb; archive_key text;
 payload_hash text; affected integer; total numeric;
begin
 if auth.uid() is null or not public.is_ecohub_internal() then raise exception 'Internal EcoHub access required'; end if;
 if p_batch is null or p_batch !~ '^[A-Za-z0-9_-]{8,90}$' then raise exception 'Invalid import batch'; end if;
 if p_mode is null or p_mode not in ('add','replace') then raise exception 'Invalid import mode'; end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'Import rows must be an array'; end if;
 if jsonb_array_length(p_rows)<1 or jsonb_array_length(p_rows)>1000 then raise exception 'Import 1 to 1000 rows at a time'; end if;
 if p_expected is null or jsonb_typeof(p_expected)<>'object' then raise exception 'Current inventory snapshot is required'; end if;
 archive_key='auditArchive:cupstock-import:'||p_batch;
 payload_hash=md5(p_mode||p_rows::text);
 perform pg_advisory_xact_lock(hashtextextended('ecohub-cupstock-import',0));
 select value into previous from ecohub_kv where key=archive_key;
 if previous is not null then
  if previous->>'payloadHash' is distinct from payload_hash then raise exception 'This batch was already used with different rows. Refresh inventory.'; end if;
  select coalesce(jsonb_agg(value order by key),'[]'::jsonb) into result_rows from ecohub_kv where key like 'cupstock:%';
  return jsonb_build_object('records',result_rows,'replayed',true);
 end if;
 perform 1 from ecohub_kv where key like 'cupstock:%' for update;
 select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into current_snapshot from ecohub_kv where key like 'cupstock:%';
 if current_snapshot is distinct from p_expected then raise exception 'Cup inventory changed while importing. Refresh and review the new count.'; end if;
 if (select count(distinct x->>'id') from jsonb_array_elements(p_rows) x)<>jsonb_array_length(p_rows) then raise exception 'Duplicate or missing stock IDs'; end if;
 for item in select * from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(item)<>'object' or coalesce(item->>'id','') !~ '^[A-Za-z0-9_-]{1,160}$' or length(trim(coalesce(item->>'client','')))=0 then raise exception 'Each cup row needs a valid ID and client'; end if;
  if jsonb_typeof(item->'quantityAdded') is distinct from 'number' or (item->>'quantityAdded')::numeric<=0 or trunc((item->>'quantityAdded')::numeric)<>(item->>'quantityAdded')::numeric then raise exception 'Cup quantity must be a positive whole number'; end if;
  if jsonb_typeof(item->'unitCost') is distinct from 'number' or (item->>'unitCost')::numeric<0 then raise exception 'Unit cost must be a nonnegative number'; end if;
  if coalesce(item->>'quantityReleased','0')::numeric<>0 then raise exception 'Imported counts must start with zero released quantity'; end if;
  if coalesce(item->>'location','') not in ('Stock Room','Office','Stock Room + Office','To Confirm') then raise exception 'Choose a valid stock location'; end if;
  if coalesce(item->>'dateAdded','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Count date is required'; end if;
  perform (item->>'dateAdded')::date;
  if (coalesce(item->>'cupSize','') in ('','Unspecified') or (item->>'unitCost')::numeric=0 or coalesce(item->>'productCode','')='' or item->>'location'='To Confirm') and item->>'needsReview' is distinct from 'true' then raise exception 'Incomplete rows must be flagged for review'; end if;
  if exists(select 1 from ecohub_kv where key='cupstock:'||(item->>'id')) then raise exception 'Stock ID already exists; refresh before importing'; end if;
 end loop;
 if p_mode='replace' and exists(
  select 1 from ecohub_kv q cross join lateral jsonb_array_elements(case when jsonb_typeof(q.value->'items')='array' then q.value->'items' else '[]'::jsonb end) i
  where q.key like 'quotation:%' and (current_snapshot ? ('cupstock:'||(i->>'cupStockId')) or current_snapshot ? ('cupstock:'||(i->>'_cupStockDeductedId')))
 ) then raise exception 'Existing cup records are linked to quotations. Adjust those records instead of replacing them.'; end if;
 insert into ecohub_kv(key,value) values(archive_key,jsonb_build_object('type','Cup stock bulk import','batch',p_batch,'mode',p_mode,'payloadHash',payload_hash,'before',current_snapshot,'imported',p_rows,'createdAt',now(),'actor',auth.uid()));
 if p_mode='replace' then delete from ecohub_kv where key like 'cupstock:%'; end if;
 insert into ecohub_kv(key,value) select 'cupstock:'||(x->>'id'),x from jsonb_array_elements(p_rows) x;
 select coalesce(jsonb_agg(value order by key),'[]'::jsonb) into result_rows from ecohub_kv where key like 'cupstock:%';
 return jsonb_build_object('records',result_rows,'replayed',false);
end;
$$;
revoke all on function public.import_cup_stock(text,text,jsonb,jsonb) from public,anon;
grant execute on function public.import_cup_stock(text,text,jsonb,jsonb) to authenticated;
