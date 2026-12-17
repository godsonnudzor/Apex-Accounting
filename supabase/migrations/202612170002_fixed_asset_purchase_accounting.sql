create or replace function public.ensure_fixed_asset_control_ledger(
  p_company_id uuid
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_account_id bigint;
  v_code text;
  v_suffix integer;
  v_request_headers text;
  v_company_scope_changed boolean := false;
begin
  v_request_headers := current_setting('request.headers', true);
  if v_request_headers is not null then
    perform set_config(
      'request.headers',
      jsonb_set(
        coalesce(nullif(v_request_headers, '')::jsonb, '{}'::jsonb),
        '{x-company-id}',
        to_jsonb(p_company_id::text),
        true
      )::text,
      true
    );
    v_company_scope_changed := true;
  end if;

  insert into public.ledger_groups (
    company_id, name, account_type, asset_category
  ) values (p_company_id, 'Fixed Assets', 'asset', 'fixed')
  on conflict (company_id, name) do update
    set account_type = excluded.account_type,
        asset_category = excluded.asset_category;

  select id
    into v_account_id
    from public.ledger_accounts
   where company_id = p_company_id
     and account_type = 'asset'
     and group_ledger = 'Fixed Assets'
   order by id
   limit 1;

  if v_account_id is not null then
    if v_company_scope_changed then
      perform set_config('request.headers', v_request_headers, true);
    end if;
    return;
  end if;

  v_suffix := 0;
  loop
    v_code := case
      when v_suffix = 0 then 'FA-CONTROL'
      else 'FA-CONTROL-' || v_suffix
    end;
    begin
      insert into public.ledger_accounts (
        company_id, code, name, account_type, group_ledger
      ) values (
        p_company_id, v_code, 'Fixed Assets', 'asset', 'Fixed Assets'
      )
      returning id into v_account_id;
      exit;
    exception when unique_violation then
      v_suffix := v_suffix + 1;
    end;
  end loop;
  if v_company_scope_changed then
    perform set_config('request.headers', v_request_headers, true);
  end if;
end
$$;

revoke all on function public.ensure_fixed_asset_control_ledger(uuid)
  from public, anon, authenticated;

create or replace function public.create_fixed_asset_control_ledger_for_company()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.ensure_fixed_asset_control_ledger(new.id);
  return new;
end
$$;

drop trigger if exists create_fixed_asset_control_ledger
  on public.companies;
create trigger create_fixed_asset_control_ledger
  after insert on public.companies
  for each row execute function public.create_fixed_asset_control_ledger_for_company();

do $$
declare
  v_company record;
begin
  for v_company in select id from public.companies loop
    perform public.ensure_fixed_asset_control_ledger(v_company.id);
  end loop;
end
$$;

revoke all on function public.create_fixed_asset_control_ledger_for_company()
  from public, anon, authenticated;

alter table public.fixed_assets
  add column if not exists ledger_account_id bigint,
  add column if not exists purchase_supplier_bill_id bigint,
  add column if not exists purchase_supplier_bill_line_id bigint,
  add column if not exists purchase_payment_record_id bigint;

alter table public.supplier_bill_lines
  add column if not exists asset_code varchar(50),
  add column if not exists asset_name varchar(200),
  add column if not exists asset_category varchar(100),
  add column if not exists asset_salvage_value numeric(14, 2) not null default 0
    check (asset_salvage_value >= 0),
  add column if not exists asset_useful_life_months integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'fixed_assets_ledger_account_company_fk'
       and conrelid = 'public.fixed_assets'::regclass
  ) then
    alter table public.fixed_assets
      add constraint fixed_assets_ledger_account_company_fk
      foreign key (ledger_account_id, company_id)
      references public.ledger_accounts(id, company_id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'fixed_assets_supplier_bill_company_fk'
       and conrelid = 'public.fixed_assets'::regclass
  ) then
    alter table public.fixed_assets
      add constraint fixed_assets_supplier_bill_company_fk
      foreign key (purchase_supplier_bill_id, company_id)
      references public.supplier_bills(id, company_id)
      on delete cascade;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'fixed_assets_supplier_bill_line_company_fk'
       and conrelid = 'public.fixed_assets'::regclass
  ) then
    alter table public.fixed_assets
      add constraint fixed_assets_supplier_bill_line_company_fk
      foreign key (purchase_supplier_bill_line_id, company_id)
      references public.supplier_bill_lines(id, company_id)
      on delete cascade;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'fixed_assets_payment_record_company_fk'
       and conrelid = 'public.fixed_assets'::regclass
  ) then
    alter table public.fixed_assets
      add constraint fixed_assets_payment_record_company_fk
      foreign key (purchase_payment_record_id, company_id)
      references public.payment_records(id, company_id)
      on delete cascade;
  end if;

  alter table public.fixed_assets
    drop constraint if exists fixed_assets_purchase_source_check;
  alter table public.fixed_assets
    add constraint fixed_assets_purchase_source_check
    check (
      (purchase_supplier_bill_line_id is null or purchase_supplier_bill_id is not null)
      and (
        purchase_payment_record_id is null
        or (
          purchase_supplier_bill_id is null
          and purchase_supplier_bill_line_id is null
        )
      )
    );

  alter table public.fixed_assets
    drop constraint if exists fixed_assets_purchase_ledger_check;
  alter table public.fixed_assets
    add constraint fixed_assets_purchase_ledger_check
    check (
      (
        purchase_supplier_bill_id is null
        and purchase_supplier_bill_line_id is null
        and purchase_payment_record_id is null
      )
      or ledger_account_id is not null
    );
end
$$;

create index if not exists fixed_assets_ledger_account_idx
  on public.fixed_assets(company_id, ledger_account_id);
create index if not exists fixed_assets_purchase_supplier_bill_idx
  on public.fixed_assets(company_id, purchase_supplier_bill_id);
create index if not exists fixed_assets_purchase_supplier_bill_line_idx
  on public.fixed_assets(company_id, purchase_supplier_bill_line_id);
create unique index if not exists fixed_assets_supplier_bill_line_unique
  on public.fixed_assets(company_id, purchase_supplier_bill_line_id)
  where purchase_supplier_bill_line_id is not null;
create index if not exists fixed_assets_purchase_payment_idx
  on public.fixed_assets(company_id, purchase_payment_record_id);
