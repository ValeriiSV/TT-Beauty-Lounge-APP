-- TT Beauty Lounge security hardening. Schema-only; no existing client or appointment rows modified.
CREATE OR REPLACE FUNCTION public.ensure_client_profile(p_name text,p_phone text,p_email text default null,p_auth_user_id uuid default null)
returns uuid language plpgsql security definer set search_path='' as $function$
declare
  v_phone text := public.normalize_client_phone(p_phone);
  v_id uuid;
  v_existing_user uuid;
begin
  -- Serialize profile association; phone supplied by a caller is not proof of ownership.
  perform pg_catalog.pg_advisory_xact_lock(904217,316009);
  if p_auth_user_id is not null then
    select c.id into v_id from public.clients c where c.auth_user_id=p_auth_user_id;
    if v_id is not null then
      -- Booking contact details remain on the appointment; never mutate the CRM identity implicitly.
      return v_id;
    end if;
    if v_phone is not null and exists(select 1 from public.clients c where c.phone_normalized=v_phone) then
      -- Keep the new account separate until an administrator verifies ownership.
      v_phone := null;
    end if;
    insert into public.clients(auth_user_id,full_name,phone,phone_normalized,email)
    values(p_auth_user_id,trim(p_name),nullif(trim(p_phone),''),v_phone,
      (select u.email from auth.users u where u.id=p_auth_user_id))
    returning id into v_id;
    return v_id;
  end if;
  if v_phone is not null then
    select c.id,c.auth_user_id into v_id,v_existing_user from public.clients c where c.phone_normalized=v_phone;
  end if;
  if v_id is not null then
    -- Even a matching phone must not overwrite a linked client's identity.
    return v_id;
  end if;
  insert into public.clients(full_name,phone,phone_normalized,email)
  values(trim(p_name),nullif(trim(p_phone),''),v_phone,nullif(trim(p_email),''))
  returning id into v_id;
  return v_id;
