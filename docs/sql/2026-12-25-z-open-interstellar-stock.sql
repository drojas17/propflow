begin;

alter table propflow_stock.workspaces alter column owner_id drop not null;
alter table propflow_stock.workspaces add column open_access boolean not null default false;
alter table propflow_stock.workspaces add constraint stock_workspace_owner_required
  check (open_access or owner_id is not null);

create or replace function propflow_stock.can_access(w propflow_stock.workspaces) returns boolean
language sql stable set search_path = '' as $$
  select w.open_access or (auth.uid() is not null and (
    w.owner_id = auth.uid() or exists (
      select 1 from propflow_stock.members m
      join auth.users u on u.id = auth.uid() and lower(u.email) = m.email
      where m.workspace_id = w.id and u.email_confirmed_at is not null
    )
  ));
$$;

drop function public.list_stock_workspaces();
create function public.list_stock_workspaces()
returns table(id uuid, name text, owner boolean, open_access boolean, projects jsonb)
language sql stable security definer set search_path = '' as $$
  select w.id, w.name, coalesce(w.owner_id = auth.uid(), false), w.open_access, w.document->'projects'
  from propflow_stock.workspaces w
  where propflow_stock.can_access(w)
  order by w.name, w.id;
$$;

create or replace function public.save_stock_workspace(workspace_id uuid, expected_revision integer, next_document jsonb) returns integer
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
    where w.id = workspace_id and not w.open_access and w.owner_id <> auth.uid() and w.document->'projects' <> next_document->'projects'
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

revoke all on function public.list_stock_workspaces() from public;
grant execute on function public.list_stock_workspaces() to authenticated;
grant execute on function public.list_stock_workspaces(),
  public.read_stock_workspace(uuid), public.save_stock_workspace(uuid, integer, jsonb) to anon;

insert into propflow_stock.workspaces (id, name, open_access, document)
values ('1b74881a-d244-4425-93a4-22fc86226c94', 'Interstellar', true, jsonb_build_object(
  'projects', coalesce((
    select jsonb_agg(p.id order by array_position(array['danny-heater','htgr-mark-0','enigma-1-thruster'], p.id))
    from public.projects p
    where p.id in ('danny-heater','htgr-mark-0','enigma-1-thruster')
  ), '[]'::jsonb),
  'parts', '{}'::jsonb, 'receipts', '{}'::jsonb, 'builds', '{}'::jsonb
));

notify pgrst, 'reload schema';
commit;
