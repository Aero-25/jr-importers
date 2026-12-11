-- A layby handed over at the till comes off the layby.
--
-- The till has a "Layby" tender for the day the customer collects: the goods
-- are rung up, the invoice is printed, and no money changes hands because it
-- was paid in instalments. But the tender was only a label. Nothing tied the
-- sale to the customer's layby, so the layby went on showing the full amount
-- paid in and nothing collected — S Jansen took a RugKing 3 Pro on INV12275
-- and LB-1004 still held his N$5,000 as if the phone were on the shelf.
--
-- A layby now records what has been collected against it:
--
--   total_amount      the deal                       (unchanged by a collection)
--   paid_amount       money paid in                  (unchanged by a collection)
--   balance_amount    still to pay                   (unchanged by a collection)
--   collected_amount  goods handed over, at the price they were invoiced at
--   paid − collected  money still held for goods not yet taken
--
-- The collection is written by the database when the sale lands, not by the
-- till: a sale rung up offline posts later, from whatever version of the till
-- the device has cached, and still has to come off the layby.

alter table public.laybys
  add column if not exists collections jsonb not null default '[]'::jsonb,
  add column if not exists collected_amount numeric(12,2) not null default 0;

-- What the shop is still holding for the customer, as a column so every list
-- and report reads the same figure instead of each doing the subtraction.
alter table public.laybys
  add column if not exists held_amount numeric(12,2)
    generated always as (coalesce(paid_amount, 0) - coalesce(collected_amount, 0)) stored;

comment on column public.laybys.collections is
  'Till sales paid by the Layby tender and drawn from this layby: order_id, invoice_number, amount, date, items. Written by layby_sync_order().';
comment on column public.laybys.collected_amount is
  'Sum of collections. paid_amount − collected_amount is the money still held for goods not yet handed over.';

