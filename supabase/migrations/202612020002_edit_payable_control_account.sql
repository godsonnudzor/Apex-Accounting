create or replace function public.update_payable_control_account(
  p_account_id bigint,
  p_code varchar,
  p_name varchar
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_account public.ledger_accounts%rowtype;
  v_previous_label text;
  v_code text := nullif(trim(p_code), '');
  v_name text := nullif(trim(p_name), '');
begin
  if p_account_id is null or p_account_id <= 0 then
    raise exception 'Select a valid Accounts Payable ledger account';
  end if;
  if v_code is null or length(v_code) > 30 then
    raise exception 'Enter an account code up to 30 characters';
  end if;
  if v_name is null or length(v_name) > 150 then
    raise exception 'Enter an account name up to 150 characters';
  end if;

  select *
    into v_account
    from public.ledger_accounts
   where id = p_account_id
   for update;
  if not found
     or v_account.account_type <> 'liability'
     or v_account.group_ledger is distinct from 'Account Payable' then
    raise exception 'Only the Accounts Payable control account can be edited here';
  end if;

  v_previous_label := v_account.code || ' - ' || v_account.name;

  update public.ledger_accounts
     set code = v_code,
         name = v_name
   where id = p_account_id
   returning * into v_account;

  update public.journal_lines
     set account = v_account.code || ' - ' || v_account.name
   where account = v_previous_label;

  return jsonb_build_object(
    'id', v_account.id,
    'code', v_account.code,
    'name', v_account.name,
    'account_type', v_account.account_type,
    'group_ledger', v_account.group_ledger,
    'is_active', v_account.is_active
  );
end;
$$;

revoke all on function public.update_payable_control_account(bigint, varchar, varchar)
  from public, anon, authenticated;
grant execute on function public.update_payable_control_account(bigint, varchar, varchar)
  to service_role;
