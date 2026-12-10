create table public.checkout_settings (
  singleton boolean primary key default true check (singleton),
  credit_card_enabled boolean not null default true,
  max_card_installments integer not null default 3 check (max_card_installments between 1 and 6),
  pickup_discount_enabled boolean not null default true
);

insert into public.checkout_settings (singleton) values (true);

alter table public.checkout_settings enable row level security;
revoke all on table public.checkout_settings from public, anon, authenticated;
grant select on table public.checkout_settings to anon, authenticated;
grant update (credit_card_enabled, max_card_installments, pickup_discount_enabled)
  on table public.checkout_settings to authenticated;

create policy "Anyone can read checkout settings"
  on public.checkout_settings for select to anon, authenticated using (true);
create policy "Admins can update checkout settings"
  on public.checkout_settings for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- Save the terms offered to each card order so an admin change cannot strand a
-- pending order or alter a payment retry. Existing orders used up to 3 installments.
alter table public.orders
  add column card_installment_limit integer check (card_installment_limit between 1 and 6);

-- The pickup incentive is now calculated inside the checkout RPC, alongside coupons.
drop trigger if exists adjust_pickup_checkout_discount on public.orders;

create or replace function app_private.create_order_with_stock_reservation(
  p_cart_items jsonb,
  p_delivery_method text,
  p_payment_method text default null,
  p_delivery_address text default null,
  p_promotion_code text default null,
  p_delivery_zip_code text default null,
  p_customer_name text default null,
  p_customer_phone text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_order_id uuid;
  v_settings public.checkout_settings%rowtype;
  v_subtotal numeric(10, 2);
  v_eligible_subtotal numeric(10, 2) := 0;
  v_bottle_quantity integer := 0;
  v_pickup_discount numeric(10, 2) := 0;
  v_promotion_discount numeric(10, 2) := 0;
  v_discount numeric(10, 2) := 0;
  v_total numeric(10, 2);
  v_shipping_fee numeric(10, 2) := 0;
  v_promotion_code text := upper(regexp_replace(coalesce(p_promotion_code, ''), '\s+', '', 'g'));
  v_delivery_zip_code text := regexp_replace(coalesce(p_delivery_zip_code, ''), '\D', '', 'g');
  v_delivery_zone_name text := null;
  v_delivery_estimate_days integer := null;
  v_promotion public.promotions%rowtype;
  v_delivery_zone public.delivery_zones%rowtype;
  v_item record;
  v_updated_count integer;
begin
  if v_user_id is null then
    raise exception 'Nao autenticado.';
  end if;

  select * into strict v_settings from public.checkout_settings where singleton;
  if p_payment_method = 'Cartao (Link)' and not v_settings.credit_card_enabled then
    raise exception 'O pagamento com cartão de crédito está desativado.';
  end if;

  if coalesce(jsonb_typeof(p_cart_items), '') <> 'array' or jsonb_array_length(p_cart_items) = 0 then
    raise exception 'Pedido invalido.';
  end if;

  create temp table checkout_items (
    product_id uuid primary key,
    requested_name text,
    quantity integer not null check (quantity > 0)
  ) on commit drop;

  insert into checkout_items (product_id, requested_name, quantity)
  select item.id::uuid, max(nullif(trim(item.name), '')), sum(greatest(1, coalesce(item.quantity, 1)))::integer
  from jsonb_to_recordset(p_cart_items) as item(id text, name text, quantity numeric)
  group by item.id::uuid;

  if not exists (select 1 from checkout_items) then
    raise exception 'Pedido invalido.';
  end if;

  if exists (
    select 1 from checkout_items
    left join public.produtos as product on product.id = checkout_items.product_id
    where product.id is null or product.publicado is not true
  ) then
    raise exception 'Nao foi possivel validar os produtos.';
  end if;

  if exists (
    select 1 from checkout_items
    join public.produtos as product on product.id = checkout_items.product_id
    where nullif(trim(product.sku_sankhya), '') is null
  ) then
    raise exception 'Produto sem codigo de estoque.';
  end if;

  if exists (
    select 1 from checkout_items
    join public.produtos as product on product.id = checkout_items.product_id
    left join public.stock_levels as stock on stock.product_code = trim(product.sku_sankhya)
    where coalesce(stock.quantity, -1) < checkout_items.quantity
  ) then
    raise exception 'Estoque insuficiente para concluir o pedido.';
  end if;

  select coalesce(sum(checkout_items.quantity * catalog_products.effective_price), 0)::numeric(10, 2),
         coalesce(sum(checkout_items.quantity * greatest(1, coalesce(catalog_products.kit_item_count, 1))), 0)::integer
    into v_subtotal, v_bottle_quantity
  from checkout_items
  join public.catalog_products on catalog_products.id = checkout_items.product_id;

  if p_delivery_method = 'Retirada na Loja' and v_settings.pickup_discount_enabled then
    v_pickup_discount := (v_subtotal * 0.05)::numeric(10, 2);
  end if;

  if v_promotion_code <> '' then
    select * into v_promotion
    from public.promotions
    where code = v_promotion_code
      and is_active = true
      and (starts_at is null or starts_at <= now())
      and (ends_at is null or ends_at >= now())
    limit 1;

    if not found then
      raise exception 'Cupom invalido ou expirado.';
    end if;

    if v_promotion.requires_first_purchase and exists (
      select 1 from public.orders where user_id = v_user_id
    ) then
      raise exception 'Cupom valido somente para primeira compra.';
    end if;

    if v_subtotal < v_promotion.min_subtotal then
      raise exception 'Cupom nao atende ao valor minimo do pedido.';
    end if;

    if v_promotion.min_item_quantity is not null and v_bottle_quantity < v_promotion.min_item_quantity then
      raise exception 'Cupom nao atende a quantidade minima de garrafas.';
    end if;

    select coalesce(sum(checkout_items.quantity * catalog_products.effective_price), 0)::numeric(10, 2)
      into v_eligible_subtotal
    from checkout_items
    join public.catalog_products on catalog_products.id = checkout_items.product_id
    where v_promotion.scope = 'store'
       or checkout_items.product_id = any(v_promotion.applicable_product_ids);

    if v_eligible_subtotal <= 0 then
      raise exception 'Cupom nao se aplica aos produtos do carrinho.';
    end if;

    v_promotion_discount := case
      when v_promotion.discount_type = 'percent'
        then v_eligible_subtotal * (v_promotion.discount_value / 100)
      else v_promotion.discount_value
    end;

    if v_promotion.max_discount is not null then
      v_promotion_discount := least(v_promotion_discount, v_promotion.max_discount);
    end if;

    v_promotion_discount := least(v_eligible_subtotal, greatest(0, v_promotion_discount))::numeric(10, 2);
  else
    v_promotion_code := null;
  end if;

  v_discount := least(v_subtotal, v_pickup_discount + v_promotion_discount)::numeric(10, 2);

  if p_delivery_method = 'Entrega no Endereco' then
    if length(v_delivery_zip_code) <> 8 then
      raise exception 'Informe um CEP valido para entrega.';
    end if;

    select * into v_delivery_zone
    from public.delivery_zones
    where is_active = true
      and zip_start <= v_delivery_zip_code
      and zip_end >= v_delivery_zip_code
    order by fee asc
    limit 1;

    if not found then
      raise exception 'Ainda nao entregamos neste CEP.';
    end if;

    v_shipping_fee := case
      when v_delivery_zone.free_shipping_min_subtotal is not null
        and v_subtotal >= v_delivery_zone.free_shipping_min_subtotal then 0
      else v_delivery_zone.fee
    end;
    v_delivery_zone_name := v_delivery_zone.name;
    v_delivery_estimate_days := v_delivery_zone.estimate_days;
  else
    v_delivery_zip_code := null;
  end if;

  v_total := (v_subtotal - v_discount + v_shipping_fee)::numeric(10, 2);

  insert into public.orders (
    user_id, status, total_amount, delivery_type, payment_method, delivery_address,
    discount_amount, subtotal_amount, promotion_code, delivery_zip_code,
    delivery_zone_name, delivery_estimate_days, shipping_fee, customer_name, customer_phone,
    card_installment_limit
  ) values (
    v_user_id, 'pending', v_total, p_delivery_method, p_payment_method, p_delivery_address,
    v_discount, v_subtotal, v_promotion_code, v_delivery_zip_code,
    v_delivery_zone_name, v_delivery_estimate_days, v_shipping_fee,
    nullif(trim(coalesce(p_customer_name, '')), ''),
    nullif(trim(coalesce(p_customer_phone, '')), ''),
    case when p_payment_method = 'Cartao (Link)' then v_settings.max_card_installments end
  ) returning id into v_order_id;

  insert into public.order_items (
    order_id, wine_id, product_id, product_name, quantity, unit_price,
    base_unit_price, discount_percent, product_promotion_id
  )
  select v_order_id, null, checkout_items.product_id,
         coalesce(checkout_items.requested_name, catalog_products.nome), checkout_items.quantity,
         catalog_products.effective_price, catalog_products.base_price,
         catalog_products.discount_percent, catalog_products.promotion_id
  from checkout_items
  join public.catalog_products on catalog_products.id = checkout_items.product_id;

  for v_item in
    select checkout_items.product_id, trim(product.sku_sankhya) as product_code, checkout_items.quantity
    from checkout_items
    join public.produtos as product on product.id = checkout_items.product_id
  loop
    update public.stock_levels
      set quantity = quantity - v_item.quantity, updated_at = now(), source = 'order'
      where product_code = v_item.product_code and quantity >= v_item.quantity;
    get diagnostics v_updated_count = row_count;
    if v_updated_count <> 1 then
      raise exception 'Estoque insuficiente para concluir o pedido.';
    end if;
    update public.produtos set estoque = greatest(estoque - v_item.quantity, 0)
    where id = v_item.product_id;
  end loop;

  update public.orders set stock_reserved_at = now() where id = v_order_id;
  return v_order_id;
end;
$$;

create or replace function app_private.begin_pagarme_payment(
  p_attempt_id uuid,
  p_order_id uuid,
  p_user_id uuid,
  p_method text,
  p_installments integer,
  p_capture_mode text
)
returns public.payment_transactions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_transaction public.payment_transactions%rowtype;
begin
  select * into v_order
  from public.orders
  where id = p_order_id and user_id = p_user_id
  for update;

  if not found then
    raise exception 'Pedido nao encontrado.';
  end if;

  if v_order.status = 'cancelled' or v_order.payment_status in ('paid', 'refunded') then
    raise exception 'Pedido nao esta disponivel para pagamento.';
  end if;

  if (p_method = 'pix' and v_order.payment_method <> 'Pix')
    or (p_method = 'credit_card' and v_order.payment_method <> 'Cartao (Link)')
    or p_method not in ('pix', 'credit_card') then
    raise exception 'Forma de pagamento nao corresponde ao pedido.';
  end if;

  if p_installments is null or p_installments not between 1 and 6 then
    raise exception 'Parcelamento invalido.';
  end if;

  select * into v_transaction
  from public.payment_transactions
  where order_id = p_order_id
    and provider = 'pagarme'
    and status in ('processing', 'waiting_payment', 'authorized', 'paid', 'unknown')
  order by created_at desc
  limit 1
  for update;

  if found then
    if v_transaction.method <> p_method then
      raise exception 'Pedido possui outra cobranca em andamento.';
    end if;
    return v_transaction;
  end if;

  insert into public.payment_transactions (
    id, order_id, user_id, provider, method, status, amount_cents, installments, capture_mode
  ) values (
    p_attempt_id, p_order_id, p_user_id, 'pagarme', p_method, 'processing',
    round(v_order.total_amount * 100)::integer,
    case when p_method = 'credit_card'
      then least(p_installments, coalesce(v_order.card_installment_limit, 3))
      else 1
    end,
    p_capture_mode
  )
  returning * into v_transaction;

  update public.orders
  set payment_provider = 'pagarme', payment_status = 'pending', payment_error = null
  where id = p_order_id;

  return v_transaction;
end;
$$;

notify pgrst, 'reload schema';