end;
$function$;
CREATE OR REPLACE FUNCTION public.appointment_attach_client()
returns trigger language plpgsql security definer set search_path='' as $function$
begin
  -- Guest website and unconfirmed non-account Telegram bookings have no CRM owner until verified.
  if new.source='site_guest' and new.client_user_id is null then return new; end if;
  if coalesce(new.client_user_id,new.client_id) is null and new.status <> 'approved' then return new; end if;
  if new.client_profile_id is null then
    new.client_profile_id := public.ensure_client_profile(new.name,new.phone,new.client_email,coalesce(new.client_user_id,new.client_id));
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_dashboard_summary(p_date date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_result jsonb;
begin
  if auth.uid() is null or coalesce(lower(auth.jwt()->>'email'),'') <> 'valerkasvetlicenco@icloud.com' then raise insufficient_privilege; end if;
  select jsonb_build_object(
    'date',p_date,
    'appointments',count(*) filter (where preferred_date=p_date and status='approved'),
    'pending',count(*) filter (where status='pending'),
    'estimated_revenue',coalesce(sum(coalesce(final_price,quoted_price,0)) filter (where preferred_date=p_date and status='approved'),0),
    'completed_today',count(*) filter (where preferred_date=p_date and visit_status='completed'),
    'new_clients_month',(select count(*) from public.clients where created_at>=date_trunc('month',p_date::timestamp)),
    'active_waitlist',(select count(*) from public.waitlist where status='active'),
    'birthdays_30d',(select count(*) from public.clients c where c.birthday is not null and ((make_date(extract(year from p_date)::int,extract(month from c.birthday)::int,least(extract(day from c.birthday)::int,28)) between p_date and p_date+30))),
    'top_service',(select service from public.appointments where preferred_date>=p_date-30 and visit_status='completed' group by service order by count(*) desc limit 1)
  ) into v_result from public.appointments;
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_redeem_gift_card(p_code text, p_amount numeric)
 RETURNS TABLE(code text, balance numeric, status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b numeric; s text;
begin
 if auth.uid() is null or coalesce(lower(auth.jwt()->>'email'),'')<>'valerkasvetlicenco@icloud.com' then raise exception 'forbidden'; end if;
 if p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<=0 then raise exception 'invalid_amount'; end if;
 select g.balance,g.status into b,s from public.gift_cards g where upper(g.code)=upper(trim(p_code)) and (g.expires_at is null or g.expires_at>=current_date) for update;
 if b is null or s<>'active' then raise exception 'gift_card_not_active'; end if;
 if b<p_amount then raise exception 'insufficient_balance'; end if;
 update public.gift_cards g set balance=g.balance-p_amount,status=case when g.balance-p_amount=0 then 'redeemed' else 'active' end where upper(g.code)=upper(trim(p_code));
 return query select g.code,g.balance,g.status from public.gift_cards g where upper(g.code)=upper(trim(p_code));
end $function$;

CREATE OR REPLACE FUNCTION public.available_appointment_slots(p_date date, p_service text)
 RETURNS TABLE(slot_time time without time zone, label text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_duration integer := public.service_duration_minutes(p_service);
  v_open time := time '07:00';
  v_close time := time '18:00';
begin
  if v_duration is null or p_date is null or p_date < timezone('Europe/Chisinau',now())::date or p_date > timezone('Europe/Chisinau',now())::date + 180 then
    return;
  end if;

  v_duration := greatest(15,v_duration);
  return query
  select candidate::time,
         to_char(candidate, 'HH24:MI') || ' – ' ||
         to_char(candidate + make_interval(mins => v_duration), 'HH24:MI')
  from generate_series(
    p_date + v_open,
    p_date + v_close - make_interval(mins => v_duration),
    interval '30 minutes'
  ) as slots(candidate)
  where candidate >= timezone('Europe/Chisinau', now())
    and not exists (
      select 1
      from public.appointments a
      where a.preferred_date = p_date
        and a.status in ('pending','approved')
        and candidate < p_date + a.preferred_time + make_interval(mins => a.duration_minutes)
        and candidate + make_interval(mins => v_duration) > p_date + a.preferred_time
    )
    and not exists (
      select 1
      from public.salon_time_off b
      where b.block_date = p_date
        and (
          b.all_day
          or (
            candidate < p_date + b.end_time
            and candidate + make_interval(mins => v_duration) > p_date + b.start_time
          )
        )
    )
  order by candidate;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_appointment_with_photo(p_name text, p_phone text, p_service text, p_date date, p_time time without time zone, p_note text, p_booking_code text, p_hair_length text, p_hair_photo_path text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_duration integer := public.service_duration_minutes(p_service);
  v_id uuid;
  v_user_id uuid := auth.uid();
  v_notification_channel text := 'email';
begin
  if v_user_id is null then raise exception 'authentication_required'; end if;
  if v_duration is null then raise exception 'invalid_service'; end if;
  if char_length(trim(coalesce(p_name,''))) not between 2 and 100
     or p_name ~ '[[:cntrl:]]' or coalesce(p_phone,'') !~ '^[+0-9() .-]+$'
     or char_length(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g')) not between 8 and 15
     or char_length(coalesce(p_note,'')) > 500 then raise exception 'invalid_guest_details'; end if;
  if p_date is null or p_time is null or p_date > timezone('Europe/Chisinau',now())::date + 180 or extract(second from p_time) <> 0 then raise exception 'invalid_datetime'; end if;
  v_duration := greatest(15,v_duration);
  perform pg_advisory_xact_lock(hashtext('tt-account-booking:' || v_user_id::text));
  if (select count(*) from public.appointments a where coalesce(a.client_user_id,a.client_id)=v_user_id and a.created_at>now()-interval '24 hours') >= 6 then raise exception 'guest_rate_limit'; end if;
  perform pg_advisory_xact_lock(hashtext(p_date::text));
  if p_hair_length is null or p_hair_length not in ('Scurt','Mediu','Lung','Foarte lung') then raise exception 'invalid_hair_length'; end if;
  if p_hair_photo_path is null
     or char_length(p_hair_photo_path) not between 50 and 100
     or split_part(p_hair_photo_path, '/', 1) <> v_user_id::text
     or coalesce(p_booking_code,'') !~ '^[a-f0-9]{24}$'
     or p_hair_photo_path !~ ('^' || v_user_id::text || '/' || p_booking_code || '[.](jpg|png|webp)$')
     or not exists (select 1 from storage.objects o where o.bucket_id='booking-photos' and o.name=p_hair_photo_path) then
    raise exception 'invalid_photo';
  end if;
  if p_date + p_time <= timezone('Europe/Chisinau', now()) then raise exception 'invalid_datetime'; end if;
  if p_time < time '07:00'
     or p_time + make_interval(mins => v_duration) > time '18:00'
     or extract(minute from p_time)::integer % 30 <> 0 then
    raise exception 'invalid_slot';
  end if;

  select case
    when raw_user_meta_data ->> 'notification_channel' = 'telegram' then 'telegram'
    else 'email'
  end
  into v_notification_channel
  from auth.users
  where id = v_user_id;

  insert into public.appointments(
    name, phone, service, duration_minutes, preferred_date, preferred_time,
    note, telegram_code, hair_length, hair_photo_path, client_user_id, client_id,
    client_email, notification_channel
  )
  values(
    trim(p_name), trim(p_phone), p_service, v_duration, p_date, p_time,
    nullif(trim(p_note),''), p_booking_code, p_hair_length, p_hair_photo_path,
    v_user_id, v_user_id, auth.jwt() ->> 'email', v_notification_channel
  )
  returning id into v_id;

  return jsonb_build_object(
    'ok',true,'id',v_id,'duration_minutes',v_duration,
    'notification_channel',v_notification_channel
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_appointment(p_name text, p_phone text, p_service text, p_date date, p_time time without time zone, p_note text, p_telegram_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_duration integer := public.service_duration_minutes(p_service);
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if char_length(trim(coalesce(p_name,''))) not between 2 and 100
     or p_name ~ '[[:cntrl:]]' or coalesce(p_phone,'') !~ '^[+0-9() .-]+$'
     or char_length(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g')) not between 8 and 15
     or char_length(coalesce(p_note,'')) > 500 then raise exception 'invalid_guest_details'; end if;
  if p_date is null or p_time is null or p_date > timezone('Europe/Chisinau',now())::date + 180 or extract(second from p_time) <> 0 then raise exception 'invalid_datetime'; end if;
  perform pg_advisory_xact_lock(hashtext('tt-account-booking:' || auth.uid()::text));
  if (select count(*) from public.appointments a where coalesce(a.client_user_id,a.client_id)=auth.uid() and a.created_at>now()-interval '24 hours') >= 6 then raise exception 'guest_rate_limit'; end if;
  perform pg_advisory_xact_lock(hashtext(p_date::text));
  if v_duration is null then raise exception 'invalid_service'; end if;
  v_duration := greatest(15,v_duration);
  if p_date + p_time <= timezone('Europe/Chisinau', now()) then raise exception 'invalid_datetime'; end if;
  if p_time < time '07:00'
     or p_time + make_interval(mins => v_duration) > time '18:00'
     or extract(minute from p_time)::integer % 30 <> 0 then
    raise exception 'invalid_slot';
  end if;

  insert into public.appointments(
    client_id,client_user_id,name,phone,service,duration_minutes,preferred_date,preferred_time,note,telegram_code
  )
  values(
    auth.uid(),auth.uid(),trim(p_name),trim(p_phone),p_service,v_duration,p_date,p_time,nullif(trim(p_note),''),replace(gen_random_uuid()::text,'-','')
  )
  returning id into v_id;

  return jsonb_build_object('ok',true,'id',v_id,'duration_minutes',v_duration);
end;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_my_appointment(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_changed integer;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  update public.appointments set status='rejected', decided_at=now()
  where id=p_id and coalesce(client_user_id,client_id)=auth.uid() and status='pending'
    and preferred_date + preferred_time > timezone('Europe/Chisinau', now());
  get diagnostics v_changed = row_count;
  if v_changed = 0 then raise exception 'cannot_cancel'; end if;
  return jsonb_build_object('ok',true);
end;
$function$;

-- Access rules: direct client-handled inserts cannot bypass controlled booking RPCs.
drop policy if exists "Oricine poate trimite o programare" on public.appointments;
alter policy "Clientul vede programările proprii" on public.appointments using (coalesce(client_user_id,client_id) = auth.uid());
revoke all on function public.ensure_client_profile(text,text,text,uuid) from public,anon,authenticated;
revoke all on function public.appointment_attach_client() from public,anon,authenticated;
revoke all on function public.admin_create_phone_appointment(text,text,text,date,time) from public,anon,authenticated;
grant execute on function public.admin_create_phone_appointment(text,text,text,date,time) to service_role;
revoke all on function public.admin_create_phone_appointment(text,text,text,date,time,text,numeric) from public,anon;
grant execute on function public.admin_create_phone_appointment(text,text,text,date,time,text,numeric) to authenticated,service_role;
revoke all on function public.cancel_my_appointment(uuid) from public,anon;
grant execute on function public.cancel_my_appointment(uuid) to authenticated;
revoke all on function public.create_appointment_with_photo(text,text,text,date,time,text,text,text,text) from public,anon;
grant execute on function public.create_appointment_with_photo(text,text,text,date,time,text,text,text,text) to authenticated;
revoke all on function public.create_appointment(text,text,text,date,time,text,text) from public,anon;
grant execute on function public.create_appointment(text,text,text,date,time,text,text) to authenticated;
revoke all on function public.rls_auto_enable() from public,anon,authenticated;
revoke all on function public.gift_card_balance(text) from public,anon;
grant execute on function public.gift_card_balance(text) to authenticated;
alter function public.normalize_client_phone(text) set search_path='';
alter function public.service_duration_minutes(text) set search_path='';
-- Explicitly limit anonymous access to the intended public directory and reviews.
revoke all on public.appointments,public.clients,public.client_consultations,public.client_crm_summary,public.client_moodboard,
public.client_notes,public.client_photos,public.client_qr_tokens,public.client_service_records,public.gift_cards,
public.loyalty_transactions,public.notification_queue,public.push_subscriptions,public.referrals,public.waitlist from anon;
-- Client self-service must not modify privileges, private notes, identity or rewards.
create or replace function private.tt_guard_client_fields() returns trigger language plpgsql
set search_path='' as $function$
begin
  if current_user='authenticated' and coalesce(lower(auth.jwt()->>'email'),'')<>'valerkasvetlicenco@icloud.com' then
    if (to_jsonb(new)-array['preferred_style','allergies','updated_at','hair_profile']) is distinct from
       (to_jsonb(old)-array['preferred_style','allergies','updated_at','hair_profile']) then raise insufficient_privilege; end if;
  end if;
  return new;
end; $function$;
revoke all on function private.tt_guard_client_fields() from public,anon,authenticated;
drop trigger if exists a_tt_guard_client_fields on public.clients;
create trigger a_tt_guard_client_fields before update on public.clients for each row execute function private.tt_guard_client_fields();
alter policy "Client create referral" on public.referrals with check (
  referrer_client_id in (select c.id from public.clients c where c.auth_user_id=auth.uid())
  and status='shared' and reward_points=0 and referred_client_id is null and completed_at is null);
-- Website reviews may only arrive pending; add a server-side bounded submission quota.
create or replace function private.tt_guard_review_submission() returns trigger language plpgsql security definer set search_path='' as $function$
begin
  if auth.role() in ('anon','authenticated') and coalesce(lower(auth.jwt()->>'email'),'')<>'valerkasvetlicenco@icloud.com' then
    if new.status is distinct from 'pending' or new.approved_at is not null then raise insufficient_privilege; end if;
    new.created_at := now();
    perform pg_catalog.pg_advisory_xact_lock(904217,316010);
    if (select count(*) from public.reviews r where r.created_at>now()-interval '15 minutes')>=15 then raise exception 'review_rate_limit'; end if;
  end if;
  return new;
end; $function$;
revoke all on function private.tt_guard_review_submission() from public,anon,authenticated;
drop trigger if exists tt_guard_review_submission on public.reviews;
create trigger tt_guard_review_submission before insert on public.reviews for each row execute function private.tt_guard_review_submission();
-- Reject any non-finite administrator price input too (numeric NaN can pass a lower-bound check).
CREATE OR REPLACE FUNCTION public.admin_create_phone_appointment(p_name text, p_phone text, p_service text, p_date date, p_time time without time zone, p_hair_length text, p_quoted_price numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_duration integer := public.service_duration_minutes(p_service);
  v_id uuid;
  v_code text := replace(gen_random_uuid()::text, '-', '');
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_role text := coalesce(auth.role(), '');
begin
  if v_role <> 'service_role' and v_email <> 'valerkasvetlicenco@icloud.com' then raise exception 'access_denied'; end if;
  if char_length(trim(coalesce(p_name,''))) not between 2 and 100 then raise exception 'invalid_name'; end if;
  if char_length(trim(coalesce(p_phone,''))) not between 5 and 30 then raise exception 'invalid_phone'; end if;
  if p_hair_length not in ('Scurt','Mediu','Lung','Foarte lung') then raise exception 'invalid_hair_length'; end if;
  if p_quoted_price is null or p_quoted_price::text in ('NaN','Infinity','-Infinity') or p_quoted_price < 1 or p_quoted_price > 100000 then raise exception 'invalid_price'; end if;
  if v_duration is null then raise exception 'invalid_service'; end if;

  perform pg_advisory_xact_lock(hashtext(p_date::text));
  if p_date + p_time <= timezone('Europe/Chisinau', now()) then raise exception 'invalid_datetime'; end if;
  if p_time < time '07:00'
     or p_time + make_interval(mins => v_duration) > time '18:00'
     or extract(minute from p_time)::integer % 30 <> 0 then
    raise exception 'invalid_slot';
  end if;

  insert into public.appointments(
    name, phone, service, duration_minutes, preferred_date, preferred_time,
    telegram_code, status, decided_at, notification_channel, hair_length, quoted_price
  )
  values(
    trim(p_name), trim(p_phone), p_service, v_duration, p_date, p_time,
    v_code, 'approved', now(), 'phone', p_hair_length, p_quoted_price
  )
  returning id into v_id;

  return jsonb_build_object(
    'ok',true,'id',v_id,'duration_minutes',v_duration,'status','approved',
    'hair_length',p_hair_length,'quoted_price',p_quoted_price
  );
end;
$function$;


-- Fail the migration atomically if public profile mutators or direct table ACLs remain.
do $audit$
begin
 if has_function_privilege('anon','public.ensure_client_profile(text,text,text,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.ensure_client_profile(text,text,text,uuid)','EXECUTE')
    or has_function_privilege('anon','public.create_appointment_with_photo(text,text,text,date,time,text,text,text,text)','EXECUTE')
    or has_function_privilege('anon','public.admin_create_phone_appointment(text,text,text,date,time,text,numeric)','EXECUTE')
    or has_table_privilege('anon','public.clients','SELECT')
    or exists(select 1 from pg_policies where schemaname='public' and tablename='appointments' and policyname='Oricine poate trimite o programare') then
   raise exception 'security_assertion_failed';
 end if;
 if not has_function_privilege('anon','public.create_guest_appointment(text,text,text,date,time,text,boolean)','EXECUTE')
    or not has_function_privilege('anon','public.available_appointment_slots(date,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.create_appointment_with_photo(text,text,text,date,time,text,text,text,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.admin_create_phone_appointment(text,text,text,date,time,text,numeric)','EXECUTE')
    or not has_function_privilege('service_role','public.telegram_create_client_appointment(bigint,text,text,text,text,text,text,date,time,text)','EXECUTE') then
   raise exception 'booking_regression_assertion_failed';
 end if;
end $audit$;
