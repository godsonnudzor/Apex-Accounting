drop function if exists public.update_supplier_bill_transaction(
  bigint, bigint, varchar, date, date, varchar, varchar, varchar,
  numeric, numeric, numeric, numeric, boolean, text, jsonb
);

create or replace function public.update_supplier_bill_transaction(
  p_supplier_bill_id bigint,
  p_supplier_id bigint,
  p_document_type varchar,
  p_bill_date date,
  p_due_date date,
  p_reference varchar,
  p_payment_terms varchar,
  p_currency varchar,
  p_subtotal numeric,
  p_discount_amount numeric,
  p_tax_amount numeric,
  p_total_amount numeric,
  p_bill_received boolean,
  p_memo text,
  p_lines jsonb,
  p_actor_id bigint,
  p_actor_name text,
  p_page text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_bill public.supplier_bills%rowtype;
  v_entry_id bigint;
  v_entry_status varchar(20);
  v_payable_account record;
  v_unclassified_account record;
  v_line jsonb;
  v_line_amount numeric(14, 2);
  v_line_account_id bigint;
  v_line_memo text;
  v_line_account record;
  v_journal_line record;
  v_line_subtotal numeric(14, 2) := 0;
  v_paid_amount numeric(14, 2) := 0;
  v_bill_snapshot jsonb;
  v_previous jsonb;
  v_next jsonb;
begin
  select *
    into v_bill
    from public.supplier_bills
   where id = p_supplier_bill_id
   for update;
  if not found then
    raise exception 'Supplier transaction not found';
  end if;

  if v_bill.supplier_id <> p_supplier_id
     or v_bill.document_type <> p_document_type
     or upper(v_bill.currency) <> upper(p_currency) then
    raise exception 'Supplier, transaction type, and currency cannot be changed';
  end if;
  if v_bill.document_type = 'bill' then
    select coalesce(sum(allocation.amount), 0)
      into v_paid_amount
      from public.payment_allocations as allocation
      join public.payment_records as payment
        on payment.id = allocation.payment_record_id
      join public.journal_entries as payment_entry
        on payment_entry.id = payment.journal_entry_id
     where allocation.supplier_bill_id = p_supplier_bill_id
       and payment.settlement_type = 'supplier_payment'
       and payment_entry.status = 'posted';
    if v_paid_amount >= v_bill.total_amount then
      raise exception 'Fully paid supplier bills cannot be edited';
    end if;
    if v_paid_amount >= p_total_amount then
      raise exception 'Updated bill total must be greater than the amount already paid';
    end if;
  elsif exists (
    select 1
      from public.payment_allocations as allocation
     where allocation.supplier_bill_id = p_supplier_bill_id
  ) then
    raise exception 'Supplier transactions with payment allocations cannot be edited';
  end if;
  if p_bill_date is null
     or p_subtotal < 0
     or p_discount_amount < 0
     or p_tax_amount < 0
     or p_discount_amount > p_subtotal
     or p_total_amount <= 0
     or round(p_subtotal - p_discount_amount + p_tax_amount, 2) <> p_total_amount then
    raise exception 'Supplier transaction amounts or dates are invalid';
  end if;
  if jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) < 1
     or jsonb_array_length(p_lines) > 100 then
    raise exception 'Add between 1 and 100 transaction lines';
  end if;

  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    v_line_amount := (v_line->>'amount')::numeric(14, 2);
    if v_line_amount <= 0 then
      raise exception 'Every transaction line must have an amount greater than zero';
    end if;
    v_line_subtotal := v_line_subtotal + v_line_amount;
    if nullif(v_line->>'ledgerAccountId', '') is not null then
      v_line_account_id := (v_line->>'ledgerAccountId')::bigint;
      select id
        into v_line_account
        from public.ledger_accounts
       where id = v_line_account_id
         and is_active = true
         and account_type = 'expense';
      if not found then
        raise exception 'Choose active expense ledger accounts for all assigned transaction lines';
      end if;
    end if;
  end loop;
  if round(v_line_subtotal, 2) <> p_subtotal then
    raise exception 'Transaction subtotal does not match its lines';
  end if;

  select id, status
    into v_entry_id, v_entry_status
    from public.journal_entries
   where supplier_bill_id = p_supplier_bill_id
   for update;
  if v_entry_id is null then
    raise exception 'Supplier transaction journal entry not found';
  end if;
  if v_entry_status <> 'posted' then
    raise exception 'Supplier transaction journal entry is not posted';
  end if;

  select code, name
    into v_payable_account
    from public.ledger_accounts
   where account_type = 'liability'
     and group_ledger = 'Account Payable'
     and is_active = true
   order by id
   limit 1;
  if not found then
    raise exception 'An active Accounts Payable ledger account is required';
  end if;

  select code, name
    into v_unclassified_account
    from public.ledger_accounts
   where code = 'EXP-UNCLASSIFIED'
      or name = 'Unclassified supplier expense'
   order by id
   limit 1;
  if not found then
    raise exception 'Unclassified supplier expense ledger account is required';
  end if;

  select to_jsonb(bill) || jsonb_build_object(
    'lines',
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'ledgerAccountId', line.ledger_account_id,
          'ledgerAccount', case
            when account.id is null then null
            else account.code || ' - ' || account.name
          end,
          'amount', line.amount,
          'memo', line.memo
        )
        order by line.id
      ) filter (where line.id is not null),
      '[]'::jsonb
    )
  )
    into v_bill_snapshot
    from public.supplier_bills as bill
    left join public.supplier_bill_lines as line
      on line.supplier_bill_id = bill.id
    left join public.ledger_accounts as account
      on account.id = line.ledger_account_id
   where bill.id = p_supplier_bill_id
   group by bill.id;
  v_previous := public.journal_entry_audit_snapshot(v_entry_id)
    || jsonb_build_object('supplierBill', v_bill_snapshot);

  update public.supplier_bills
     set bill_date = p_bill_date,
         due_date = p_due_date,
         reference = p_reference,
         payment_terms = p_payment_terms,
         subtotal = p_subtotal,
         discount_amount = p_discount_amount,
         tax_amount = p_tax_amount,
         total_amount = p_total_amount,
         bill_received = p_bill_received,
         memo = p_memo,
         updated_at = now()
   where id = p_supplier_bill_id;

  delete from public.supplier_bill_lines
   where supplier_bill_id = p_supplier_bill_id;
  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    v_line_account_id := nullif(v_line->>'ledgerAccountId', '')::bigint;
    v_line_amount := (v_line->>'amount')::numeric(14, 2);
    v_line_memo := nullif(trim(v_line->>'memo'), '');
    insert into public.supplier_bill_lines (
      supplier_bill_id, ledger_account_id, amount, memo
    )
    values (
      p_supplier_bill_id, v_line_account_id, v_line_amount, v_line_memo
    );
  end loop;

  update public.journal_entries
     set entry_date = p_bill_date,
         reference = p_reference,
         description = case
           when p_document_type = 'credit' then 'Supplier credit'
           else 'Supplier bill'
         end || coalesce(' ' || nullif(p_reference, ''), ''),
         source = case
           when p_document_type = 'credit' then 'supplier_credit'
           else 'supplier_bill'
         end
   where id = v_entry_id;
  delete from public.journal_lines
   where journal_entry_id = v_entry_id;

  for v_journal_line in
    select
      line.amount,
      coalesce(account.code, v_unclassified_account.code) as account_code,
      coalesce(account.name, v_unclassified_account.name) as account_name
    from public.supplier_bill_lines as line
    left join public.ledger_accounts as account
      on account.id = line.ledger_account_id
   where line.supplier_bill_id = p_supplier_bill_id
  loop
    insert into public.journal_lines (
      journal_entry_id, account, debit, credit, memo
    )
    values (
      v_entry_id,
      v_journal_line.account_code || ' - ' || v_journal_line.account_name,
      case when p_document_type = 'credit' then 0 else v_journal_line.amount end,
      case when p_document_type = 'credit' then v_journal_line.amount else 0 end,
      coalesce(p_memo, 'Supplier transaction expense')
    );
  end loop;

  if p_tax_amount > 0 then
    insert into public.journal_lines (
      journal_entry_id, account, debit, credit, memo
    )
    values (
      v_entry_id,
      v_unclassified_account.code || ' - ' || v_unclassified_account.name,
      case when p_document_type = 'credit' then 0 else p_tax_amount end,
      case when p_document_type = 'credit' then p_tax_amount else 0 end,
      'Supplier transaction tax'
    );
  end if;

  if p_discount_amount > 0 then
    insert into public.journal_lines (
      journal_entry_id, account, debit, credit, memo
    )
    values (
      v_entry_id,
      v_unclassified_account.code || ' - ' || v_unclassified_account.name,
      case when p_document_type = 'credit' then p_discount_amount else 0 end,
      case when p_document_type = 'credit' then 0 else p_discount_amount end,
      'Supplier transaction discount'
    );
  end if;

  insert into public.journal_lines (
    journal_entry_id, account, debit, credit, memo
  )
  values (
    v_entry_id,
    v_payable_account.code || ' - ' || v_payable_account.name,
    case when p_document_type = 'credit' then p_total_amount else 0 end,
    case when p_document_type = 'credit' then 0 else p_total_amount end,
    case
      when p_document_type = 'credit' then 'Supplier credit payable'
      else 'Supplier bill payable'
    end
  );

  select to_jsonb(bill) || jsonb_build_object(
    'lines',
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'ledgerAccountId', line.ledger_account_id,
          'ledgerAccount', case
            when account.id is null then null
            else account.code || ' - ' || account.name
          end,
          'amount', line.amount,
          'memo', line.memo
        )
        order by line.id
      ) filter (where line.id is not null),
      '[]'::jsonb
    )
  )
    into v_bill_snapshot
    from public.supplier_bills as bill
    left join public.supplier_bill_lines as line
      on line.supplier_bill_id = bill.id
    left join public.ledger_accounts as account
      on account.id = line.ledger_account_id
   where bill.id = p_supplier_bill_id
   group by bill.id;
  v_next := public.journal_entry_audit_snapshot(v_entry_id)
    || jsonb_build_object('supplierBill', v_bill_snapshot);
  insert into public.accounting_audit_trail (
    actor_user_id, actor_name, action, entry_id, page, previous_values, new_values
  )
  values (
    p_actor_id,
    coalesce(nullif(trim(p_actor_name), ''), 'Unknown user'),
    'updated',
    v_entry_id,
    coalesce(nullif(trim(p_page), ''), 'Supplier transaction'),
    v_previous,
    v_next
  );
end;
$$;

revoke all on function public.update_supplier_bill_transaction(
  bigint, bigint, varchar, date, date, varchar, varchar, varchar,
  numeric, numeric, numeric, numeric, boolean, text, jsonb, bigint, text, text
) from public, anon, authenticated;
grant execute on function public.update_supplier_bill_transaction(
  bigint, bigint, varchar, date, date, varchar, varchar, varchar,
  numeric, numeric, numeric, numeric, boolean, text, jsonb, bigint, text, text
) to service_role;
