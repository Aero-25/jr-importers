/*
  Christmas 2026: free-gift reminders at the till.

  A product on a deal can carry a note such as "Free Yesido wired earphones
  with every tablet". The website shows it; the till could not, because it
  reads products through products_staff and the view did not carry the note.
  With it, the till reminds the cashier to hand the gift over when the item
  is rung up.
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
    in_promotion,
    deal_note
   FROM products p
  WHERE is_staff();
