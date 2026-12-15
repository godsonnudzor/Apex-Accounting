create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name varchar(150) not null check (length(trim(name)) > 0),
  currency varchar(10) not null default 'GHS',
  fiscal_year_start_month smallint not null default 1
    check (fiscal_year_start_month between 1 and 12),
  created_by bigint references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.companies (id, name)
values ('00000000-0000-0000-0000-000000000001', 'Apex Accounting')
on conflict (id) do nothing;

create table if not exists public.company_memberships (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id bigint not null references public.users(id) on delete cascade,
  role varchar(20) not null default 'employee'
    check (role in ('admin', 'employee')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);

alter table public.companies enable row level security;
alter table public.company_memberships enable row level security;
revoke all on public.companies, public.company_memberships from anon, authenticated;

insert into public.company_memberships (company_id, user_id, role)
select
  '00000000-0000-0000-0000-000000000001'::uuid,
  users.id,
  case when lower(users.role::text) = 'admin' then 'admin' else 'employee' end
from public.users
on conflict (company_id, user_id) do nothing;

do $$
declare
  table_name text;
  tenant_tables text[] := array[
    'accounting_audit_trail',
    'bank_reconciliation_lines',
    'bank_reconciliations',
    'cash_bank_accounts',
    'customer_invoices',
    'customer_invoice_lines',
    'customer_vat',
    'customers',
    'departments',
    'deposit_lines',
    'deposit_records',
    'employee_permissions',
    'employees',
    'journal_entries',
    'journal_lines',
    'leave_applications',
    'ledger_accounts',
    'ledger_groups',
    'payroll_entries',
    'payroll_runs',
    'payment_allocations',
    'payment_records',
    'supplier_bills',
    'supplier_bill_lines',
    'supplier_vat',
    'suppliers'
  ];
begin
  foreach table_name in array tenant_tables loop
    if to_regclass(format('public.%I', table_name)) is not null then
      execute format(
        'alter table public.%I add column if not exists company_id uuid not null default %L::uuid references public.companies(id)',
        table_name,
        '00000000-0000-0000-0000-000000000001'
      );
      execute format(
        'create index if not exists %I on public.%I (company_id)',
        table_name || '_company_id_idx',
        table_name
      );
    end if;
  end loop;
end
$$;

alter table public.departments
  drop constraint if exists departments_name_unique;
alter table public.departments
  add constraint departments_company_name_unique unique (company_id, name);

alter table public.employees
  drop constraint if exists employees_user_id_key;
alter table public.employees
  add constraint employees_company_user_unique unique (company_id, user_id);

alter table public.ledger_accounts
  drop constraint if exists ledger_accounts_code_key;
alter table public.ledger_accounts
  add constraint ledger_accounts_company_code_unique unique (company_id, code);

alter table public.ledger_groups
  drop constraint if exists ledger_groups_pkey;
alter table public.ledger_groups
  add constraint ledger_groups_pkey primary key (company_id, name);

alter table public.cash_bank_accounts
  drop constraint if exists cash_bank_accounts_account_name_key;
alter table public.cash_bank_accounts
  add constraint cash_bank_accounts_company_name_unique
  unique (company_id, account_name);

alter table public.employee_permissions
  drop constraint if exists employee_permissions_pkey;
alter table public.employee_permissions
  add constraint employee_permissions_pkey primary key (company_id, user_id);
alter table public.employee_permissions
  add column if not exists bank_reconciliation boolean not null default false,
  add column if not exists make_deposit boolean not null default false,
  add column if not exists deposit_history boolean not null default false,
  add column if not exists journal_entries boolean not null default false,
  add column if not exists balance_sheet boolean not null default false,
  add column if not exists profit_and_loss boolean not null default false,
  add column if not exists fixed_assets boolean not null default false,
  add column if not exists supplier_management boolean not null default false,
  add column if not exists customer_management boolean not null default false,
  add column if not exists supplier_bills boolean not null default false,
  add column if not exists customer_invoices boolean not null default false,
  add column if not exists supplier_payments boolean not null default false,
  add column if not exists customer_receipts boolean not null default false,
  add column if not exists ledger_accounts boolean not null default false,
  add column if not exists audit_trail boolean not null default false,
  add column if not exists payroll_liabilities boolean not null default false,
  add column if not exists employee_payroll boolean not null default false,
  add column if not exists cash_bank_accounts boolean not null default false,
  add column if not exists company_settings boolean not null default false,
  add column if not exists tax_analyzer boolean not null default false,
  add column if not exists supplier_aging boolean not null default false,
  add column if not exists customer_aging boolean not null default false;

update public.employee_permissions
set
  bank_reconciliation = write_cheque,
  make_deposit = write_cheque,
  deposit_history = write_cheque,
  journal_entries = write_cheque,
  balance_sheet = reports or write_cheque,
  profit_and_loss = reports or write_cheque,
  fixed_assets = write_cheque,
  supplier_management = write_cheque or bills or invoice,
  customer_management = write_cheque or bills or invoice,
  supplier_bills = bills,
  customer_invoices = invoice or bills,
  supplier_payments = write_cheque or bills,
  customer_receipts = invoice or bills,
  ledger_accounts = write_cheque,
  audit_trail = write_cheque,
  payroll_liabilities = salaries,
  employee_payroll = salaries,
  cash_bank_accounts = write_cheque,
  company_settings = false,
  tax_analyzer = tax_jurisdictions or user_scenarios,
  supplier_aging = write_cheque or bills,
  customer_aging = invoice or bills;

create table if not exists public.fixed_assets (
  id bigint generated by default as identity primary key,
  company_id uuid not null default '00000000-0000-0000-0000-000000000001'
    references public.companies(id) on delete cascade,
  asset_code varchar(50) not null,
  name varchar(200) not null,
  category varchar(100) not null,
  purchase_date date not null,
  purchase_cost numeric(14, 2) not null check (purchase_cost > 0),
  salvage_value numeric(14, 2) not null default 0
    check (salvage_value >= 0 and salvage_value <= purchase_cost),
  useful_life_months integer not null check (useful_life_months > 0),
  status varchar(20) not null default 'active'
    check (status in ('active', 'disposed')),
  disposal_date date,
  description text,
  created_by bigint references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fixed_assets_company_code_unique unique (company_id, asset_code),
  constraint fixed_assets_disposal_date_check
    check (disposal_date is null or disposal_date >= purchase_date),
  constraint fixed_assets_status_date_check
    check ((status = 'active' and disposal_date is null) or status = 'disposed')
);

create index if not exists fixed_assets_company_purchase_date_idx
  on public.fixed_assets (company_id, purchase_date desc);

create or replace function public.enforce_company_row_scope()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  request_company_id uuid;
begin
  request_company_id := nullif(
    current_setting('request.headers', true)::jsonb ->> 'x-company-id',
    ''
  )::uuid;

  if request_company_id is not null then
    if tg_op = 'INSERT'
      and new.company_id = '00000000-0000-0000-0000-000000000001'::uuid
    then
      new.company_id := request_company_id;
    elsif new.company_id <> request_company_id then
      raise exception 'Company scope mismatch' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

do $$
declare
  table_name text;
  tenant_tables text[] := array[
    'accounting_audit_trail',
    'bank_reconciliation_lines',
    'bank_reconciliations',
    'cash_bank_accounts',
    'customer_invoices',
    'customer_invoice_lines',
    'customer_vat',
    'customers',
    'departments',
    'deposit_lines',
    'deposit_records',
    'employee_permissions',
    'employees',
    'fixed_assets',
    'journal_entries',
    'journal_lines',
    'leave_applications',
    'ledger_accounts',
    'ledger_groups',
    'payroll_entries',
    'payroll_runs',
    'payment_allocations',
    'payment_records',
    'supplier_bills',
    'supplier_bill_lines',
    'supplier_vat',
    'suppliers'
  ];
begin
  foreach table_name in array tenant_tables loop
    execute format('drop trigger if exists enforce_company_row_scope on public.%I', table_name);
    execute format(
      'create trigger enforce_company_row_scope before insert or update on public.%I for each row execute function public.enforce_company_row_scope()',
      table_name
    );
    execute format('alter table public.%I enable row level security', table_name);
    execute format(
      'revoke all on public.%I from anon, authenticated',
      table_name
    );
  end loop;
end
$$;

do $$
declare
  table_name text;
  tenant_tables text[] := array[
    'accounting_audit_trail',
    'bank_reconciliation_lines',
    'bank_reconciliations',
    'cash_bank_accounts',
    'customer_invoices',
    'customer_invoice_lines',
    'customer_vat',
    'customers',
    'departments',
    'deposit_lines',
    'deposit_records',
    'employee_permissions',
    'employees',
    'fixed_assets',
    'journal_entries',
    'journal_lines',
    'leave_applications',
    'ledger_accounts',
    'ledger_groups',
    'payroll_entries',
    'payroll_runs',
    'payment_allocations',
    'payment_records',
    'supplier_bills',
    'supplier_bill_lines',
    'supplier_vat',
    'suppliers'
  ];
begin
  foreach table_name in array tenant_tables loop
    if exists (
      select 1
      from pg_attribute
      where attrelid = to_regclass(format('public.%I', table_name))
        and attname = 'id'
        and not attisdropped
    ) then
      execute format(
        'create unique index if not exists %I on public.%I (id, company_id)',
        table_name || '_company_id_pair_uidx',
        table_name
      );
    end if;
  end loop;
end
$$;

do $$
declare
  relationship record;
  existing_constraint record;
  constraint_name text;
  delete_action text;
  update_action text;
begin
  for relationship in
    select * from (values
      ('employees', 'employees_department_company_fk', 'department_id', 'departments'),
      ('payroll_entries', 'payroll_entries_run_company_fk', 'payroll_run_id', 'payroll_runs'),
      ('payroll_entries', 'payroll_entries_employee_company_fk', 'employee_id', 'employees'),
      ('journal_lines', 'journal_lines_entry_company_fk', 'journal_entry_id', 'journal_entries'),
      ('payment_records', 'payment_records_entry_company_fk', 'journal_entry_id', 'journal_entries'),
      ('payment_records', 'payment_records_customer_company_fk', 'customer_id', 'customers'),
      ('payment_records', 'payment_records_supplier_company_fk', 'supplier_id', 'suppliers'),
      ('payment_records', 'payment_records_cash_bank_company_fk', 'cash_bank_account_id', 'cash_bank_accounts'),
      ('supplier_vat', 'supplier_vat_supplier_company_fk', 'supplier_id', 'suppliers'),
      ('customer_vat', 'customer_vat_customer_company_fk', 'customer_id', 'customers'),
      ('supplier_bills', 'supplier_bills_supplier_company_fk', 'supplier_id', 'suppliers'),
      ('supplier_bill_lines', 'supplier_bill_lines_bill_company_fk', 'supplier_bill_id', 'supplier_bills'),
      ('supplier_bill_lines', 'supplier_bill_lines_account_company_fk', 'ledger_account_id', 'ledger_accounts'),
      ('customer_invoices', 'customer_invoices_customer_company_fk', 'customer_id', 'customers'),
      ('customer_invoices', 'customer_invoices_account_company_fk', 'receivable_account_id', 'ledger_accounts'),
      ('customer_invoice_lines', 'customer_invoice_lines_invoice_company_fk', 'customer_invoice_id', 'customer_invoices'),
      ('cash_bank_accounts', 'cash_bank_accounts_ledger_company_fk', 'ledger_account_id', 'ledger_accounts'),
      ('deposit_records', 'deposit_records_journal_company_fk', 'journal_entry_id', 'journal_entries'),
      ('deposit_records', 'deposit_records_account_company_fk', 'cash_bank_account_id', 'cash_bank_accounts'),
      ('deposit_lines', 'deposit_lines_deposit_company_fk', 'deposit_id', 'deposit_records'),
      ('deposit_lines', 'deposit_lines_payment_company_fk', 'payment_record_id', 'payment_records'),
      ('bank_reconciliations', 'bank_reconciliations_account_company_fk', 'cash_bank_account_id', 'cash_bank_accounts'),
      ('bank_reconciliation_lines', 'bank_reconciliation_lines_reconciliation_company_fk', 'reconciliation_id', 'bank_reconciliations'),
      ('bank_reconciliation_lines', 'bank_reconciliation_lines_journal_line_company_fk', 'journal_line_id', 'journal_lines'),
      ('journal_entries', 'journal_entries_supplier_bill_company_fk', 'supplier_bill_id', 'supplier_bills'),
      ('journal_entries', 'journal_entries_customer_invoice_company_fk', 'customer_invoice_id', 'customer_invoices'),
      ('payment_allocations', 'payment_allocations_payment_company_fk', 'payment_record_id', 'payment_records'),
      ('payment_allocations', 'payment_allocations_invoice_company_fk', 'customer_invoice_id', 'customer_invoices'),
      ('payment_allocations', 'payment_allocations_bill_company_fk', 'supplier_bill_id', 'supplier_bills'),
      ('accounting_audit_trail', 'accounting_audit_trail_entry_company_fk', 'entry_id', 'journal_entries')
    ) as relations(child_table, constraint_name, child_column, parent_table)
  loop
    if to_regclass(format('public.%I', relationship.child_table)) is not null
      and to_regclass(format('public.%I', relationship.parent_table)) is not null
    then
      constraint_name := relationship.constraint_name;
      delete_action := '';
      update_action := '';

      for existing_constraint in
        select conname, confdeltype, confupdtype
        from pg_constraint
        where conrelid = to_regclass(format('public.%I', relationship.child_table))
          and confrelid = to_regclass(format('public.%I', relationship.parent_table))
          and contype = 'f'
      loop
        if constraint_name = relationship.constraint_name then
          constraint_name := existing_constraint.conname;
          delete_action := case existing_constraint.confdeltype
            when 'c' then ' on delete cascade'
            when 'r' then ' on delete restrict'
            when 'n' then format(' on delete set null (%I)', relationship.child_column)
            when 'd' then format(' on delete set default (%I)', relationship.child_column)
            else ''
          end;
          update_action := case existing_constraint.confupdtype
            when 'c' then ' on update cascade'
            when 'r' then ' on update restrict'
            when 'n' then format(' on update set null (%I)', relationship.child_column)
            when 'd' then format(' on update set default (%I)', relationship.child_column)
            else ''
          end;
        end if;
        execute format(
          'alter table public.%I drop constraint %I',
          relationship.child_table,
          existing_constraint.conname
        );
      end loop;

      if not exists (
        select 1
        from pg_constraint
        where conrelid = to_regclass(format('public.%I', relationship.child_table))
          and conname = constraint_name
      ) then
        execute format(
          'alter table public.%I add constraint %I foreign key (%I, company_id) references public.%I (id, company_id)%s%s',
          relationship.child_table,
          constraint_name,
          relationship.child_column,
          relationship.parent_table,
          delete_action,
          update_action
        );
      end if;
    end if;
  end loop;

  if not exists (
    select 1 from pg_constraint
    where conname = 'employees_user_company_fk'
  ) then
    alter table public.employees
      add constraint employees_user_company_fk
      foreign key (company_id, user_id)
      references public.company_memberships(company_id, user_id);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'employee_permissions_member_company_fk'
  ) then
    alter table public.employee_permissions
      add constraint employee_permissions_member_company_fk
      foreign key (company_id, user_id)
      references public.company_memberships(company_id, user_id);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'leave_applications_member_company_fk'
  ) then
    alter table public.leave_applications
      add constraint leave_applications_member_company_fk
      foreign key (company_id, user_id)
      references public.company_memberships(company_id, user_id);
  end if;
end
$$;
