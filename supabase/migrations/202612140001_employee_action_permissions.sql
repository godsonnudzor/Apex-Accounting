alter table public.employee_permissions
  add column if not exists action_permissions jsonb not null default '{}'::jsonb;
