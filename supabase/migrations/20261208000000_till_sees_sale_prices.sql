/*
  Christmas 2026: sale prices at the till.

  Black Friday prices were for website orders only. The Christmas sale is in
  store and online, so the till rings up a product's sale price while a
  promotion that is not online-only is running. The till reads products
  through products_staff, which did not carry the sale price.
*/
create or replace view public.products_staff as
 SELECT id,
    name,
    brand,
    category,
    description,
    price,
    cost_price,
    stock,
    reorder_level,
    sku,
    barcode,
    color,
    image,
    image1,
    image2,
    image3,
    image4,
    image5,
    spec_display,
    spec_processor,
    spec_ram,
    spec_storage,
    spec_battery,
    spec_back_camera,
    spec_front_camera,
    spec_os,
    spec_weight,
    spec_extras,
    active,
    featured,
    created_at,
    updated_at,
    show_online,
    sale_price,
    in_promotion
   FROM products p
  WHERE is_staff();
