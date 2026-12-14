-- Laybys are at the normal price.
--
-- A sale price is for buying outright. The shop owner set the rule on
-- 14 December 2026, during the Christmas sale: a customer who takes a phone on
-- layby pays the normal price for it, online and at the counter.
--
-- The online laybuy (open_online_layby) already prices from products.price.
-- The gap was the web checkout, where "Layby" is one of the payment methods:
-- the price check let a layby order through at the sale price. A customer's
-- order paid by layby is now checked against the normal price. Staff orders
-- stay unchecked, as before: the till re-prices a layby sale itself.

create or replace function public.guard_order_prices()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  li jsonb;
  v_pid bigint;
  v_price numeric;
  v_qty numeric;
  v_eff numeric;
  v_name text;
  v_sum numeric := 0;
  v_layby boolean := coalesce(new.payment_method, '') ~* '^\s*lay\s*-?\s*b';
begin
  if public.is_staff() then
    return new;
  end if;

  for li in select value from jsonb_array_elements(coalesce(new.items, '[]'::jsonb)) loop
    v_pid := nullif(li->>'product_id', '')::bigint;
    continue when v_pid is null;
    v_price := coalesce(nullif(li->>'price', '')::numeric, 0);
    v_qty := greatest(coalesce(nullif(li->>'quantity', '')::numeric, nullif(li->>'qty', '')::numeric, 0), 0);
    if v_layby then
      select p.price into v_eff from public.products p where p.id = v_pid;
    else
      v_eff := public.effective_price(v_pid);
    end if;
    if v_eff is null then
      raise exception 'PRICE_CHANGED: % is no longer available.', coalesce(li->>'name', 'An item')
        using errcode = 'P0001';
    end if;
    if v_price < v_eff - 0.005 then
      select name into v_name from public.products where id = v_pid;
      if v_layby then
        raise exception 'PRICE_CHANGED: Laybys are at the normal price. % is N$ % on layby.',
          coalesce(v_name, li->>'name', 'An item'), to_char(v_eff, 'FM999G999G990D00')
          using errcode = 'P0001';
      end if;
      raise exception 'PRICE_CHANGED: % is now N$ %. Please refresh your cart.',
        coalesce(v_name, li->>'name', 'An item'), to_char(v_eff, 'FM999G999G990D00')
        using errcode = 'P0001';
    end if;
    v_sum := v_sum + v_price * v_qty;
  end loop;

  if coalesce(new.total_amount, 0) < v_sum - coalesce(new.coupon_discount, 0) - 0.01 then
    raise exception 'PRICE_CHANGED: the order total does not match its lines. Please refresh your cart.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;
