begin;

-- This feature has its own access controls. The shared drawing and symbol tables
-- remain on their existing access model.
create schema if not exists propflow_stock;
revoke all on schema propflow_stock from public, anon, authenticated;

create table propflow_stock.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  name text not null check (length(btrim(name)) between 1 and 80),
  revision integer not null default 0,
  document jsonb not null default '{"projects":[],"parts":{},"receipts":{},"builds":{}}',
  unique (owner_id, name)
);

create table propflow_stock.members (
  workspace_id uuid not null references propflow_stock.workspaces(id) on delete cascade,
  email text not null check (length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+$'),
  primary key (workspace_id, email)
);

alter table propflow_stock.workspaces enable row level security;
alter table propflow_stock.members enable row level security;

create function propflow_stock.can_access(w propflow_stock.workspaces) returns boolean
language sql stable set search_path = '' as $$
  select auth.uid() is not null and (
    w.owner_id = auth.uid() or exists (
      select 1 from propflow_stock.members m
      join auth.users u on u.id = auth.uid() and lower(u.email) = m.email
      where m.workspace_id = w.id and u.email_confirmed_at is not null
    )
  );
$$;

create function public.list_stock_workspaces()
returns table(id uuid, name text, owner boolean, projects jsonb)
language sql stable security definer set search_path = '' as $$
  select w.id, w.name, w.owner_id = auth.uid(), w.document->'projects'
  from propflow_stock.workspaces w
  where propflow_stock.can_access(w)
  order by w.name, w.id;
$$;

create function public.create_stock_workspace(workspace_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare workspace_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to create an inventory workspace.'; end if;
  insert into propflow_stock.workspaces(owner_id, name) values (auth.uid(), btrim(workspace_name))
  on conflict (owner_id, name) do nothing
  returning id into workspace_id;
  if workspace_id is null then
    select w.id into workspace_id from propflow_stock.workspaces w
    where w.owner_id = auth.uid() and w.name = btrim(workspace_name);
  end if;
  return workspace_id;
end;
$$;

create function public.read_stock_workspace(workspace_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'revision', w.revision,
    'document', w.document,
    'members', case when w.owner_id = auth.uid()
      then coalesce((select jsonb_agg(m.email order by m.email) from propflow_stock.members m where m.workspace_id = w.id), '[]'::jsonb)
      else '[]'::jsonb end
  )
  from propflow_stock.workspaces w
  where w.id = workspace_id and propflow_stock.can_access(w);
$$;

create function public.set_stock_workspace_member(workspace_id uuid, member_email text, enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from propflow_stock.workspaces w where w.id = workspace_id and w.owner_id = auth.uid() for update;
  if not found then raise exception 'Only the workspace owner can manage access.'; end if;
  if enabled then
    insert into propflow_stock.members(workspace_id, email)
    values (workspace_id, lower(btrim(member_email))) on conflict do nothing;
  else
    delete from propflow_stock.members m
    where m.workspace_id = set_stock_workspace_member.workspace_id and m.email = lower(btrim(member_email));
  end if;
end;
$$;

create function public.save_stock_workspace(workspace_id uuid, expected_revision integer, next_document jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare saved_revision integer;
begin
  perform 1 from propflow_stock.workspaces w where w.id = workspace_id for update;
  if not exists (
    select 1 from propflow_stock.workspaces w where w.id = workspace_id and propflow_stock.can_access(w)
  ) then raise exception 'Inventory workspace access is required.'; end if;
  if jsonb_typeof(next_document->'projects') is distinct from 'array'
    or jsonb_typeof(next_document->'parts') is distinct from 'object'
    or jsonb_typeof(next_document->'receipts') is distinct from 'object'
    or jsonb_typeof(next_document->'builds') is distinct from 'object'
    or octet_length(next_document::text) > 8000000
  then raise exception 'Invalid inventory workspace data.'; end if;
  if exists (
    select 1 from propflow_stock.workspaces w
    where w.id = workspace_id and w.owner_id <> auth.uid() and w.document->'projects' <> next_document->'projects'
  ) then raise exception 'Only the workspace owner can organize projects.'; end if;
  if exists (
    select 1 from jsonb_array_elements_text(next_document->'projects') as p(id)
    where not exists (select from public.projects source where source.id = p.id)
      and not exists (
        select from propflow_stock.workspaces w where w.id = workspace_id and (w.document->'projects') ? p.id
      )
  ) then raise exception 'A project selected for this folder no longer exists.'; end if;
  if exists (
    select 1 from jsonb_each(next_document->'parts') as p(id, part)
    where jsonb_typeof(part->'total') is distinct from 'number'
      or (part->>'total') !~ '^[0-9]{1,9}$'
  ) then raise exception 'Stock counts must be nonnegative whole numbers.'; end if;
  if exists (
    select 1 from jsonb_each(next_document->'builds') as b(id, build)
    where jsonb_typeof(build->'items') is distinct from 'object'
      or not coalesce((next_document->'projects') ? (build->>'project'), false)
  ) then raise exception 'Invalid assembly allocation.'; end if;
  if exists (
    select 1 from jsonb_each(next_document->'builds') as b(id, build)
    cross join lateral jsonb_each(build->'items') as a(part_id, quantity)
    where jsonb_typeof(quantity) is distinct from 'number'
      or quantity::text !~ '^[1-9][0-9]{0,8}$'
  ) then raise exception 'Assembly quantities must be positive whole numbers.'; end if;
  if exists (
    select 1 from jsonb_each(next_document->'builds') as b(id, build)
    cross join lateral jsonb_each(build->'items') as a(part_id, quantity)
    group by a.part_id
    having sum(quantity::text::bigint) > coalesce((next_document->'parts'->a.part_id->>'total')::bigint, -1)
  ) then raise exception 'One or more parts have insufficient stock.'; end if;
  update propflow_stock.workspaces w set document = next_document, revision = w.revision + 1
  where w.id = workspace_id and w.revision = expected_revision
  returning w.revision into saved_revision;
  return saved_revision;
end;
$$;

revoke all on function public.list_stock_workspaces(),
  public.create_stock_workspace(text), public.read_stock_workspace(uuid),
  public.set_stock_workspace_member(uuid, text, boolean),
  public.save_stock_workspace(uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.list_stock_workspaces(),
  public.create_stock_workspace(text), public.read_stock_workspace(uuid),
  public.set_stock_workspace_member(uuid, text, boolean),
  public.save_stock_workspace(uuid, integer, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