-- Puts one sale where it belongs: off any layby that holds it, then back onto
-- the right one if it is (still) a paid Layby-tender sale on a customer's
-- account. Running it twice changes nothing, so it is safe on every insert,
-- every status change and every correction.
create or replace function public.layby_sync_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.orders%rowtype;
  l public.laybys%rowtype;
  v_previous bigint;
  v_invoice text;
  v_items jsonb;
  v_sold jsonb;
  v_index integer;
  v_names text;
  v_collections jsonb;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Sale not found.');
  end if;

  -- Off whichever layby holds it now.
  for l in
    select * from public.laybys y
     where y.collections @> jsonb_build_array(jsonb_build_object('order_id', o.id::text))
     for update
  loop
    v_previous := l.id;

    select coalesce(jsonb_agg(c order by ord), '[]'::jsonb) into v_collections
      from jsonb_array_elements(l.collections) with ordinality as t(c, ord)
     where c->>'order_id' is distinct from o.id::text;

    select coalesce(jsonb_agg(
             case when i->>'collected_order_id' = o.id::text
                  then i - 'collected' - 'collected_at' - 'collected_invoice'
                         - 'collected_order_id' - 'collected_imei'
                  else i end
             order by ord), '[]'::jsonb)
      into v_items
      from jsonb_array_elements(coalesce(l.items, '[]'::jsonb)) with ordinality as t(i, ord);

    update public.laybys
       set collections = v_collections,
           items = v_items,
           collected_amount = coalesce((
             select round(sum((c->>'amount')::numeric), 2)
               from jsonb_array_elements(v_collections) as t(c)), 0),
           updated_at = now()
     where id = l.id;
  end loop;

  -- Only a completed sale, paid wholly by Layby, on a customer's account. A
  -- walk-in has no layby to draw on.
  if lower(coalesce(o.payment_method, '')) <> 'layby'
     or o.status not in ('Paid', 'Completed', 'Delivered', 'Dispatched')
     or o.user_id is null then
    return jsonb_build_object('ok', true, 'collected', false, 'released_from', v_previous);
  end if;

  -- The customer's layby. The one this sale was already on stays first, so a
  -- correction never moves it; then the one holding the goods being rung up;
  -- then one with money still held; then the oldest.
  select y.* into l
    from public.laybys y
   where y.customer_id = o.user_id
     and lower(coalesce(y.status, '')) in ('active', 'completed')
   order by (y.id = v_previous) desc nulls last,
            exists (
              select 1
                from jsonb_array_elements(coalesce(y.items, '[]'::jsonb)) as li(i)
                join jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) as si(s)
                  on (s->>'product_id') = (i->>'product_id')
               where not coalesce((i->>'collected')::boolean, false)
            ) desc,
            (coalesce(y.paid_amount, 0) - coalesce(y.collected_amount, 0) > 0.005) desc,
            y.created_at
   limit 1
     for update;

  if not found then
    return jsonb_build_object('ok', true, 'collected', false,
                              'message', 'No layby on this customer''s account.');
  end if;

  select i.invoice_number into v_invoice
    from public.invoices i where i.order_id = o.id order by i.id limit 1;
  v_invoice := coalesce(v_invoice, o.invoice_number);

  -- Tick off the goods: each line of the sale marks the first matching line
  -- on the layby that has not been collected yet.
  v_items := coalesce(l.items, '[]'::jsonb);
  for v_sold in select s from jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) as t(s)
  loop
    select (ord - 1)::integer into v_index
      from jsonb_array_elements(v_items) with ordinality as t(i, ord)
     where (i->>'product_id') is not null
       and (i->>'product_id') = (v_sold->>'product_id')
       and not coalesce((i->>'collected')::boolean, false)
     order by ord
     limit 1;

    if v_index is not null then
      v_items := jsonb_set(
        v_items,
        array[v_index::text],
        (v_items -> v_index)
          || jsonb_build_object(
               'collected', true,
               'collected_at', o.created_at,
               'collected_invoice', v_invoice,
               'collected_order_id', o.id)
          -- The handset that actually left. A layby on goods still on order
          -- names none, and one that does may be handed a different unit.
          || case when v_sold ? 'imei'
                  then jsonb_build_object('collected_imei', v_sold->'imei')
                  else '{}'::jsonb end
      );
    end if;
  end loop;

  select string_agg(s->>'name', ', ') into v_names
    from jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) as t(s);

  v_collections := coalesce(l.collections, '[]'::jsonb) || jsonb_build_object(
    'order_id', o.id,
    'invoice_number', v_invoice,
    'amount', round(coalesce(o.total_amount, 0), 2),
    'date', o.created_at,
    'items', v_names,
    'till_shift_id', o.till_shift_id
  );

  update public.laybys
     set collections = v_collections,
         items = v_items,
         collected_amount = coalesce((
           select round(sum((c->>'amount')::numeric), 2)
             from jsonb_array_elements(v_collections) as t(c)), 0),
         updated_at = now()
   where id = l.id;

  return jsonb_build_object(
    'ok', true,
    'collected', true,
    'layby_id', l.id,
    'layby_number', l.layby_number,
    'amount', round(coalesce(o.total_amount, 0), 2),
    'held', round(coalesce(l.paid_amount, 0) - coalesce(l.collected_amount, 0)
                  - coalesce(o.total_amount, 0), 2)
  );
end;
$$;

-- Called by the trigger and by corrections run as the database owner; not
-- something a browser should be able to point at any sale it likes.
revoke all on function public.layby_sync_order(uuid) from public, anon, authenticated;

create or replace function public.order_sync_layby()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if lower(coalesce(new.payment_method, '')) = 'layby'
     or (tg_op = 'UPDATE' and lower(coalesce(old.payment_method, '')) = 'layby') then
    -- The customer has the goods and the invoice. Whatever goes wrong here,
    -- the sale stands: a layby that could not be updated is a record to
    -- correct, a sale that could not be saved is a till that will not sell.
    begin
      perform public.layby_sync_order(new.id);
    exception when others then
      raise warning 'Layby collection for order % was not recorded: %', new.id, sqlerrm;
    end;
  end if;
  return null;
end;
$$;

-- Named to run after orders_write_invoice, so the invoice number is there to
-- be written onto the layby.
drop trigger if exists orders_zz_layby_collection on public.orders;
create trigger orders_zz_layby_collection
  after insert or update of status, payment_method, total_amount, user_id, items
  on public.orders
  for each row execute function public.order_sync_layby();

-- The Layby-tender sales already on the books. Those whose customer has no
-- layby on the system (paid off in IQ or on paper) are left as they are.
do $$
declare
  r record;
begin
  for r in
    select id from public.orders
     where lower(coalesce(payment_method, '')) = 'layby'
     order by created_at
  loop
    perform public.layby_sync_order(r.id);
  end loop;
end;
$$;
