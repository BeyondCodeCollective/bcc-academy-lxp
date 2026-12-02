-- Switching an event to unlimited capacity (capacity null) used to strand its
-- waitlist: offer_waitlist_seats returned early, so nobody waitlisted was ever
-- offered a seat. With no cap, every waitlisted attendee is offered one, even
-- if the "waitlist when full" switch is off, since there is no "full" left.
-- Same body as events_seat_locking.sql otherwise.
create or replace function public.offer_waitlist_seats(p_event_id uuid)
returns table (
  attendee_id uuid,
  registration_id uuid,
  first_name text,
  last_name text,
  confirm_token uuid,
  offer_expires_at timestamptz
)
language plpgsql
set search_path = public
as $$
declare
  v_event events%rowtype;
  v_open int;
begin
  select * into v_event from events where id = p_event_id for update;
  if not found then
    return;
  end if;
  if v_event.capacity is not null and not v_event.waitlist_enabled then
    return;
  end if;

  update event_attendees ea
  set status = 'expired'
  where ea.event_id = p_event_id and ea.status = 'offered' and ea.offer_expires_at < now();

  if v_event.capacity is null then
    v_open := null; -- limit null = no limit
  else
    v_open := v_event.capacity - (
      select count(*)::int from event_attendees ea
      where ea.event_id = p_event_id and ea.status in ('confirmed', 'offered', 'attended')
    );
    if v_open <= 0 then
      return;
    end if;
  end if;

  return query
  with q as (
    select ea.id from event_attendees ea
    where ea.event_id = p_event_id and ea.status = 'waitlisted'
    order by ea.created_at
    limit v_open
    for update
  )
  update event_attendees a
  set status = 'offered',
      offered_at = now(),
      offer_expires_at = now() + make_interval(hours => v_event.offer_window_hours),
      confirm_token = gen_random_uuid()
  from q
  where a.id = q.id
  returning a.id, a.registration_id, a.first_name, a.last_name, a.confirm_token, a.offer_expires_at;
end;
$$;

revoke all on function public.offer_waitlist_seats(uuid) from public, anon, authenticated;
grant execute on function public.offer_waitlist_seats(uuid) to service_role;
