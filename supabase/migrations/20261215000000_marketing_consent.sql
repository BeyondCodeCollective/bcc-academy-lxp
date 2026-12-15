-- Marketing consent and guardian consent (decisions of 2026-12-15, see
-- docs/design/contacts-hub.md). Additive and idempotent: new columns, one new
-- function, no drops, no renames. Signing up is not marketing consent: a contact
-- becomes 'opted_in' only through record_marketing_consent, called from a form
-- with an unticked checkbox. Under-18 contacts sync only with guardian consent.
-- Service role only, like the rest of the contacts tables.

alter table contacts add column if not exists guardian_consent boolean not null default false;
alter table contacts add column if not exists guardian_consent_at timestamptz;

-- Records an explicit marketing opt-in. marketing_status_at is the consent
-- timestamp and marketing_basis is the source (for example 'join_form').
-- Rules: the contact must already exist (call upsert_contact first); suppressed
-- and unsubscribed contacts are never re-opted here; a minor (is_minor) is opted
-- in only when p_guardian is true, otherwise nothing changes. Safe to re-run.
create or replace function record_marketing_consent(
  p_brand text,
  p_email text,
  p_source text,
  p_guardian boolean,
  p_wording text
) returns table (out_id uuid, out_status text, out_is_minor boolean, out_guardian boolean)
language plpgsql
security invoker
set search_path = public, extensions
as $$
declare
  v_norm text := lower(btrim(coalesce(p_email, '')));
  c contacts%rowtype;
  v_guardian boolean;
begin
  select * into c from contacts where brand = p_brand and email_norm = v_norm and deleted_at is null;
  if not found then
    return;
  end if;

  v_guardian := c.is_minor and coalesce(p_guardian, false);

  if c.marketing_status in ('unknown', 'opted_in') and (not c.is_minor or v_guardian) then
    update contacts set
      marketing_status = 'opted_in',
      marketing_status_at = now(),
      marketing_basis = p_source,
      guardian_consent = v_guardian,
      guardian_consent_at = case when v_guardian then now() else null end,
      updated_at = now()
    where id = c.id
    returning * into c;

    insert into contact_sources (contact_id, source_type, source_table, source_ref, consent_snapshot)
    values (
      c.id, 'signup', 'marketing_consent', p_source || ':' || extract(epoch from now())::text,
      jsonb_build_object('marketing', true, 'guardian', v_guardian, 'source', p_source, 'wording', p_wording)
    )
    on conflict (source_type, source_table, source_ref) do nothing;
  end if;

  return query select c.id, c.marketing_status, c.is_minor, c.guardian_consent;
end $$;

revoke all on function record_marketing_consent(text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function record_marketing_consent(text, text, text, boolean, text) to service_role;
