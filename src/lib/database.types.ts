/**
 * Typed shape of the JR Importers Postgres schema.
 *
 * Hand-authored from `supabase/migrations/*.sql` so the app is type-safe today.
 * Once the Supabase CLI is linked, `npm run gen:types` overwrites this file
 * from the live database — keep the two in sync by regenerating after every
 * migration rather than editing rows here by hand.
 *
 * Convention: `numeric` -> number, `timestamptz`/`date` -> ISO string,
 * `jsonb` -> a narrowed domain type where one exists, else `Json`.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

/**
 * Insert/Update shapes derived from the row.
 * `R` names the columns that have no default and must be supplied on insert.
 */
type Table<Row, R extends keyof Row = never> = {
  Row: Row;
  Insert: Partial<Omit<Row, R>> & Pick<Row, R>;
  Update: Partial<Row>;
  Relationships: [];
};

/* ── Line items stored as jsonb ──────────────────────────────────────────── */

/** A sold/quoted line. Written by POS, checkout, quotes, laybys and invoices. */
export type LineItem = {
  product_id?: number | null;
  name: string;
  sku?: string | null;
  /** Unit price at the time of sale — never re-read from `products`. */
  price: number;
  /**
   * The normal price, when `price` is a sale price. A layby goes back to it:
   * laybys are always at the normal price.
   */
  was_price?: number | null;
  /** Ordered while none were on the shelf; the shop sources the unit. */
  on_order?: boolean;
  /** Unit cost at the time of sale, for margin reporting. Same reasoning. */
  cost_price?: number | null;
  quantity: number;
  color?: string | null;
  /**
   * The specific handsets on this line, one serial per unit.
   *
   * `imei` holds the first of them so older screens that read a single serial
   * keep working; `imeis` is the full list once a line covers more than one.
   */
  imei?: string | null;
  imeis?: string[] | null;
  /** Set for non-stock lines (repairs, delivery, handling). */
  service_code?: string | null;
  line_total?: number;
}

/** A payment against a layby. */
export type LaybyPayment = {
  amount: number;
  method: string;
  date: string;
  by?: string | null;
}

/** Goods handed over at the till and drawn from a layby (tender "Layby"). */
export type LaybyCollection = {
  order_id: string;
  invoice_number: string | null;
  amount: number;
  date: string;
  /** The names of what was rung up, comma-separated. */
  items?: string | null;
  till_shift_id?: number | null;
}

/** One counted line in a stock take. */
export type StockTakeItem = {
  product_id: number;
  name: string;
  sku?: string | null;
  system_qty: number;
  counted_qty: number;
  variance: number;
}

/** Technician bench check, mirroring the boxes on the printed job card. */
export type JobCardChecks = {
  lcd?: boolean;
  touch?: boolean;
  ringer?: boolean;
  volume?: boolean;
  power?: boolean;
  charge?: boolean;
  ear_speaker?: boolean;
  mic?: boolean;
  cameras?: boolean;
  signed?: boolean;
};

/* ── Row shapes ──────────────────────────────────────────────────────────── */

export type UserRow = {
  id: string;
  username: string | null;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  role: string;
  active: boolean;
  password_hash: string | null;
  cart: Json;
  last_login: string | null;
  created_at: string;
  updated_at: string;
}

export type CustomerRow = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
  customer_type: string;
  credit_limit: number;
  active: boolean;
  /** Account code carried over from IQ Retail, unique where present. */
  account_code: string | null;
  opened_date: string | null;
  last_invoice_date: string | null;
  last_invoice_amount: number | null;
  last_payment_date: string | null;
  last_payment_amount: number | null;
  /** The complete IQ record this row was imported from, IQ's own field names. */
  iq_data: Record<string, string> | null;
  created_at: string;
  updated_at: string;
}

export type SupplierRow = {
  id: number;
  name: string;
  company: string | null;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  payment_terms: string | null;
  active: boolean;
  /** Account code carried over from IQ Retail, unique where present. */
  account_code: string | null;
  last_invoice_date: string | null;
  last_invoice_amount: number | null;
  /** The complete IQ record this row was imported from, IQ's own field names. */
  iq_data: Record<string, string> | null;
  created_at: string;
  updated_at: string;
}

export type ProductRow = {
  id: number;
  name: string;
  brand: string | null;
  category: string | null;
  description: string | null;
  price: number;
  cost_price: number;
  stock: number;
  reorder_level: number;
  sku: string | null;
  barcode: string | null;
  color: string | null;
  image: string | null;
  image1: string | null;
  image2: string | null;
  image3: string | null;
  image4: string | null;
  image5: string | null;
  spec_display: string | null;
  spec_processor: string | null;
  spec_ram: string | null;
  spec_storage: string | null;
  spec_battery: string | null;
  spec_back_camera: string | null;
  spec_front_camera: string | null;
  spec_os: string | null;
  spec_weight: string | null;
  spec_extras: string | null;
  active: boolean;
  /** Listed on the public storefront. Counter-only stock is active but not shown. */
  show_online: boolean;
  featured: boolean;
  /** Promotional price, charged only while a promotion is running and only when below price. */
  sale_price: number | null;
  /** Stays on the website and can be ordered at stock 0; the unit is sourced after the sale. */
  allow_backorder: boolean;
  /** Part of the running promotion even without a sale price (packages at the normal price). */
  in_promotion: boolean;
  /** Short package or deal text shown while a promotion runs, e.g. "Free case + glass". */
  deal_note: string | null;
  created_at: string;
  updated_at: string;
}

/** A sale window. See 20261123000000_black_friday_sale.sql. */
export type PromotionRow = {
  id: number;
  name: string;
  theme: string;
  starts_on: string;
  ends_on: string;
  active: boolean;
  created_at: string;
  updated_at: string;
};

/** What the public may read of a product: everything but what the shop paid. */
export type PublicProductRow = Omit<ProductRow, 'cost_price'>;

export type OrderRow = {
  id: string;
  user_id: string | null;
  /** web (customer checkout), pos (the till) or invoice (mirrored from a staff invoice). */
  channel: 'web' | 'pos' | 'invoice';
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  customer_city: string | null;
  customer_region: string | null;
  delivery_address: string | null;
  delivery_method: string | null;
  items: LineItem[];
  subtotal: number | null;
  subtotal_amount: number | null;
  vat_amount: number | null;
  total_amount: number;
  payment_method: string | null;
  /** Tender breakdown on a sale paid more than one way; null when paid a single way. */
  payments: Array<{ method: string; amount: number }> | null;
  payment_reference: string | null;
  dpo_trans_ref: string | null;
  status: string;
  loyalty_discount: number;
  coupon_code: string | null;
  coupon_discount: number | null;
  notes: string | null;
  stock_reserved: boolean;
  reservation_expires_at: string | null;
  stock_returned: boolean;
  courier_company: string | null;
  waybill_number: string | null;
  date_dispatched: string | null;
  picked_up_at: string | null;
  paid_at: string | null;
  delivery_notes: string | null;
  till_shift_id: number | null;
  /**
   * Set when this order mirrors an invoice raised at the console. The invoice
   * is the record; the order follows it and is not edited from Orders.
   */
  invoice_id: number | null;
  /** The tax invoice number for this sale, whichever side raised it first. */
  invoice_number: string | null;
  created_at: string;
  updated_at: string;
}

/* ── Bulk pricing ───────────────────────────────────────────────────────── */
/* The weekly dealer price list. None of this touches `products`: these are
   special prices for a list that goes out to dealers, not the shop's own. */

/** A login the shop has bound to a company, for the trade portal. */
export type CompanyPortalUserRow = {
  id: number;
  auth_user_id: string;
  customer_id: string;
  email: string;
  active: boolean;
  invited_by: string | null;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
};

export type BulkSupplierUploadRow = {
  id: number;
  file_name: string;
  storage_path: string | null;
  supplier_name: string | null;
  list_date: string | null;
  row_count: number;
  phone_count: number;
  skipped: Json;
  rows: Json;
  uploaded_by: string | null;
  created_at: string;
};

export type BulkVariantMarkupRow = {
  id: number;
  variant_key: string;
  label: string | null;
  markup_pct: number;
  product_id: number | null;
  updated_by: string | null;
  updated_at: string;
};

export type BulkPriceListRow = {
  id: number;
  pdf_path: string | null;
  brand: string;
  pricing_mode: 'calculated' | 'shop_price';
  upload_id: number | null;
  week_start: string;
  import_vat_rate: number;
  sales_vat_rate: number;
  default_markup: number;
  product_count: number;
  in_stock_count: number;
  on_order_count: number;
  status: 'draft' | 'approved' | 'sent' | 'superseded';
  generated_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
};

export type BulkPriceListItemRow = {
  id: number;
  list_id: number;
  variant_key: string;
  display_name: string;
  model: string | null;
  storage_gb: number | null;
  five_g: boolean;
  supplier_cost: number;
  import_vat: number;
  landed_cost: number;
  markup_pct: number;
  price_excl_vat: number;
  sales_vat: number;
  final_price: number;
  stock_status: 'in_stock' | 'on_order' | 'out_of_stock';
  stock_qty: number;
  product_id: number | null;
};

export type BulkRecipientRow = {
  id: number;
  name: string | null;
  email: string;
  active: boolean;
  opted_out_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type BulkDistributionRow = {
  id: number;
  list_id: number;
  subject: string;
  body: string;
  file_name: string | null;
  recipient_count: number;
  started_by: string | null;
  trigger: 'manual' | 'scheduled' | 'test' | 'retry';
  created_at: string;
  finished_at: string | null;
};

export type BulkDeliveryRow = {
  id: number;
  distribution_id: number;
  recipient_id: number | null;
  email: string;
  name: string | null;
  status: 'pending' | 'sending' | 'sent' | 'failed';
  attempts: number;
  error: string | null;
  sent_at: string | null;
  updated_at: string;
};

export type ProductImeiRow = {
  id: number;
  product_id: number | null;
  sku: string | null;
  color: string | null;
  imei: string | null;
  serial_number: string | null;
  image_url: string | null;
  status: string;
  sold_at: string | null;
  order_id: string | null;
  sold_order_id: string | null;
  created_at: string;
  updated_at: string;
}

export type StockMovementRow = {
  id: number;
  product_id: number | null;
  product_name: string | null;
  movement_type: string;
  quantity: number;
  reference_type: string | null;
  reference_id: string | null;
  notes: string | null;
  user_name: string | null;
  created_at: string;
}

/** `{ "200": 4, "0.50": 8 }` — face value to piece count. */
export type DenominationCounts = Record<string, number>;

/** One line of the closing phone count. Advisory: it never moves stock. */
export type ShiftStockLine = {
  product_id: number;
  name: string;
  system_qty: number;
  counted_qty: number;
  variance: number;
};

/** One line on a refund. `restock` false leaves a faulty unit off the shelf. */
export type RefundLine = {
  product_id: number | null;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  restock: boolean;
  imei?: string | null;
};

export type RefundRow = {
  id: number;
  refund_number: number;
  order_id: string | null;
  original_reference: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  reason: string;
  method: string;
  items: RefundLine[];
  total_amount: number;
  status: string;
  restocked: boolean;
  requested_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  declined_reason: string | null;
  till_shift_id: number | null;
  created_at: string;
  updated_at: string;
}

/** Written by trigger; never by the app. See 20260807050000_activity_log.sql. */
export type ActivityLogRow = {
  id: number;
  actor: string | null;
  actor_id: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  summary: string | null;
  changes: Record<string, unknown[]> | null;
  created_at: string;
}

export type AccountingPeriodRow = {
  id: number;
  period_from: string;
  period_to: string;
  status: string;
  locked_at: string | null;
  locked_by: string | null;
  notes: string | null;
  created_at: string;
}

export type ClientErrorRow = {
  id: number;
  fingerprint: string;
  message: string;
  stack: string | null;
  surface: string | null;
  url: string | null;
  actor: string | null;
  user_agent: string | null;
  context: Record<string, unknown> | null;
  seen_count: number;
  first_seen: string;
  last_seen: string;
  resolved_at: string | null;
  resolved_by: string | null;
}

export type AlertRow = {
  id: number;
  kind: string;
  severity: string;
  title: string;
  detail: string | null;
  dedupe_key: string;
  entity: string | null;
  entity_id: string | null;
  acknowledged_at: string | null;
  acknowledged_by: string | null;
  created_at: string;
}

export type TillShiftRow = {
  id: number;
  till_id: number;
  cashier_name: string | null;
  opening_float: number;
  opening_time: string;
  closing_time: string | null;
  expected_cash: number | null;
  /** Cash left in the drawer as the next shift's float. */
  float_retained: number | null;
  /** Counted cash less the retained float — the amount to bank. */
  cash_banked: number | null;
  actual_cash: number | null;
  cash_variance: number | null;
  total_sales: number | null;
  cash_sales: number | null;
  card_sales: number | null;
  transaction_count: number;
  status: string;
  opening_denominations: DenominationCounts;
  closing_denominations: DenominationCounts;
  closing_stock_count: ShiftStockLine[];
  stock_variance_total: number;
  petty_cash_total: number;
  refunds_total: number;
  amended_at: string | null;
  amended_by: string | null;
  amend_reason: string | null;
  variance_accepted_by: string | null;
  variance_accepted_reason: string | null;
  variance_accepted_at: string | null;
  /** The card machine's own total for the shift, off the swipe slip. */
  counted_card: number | null;
  /** Slip total less the card takings the till recorded. */
  card_variance: number | null;
  /** Why the slip and the till differ; required to close when they do. */
  card_variance_reason: string | null;
  card_variance_by: string | null;
  card_variance_at: string | null;
  original_denominations: DenominationCounts | null;
  original_counted: number | null;
  closed_by: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type ExpenseRow = {
  id: number;
  category: string | null;
  description: string;
  amount: number;
  supplier_vendor: string | null;
  receipt_number: string | null;
  payment_method: string | null;
  tax_deductible: boolean;
  notes: string | null;
  expense_date: string;
  till_shift_id: number | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type SettingRow = {
  id: number;
  key: string;
  value: Json;
  created_at: string;
  updated_at: string;
}

export type HeroImageRow = {
  id: number;
  title: string | null;
  image_url: string;
  link_url: string | null;
  order_index: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export type ServiceChargeRow = {
  id: number;
  name: string;
  code: string | null;
  description: string | null;
  category: string;
  price: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export type InvoiceRow = {
  id: number;
  /** Assigned by the database, in creation order. Never sent by the client. */
  invoice_number: string | null;
  /** The repair this invoice settles, when it was raised for a job card. */
  job_card_id: number | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_email: string | null;
  items: LineItem[];
  subtotal_amount: number;
  vat_amount: number;
  /**
   * False on a zero-rated document — commission and the like. The lines are
   * VAT-inclusive either way, so the total does not move: `vat_amount` is 0
   * and `subtotal_amount` is the whole total.
   */
  charge_vat: boolean;
  total_amount: number;
  due_date: string | null;
  status: string;
  paid_at: string | null;
  /** The customer's own purchase order number, printed on the invoice. */
  po_number: string | null;
  /** Free text printed under the totals. */
  notes: string | null;
  /** 'invoice' for a sales document; set on rows carried over from IQ. */
  doc_type: string | null;
  /** 'iq-import' marks history brought across from IQ Retail. */
  source: string | null;
  /** The shift this invoice was raised in: the cash-up that counts it as a sale. */
  till_shift_id: number | null;
  /** The shift it was settled in: the cash-up whose drawer carries the money. Null while unpaid. */
  paid_till_shift_id: number | null;
  payment_method: string | null;
  /** The POS/checkout order this invoice was raised from, when there is one. */
  order_id: string | null;
  /** Whether raising this invoice already took the stock. */
  stock_taken: boolean;
  /** The complete IQ document header this row was imported from. */
  iq_data: Record<string, string> | null;
  created_at: string;
  updated_at: string;
}

/** A line on a delivery. `imeis` is empty for anything not serial-tracked. */
/** One captured unit on a delivery line: its own IMEI, its own colour. */
export type IntakeUnit = { imei: string; color: string | null };

export type IntakeLine = {
  product_id: number | null;
  name: string;
  sku?: string | null;
  color?: string | null;
  quantity: number;
  unit_cost: number;
  line_total: number;
  /**
   * Captured units. Older drafts stored bare IMEI strings with one colour on
   * the line; the GRV editor normalises those on load, and receive_grv()
   * accepts both shapes.
   */
  imeis: IntakeUnit[];
};

export type PurchaseOrderRow = {
  id: number;
  supplier_id: number | null;
  supplier_name: string | null;
  items: IntakeLine[];
  total_amount: number;
  notes: string | null;
  status: string;
  expected_date: string | null;
  received_at: string | null;
  created_at: string;
  updated_at: string;
}

export type GrvRow = {
  id: number;
  supplier_id: number | null;
  supplier_name: string | null;
  supplier_invoice_no: string | null;
  invoice_date: string | null;
  po_number: string | null;
  purchase_order_id: number | null;
  items: IntakeLine[];
  total_amount: number;
  notes: string | null;
  status: string;
  /** Set once and only once, by receive_grv. Its presence means posted. */
  posted_at: string | null;
  posted_by: string | null;
  received_by: string | null;
  created_at: string;
  updated_at: string;
}

export type CouponRow = {
  /** Products this coupon applies to. Null or empty means the whole catalogue. */
  product_ids: number[] | null;
  id: number;
  code: string;
  discount_type: string;
  discount_value: number;
  discount_percent: number | null;
  min_purchase: number;
  max_uses: number | null;
  times_used: number;
  valid_from: string | null;
  valid_until: string | null;
  notes: string | null;
  active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type CouponUsageRow = {
  id: number;
  coupon_id: number | null;
  coupon_code: string | null;
  order_id: string | null;
  customer_name: string | null;
  customer_email: string | null;
  discount_amount: number | null;
  order_total: number | null;
  used_at: string;
}

export type BlockedUserRow = {
  id: number;
  email: string;
  reason: string | null;
  active: boolean;
  created_at: string;
}

export type MessageRow = {
  id: number;
  name: string | null;
  email: string | null;
  message: string | null;
  created_at: string;
}

export type SpecialOrderRequestRow = {
  id: number;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  requested_product: string;
  preferred_color_storage: string | null;
  target_budget: number | null;
  city: string | null;
  needed_by: string | null;
  notes: string | null;
  status: string;
  quoted_price: number | null;
  deposit_amount: number | null;
  supplier_reference: string | null;
  admin_notes: string | null;
  created_at: string;
  updated_at: string;
}

export type StockAlertRequestRow = {
  id: number;
  product_id: number | null;
  product_name: string | null;
  preferred_color: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  channel: string;
  status: string;
  notified_at: string | null;
  created_at: string;
  updated_at: string;
}

export type QuoteRow = {
  id: number;
  quote_number: string | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  items: LineItem[];
  subtotal_amount: number;
  vat_amount: number;
  /** As on an invoice: false leaves the quote zero-rated. */
  charge_vat: boolean;
  total_amount: number;
  status: string;
  valid_until: string | null;
  notes: string | null;
  converted_order_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type LaybyRow = {
  id: number;
  layby_number: string | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  /** Set when the laybuy was opened on the online shop. */
  user_id: string | null;
  product_id: number | null;
  color: string | null;
  source: 'store' | 'online' | string;
  items: LineItem[];
  total_amount: number;
  deposit_amount: number;
  paid_amount: number;
  balance_amount: number;
  /** Goods handed over so far, at the price they were invoiced at. */
  collected_amount: number;
  /** Paid in, less collected: money still held for goods not yet taken. */
  held_amount: number;
  payments: LaybyPayment[];
  collections: LaybyCollection[];
  status: string;
  due_date: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type AccountTransactionRow = {
  id: number;
  account_type: string;
  customer_id: string | null;
  supplier_id: number | null;
  party_name: string | null;
  txn_type: string;
  amount: number;
  method: string | null;
  reference: string | null;
  doc_type: string | null;
  doc_id: string | null;
  notes: string | null;
  txn_date: string;
  created_by: string | null;
  created_at: string;
}

export type JobCardRow = {
  id: number;
  job_number: number;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  handset_type: string | null;
  imei: string | null;
  fault: string | null;
  physical_condition: string | null;
  /** Dot indices such as `1-2-5-8-9`, or a PIN. Never sent to the guest page. */
  pattern_pin: string | null;
  deposit: number;
  /** How the deposit was paid. Null until one is taken. */
  deposit_method: string | null;
  /**
   * The shift the deposit was taken in, stamped once when it is first
   * entered. This is what puts the money on a cash up.
   */
  deposit_till_shift_id: number | null;
  deposit_taken_at: string | null;
  cost: number;
  handling_fee: number;
  checks: JobCardChecks;
  technician: string | null;
  status: string;
  notes: string | null;
  accept_token: string;
  accepted_at: string | null;
  accepted_name: string | null;
  accepted_signature: string | null;
  accepted_user_agent: string | null;
  quote_amount: number | null;
  quote_note: string | null;
  quote_sent_at: string | null;
  quote_responded_at: string | null;
  quote_approved: boolean | null;
  collected_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type StockTakeRow = {
  id: number;
  reference: string | null;
  status: string;
  items: StockTakeItem[];
  total_variance: number;
  total_items: number;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

/** An insurance, warranty or supplier claim for damaged or failed stock. */
export type DamageReportRow = {
  id: number;
  report_number: string;
  claim_type: string;
  status: string;
  /** Null once the item itself has been written off and deleted. */
  product_id: number | null;
  product_name: string;
  imei: string | null;
  purchase_invoice: string | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  supplier_id: number | null;
  supplier_name: string | null;
  incident_date: string | null;
  reported_date: string;
  description: string;
  cause: string | null;
  claim_amount: number;
  settled_amount: number | null;
  /** Public URLs of the evidence photographs. */
  photos: string[];
  claim_reference: string | null;
  notes: string | null;
  /** Who the letter is addressed to, e.g. "Sanlam Insurance". */
  insurer_name: string | null;
  insurer_contact: string | null;
  insurer_phone: string | null;
  /** Who signs the letter — often the technician, not the person typing it. */
  signed_by: string | null;
  discontinued: boolean;
  /** The assessment conclusion, e.g. "water damage". */
  finding: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

/* ── Database ────────────────────────────────────────────────────────────── */

export type Database = {
  public: {
    Tables: {
      account_transactions: Table<AccountTransactionRow, 'account_type' | 'txn_type'>;
      blocked_users: Table<BlockedUserRow, 'email'>;
      coupon_usage: Table<CouponUsageRow>;
      coupons: Table<CouponRow, 'code'>;
      customers: Table<CustomerRow>;
      damage_reports: Table<DamageReportRow, 'product_name' | 'description'>;
      expenses: Table<ExpenseRow, 'description'>;
      grvs: Table<GrvRow>;
      hero_images: Table<HeroImageRow, 'image_url'>;
      promotions: Table<PromotionRow, 'name' | 'starts_on' | 'ends_on'>;
      invoices: Table<InvoiceRow>;
      job_cards: Table<JobCardRow, 'customer_name' | 'customer_phone'>;
      laybys: Table<LaybyRow>;
      messages: Table<MessageRow>;
      orders: Table<OrderRow>;
      bulk_supplier_uploads: Table<BulkSupplierUploadRow>;
      bulk_variant_markups: Table<BulkVariantMarkupRow>;
      bulk_price_lists: Table<BulkPriceListRow>;
      bulk_price_list_items: Table<BulkPriceListItemRow>;
      bulk_recipients: Table<BulkRecipientRow>;
      bulk_distributions: Table<BulkDistributionRow>;
      bulk_deliveries: Table<BulkDeliveryRow>;
      company_portal_users: Table<CompanyPortalUserRow>;
      product_imeis: Table<ProductImeiRow>;
      products: Table<ProductRow, 'name'>;
      purchase_orders: Table<PurchaseOrderRow>;
      quotes: Table<QuoteRow>;
      service_charges: Table<ServiceChargeRow, 'name'>;
      settings: Table<SettingRow, 'key'>;
      special_order_requests: Table<SpecialOrderRequestRow, 'requested_product'>;
      stock_alert_requests: Table<StockAlertRequestRow>;
      stock_movements: Table<StockMovementRow, 'movement_type'>;
      stock_takes: Table<StockTakeRow>;
      suppliers: Table<SupplierRow, 'name'>;
      till_shifts: Table<TillShiftRow>;
      refunds: Table<RefundRow>;
      activity_log: Table<ActivityLogRow>;
      accounting_periods: Table<AccountingPeriodRow>;
      client_errors: Table<ClientErrorRow>;
      alerts: Table<AlertRow>;
      users: Table<UserRow>;
    };
    // `{ [_ in never]: never }` is the empty-record shape supabase-js's
    // GenericSchema constraint accepts. `Record<string, never>` does not — it
    // makes every lookup resolve to `never` and silently untypes the client.
    Views: {
      /**
       * Full product rows, `cost_price` included, for staff only. The public
       * cannot select `cost_price` on `products`, so anything that needs the
       * cost reads it here.
       */
      products_staff: {
        Row: ProductRow;
        Relationships: [];
      };
      /**
       * Commission billed against each till shift, by its SVC-COMMISSION
       * line. Recomputed from the documents on every read, so an invoice
       * corrected after the till closed cannot leave a stale figure behind.
       */
      till_shift_commission: {
        Row: {
          shift_id: number;
          commission_sales: number;
          commission_count: number;
        };
        Relationships: [];
      };
    };
    Functions: {
      is_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      validate_coupon: {
        Args: { p_code: string; p_cart_total: number };
        Returns: Json;
      };
      validate_voucher: {
        Args: { p_code: string };
        Returns: Json;
      };
      /* Bulk pricing — the weekly dealer price list; see 20261020000000. */
      bulk_dashboard: { Args: Record<PropertyKey, never>; Returns: Json };
      bulk_save_upload: {
        Args: {
          p_file_name: string;
          p_rows: Json;
          p_skipped?: Json;
          p_supplier_name?: string | null;
          p_list_date?: string | null;
          p_storage_path?: string | null;
        };
        Returns: number;
      };
      bulk_generate_list: { Args: { p_upload_id: number }; Returns: number };
      bulk_generate_catalogue_list: {
        Args: { p_brand?: string; p_categories?: string[] };
        Returns: number;
      };
      bulk_recalculate: { Args: { p_list_id: number }; Returns: number };
      bulk_approve_list: { Args: { p_list_id: number }; Returns: void };
      bulk_set_pdf_path: { Args: { p_list_id: number; p_path: string }; Returns: void };
      bulk_set_markup: {
        Args: { p_variant_key: string; p_markup: number; p_label?: string | null };
        Returns: void;
      };
      bulk_clear_markup: { Args: { p_variant_key: string }; Returns: void };
      bulk_start_distribution: {
        Args: {
          p_list_id: number;
          p_recipient_ids?: number[] | null;
          p_subject?: string | null;
          p_body?: string | null;
          p_file_name?: string | null;
          p_trigger?: string;
        };
        Returns: Json;
      };
      bulk_retry_failed: { Args: { p_distribution_id: number }; Returns: number };
      bulk_shop_price_preview: {
        Args: { p_list_id: number };
        Returns: Array<{
          product_id: number;
          display_name: string;
          dealer_price: number;
          shop_price: number;
          target_price: number;
          change: number;
        }>;
      };
      bulk_apply_shop_prices: { Args: { p_list_id: number }; Returns: Json };
      /* Company portals — dealer pricing for account customers. */
      portal_me: { Args: Record<PropertyKey, never>; Returns: Json };
      portal_catalogue: {
        Args: Record<PropertyKey, never>;
        Returns: Array<{
          item_id: number;
          product_id: number | null;
          brand: string;
          display_name: string;
          storage_gb: number | null;
          five_g: boolean;
          price: number;
          in_stock: boolean;
          on_hand: number;
          image: string | null;
          week_start: string;
        }>;
      };
      portal_my_quotes: {
        Args: Record<PropertyKey, never>;
        Returns: Array<{
          id: number;
          quote_number: string;
          created_at: string;
          valid_until: string | null;
          status: string;
          total_amount: number;
          items: Json;
        }>;
      };
      portal_request_quote: { Args: { p_items: Json; p_note?: string | null }; Returns: Json };
      link_portal_login: { Args: { p_email: string; p_customer_id: string }; Returns: Json };
      /**
       * The colours a shopper can pick, without publishing the IMEI beside
       * them; see 20261015010000.
       */
      product_variant_colours: {
        Args: { p_product_id: number };
        Returns: Array<{ color: string | null; available: number }>;
      };
      /** Binds an existing staff record to a login an admin has created. */
      link_staff_login: {
        Args: { p_email: string };
        Returns: Json;
      };
      /** Added by the stock-integrity migration; see 20260806000000. */
      reserve_order_stock: {
        Args: { p_order_id: string };
        Returns: Json;
      };
      release_order_stock: {
        Args: { p_order_id: string };
        Returns: Json;
      };
      /** Raises a CRN credit note against an invoice. Invoices are never deleted. */
      credit_invoice: {
        Args: {
          p_invoice_id: number;
          p_reason?: string | null;
          /** [{ imei: the handset credited, replacement_imei: the one given }] */
          p_replacements?: Json;
        };
        Returns: Json;
      };
      /** Releases reservations older than the 30-minute hold; returns the count. */
      expire_stale_reservations: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      /* Online laybuys; see 20260808010000. Deposit is computed server-side. */
      open_online_layby: {
        Args: {
          p_product_id: number;
          p_color: string | null;
          p_customer_name: string;
          p_customer_phone: string;
          p_customer_email: string;
          p_reference: string;
        };
        Returns: Json;
      };
      pay_online_layby: {
        Args: { p_layby_id: number; p_amount: number; p_reference: string };
        Returns: Json;
      };
      /* Guest job-card surface. The table itself is unreadable without a staff
         session; these three take the link token instead. */
      get_job_card: {
        Args: { p_token: string };
        Returns: Json;
      };
      accept_job_card: {
        Args: { p_token: string; p_name: string; p_signature: string; p_user_agent?: string };
        Returns: Json;
      };
      respond_job_card_quote: {
        Args: { p_token: string; p_approved: boolean };
        Returns: Json;
      };
      /** Server-side cash-up so the till and the back office cannot disagree. */
      till_cash_up: {
        Args: { p_shift_id: number };
        Returns: Json;
      };
      /* Refunds. No direct writes to the table: these are the only way in, so a
         refund cannot be recorded without its stock movement, or the reverse. */
      request_refund: {
        Args: {
          p_reason: string;
          p_method: string;
          p_items: Json;
          p_total: number;
          p_order_id?: string | null;
          p_original_reference?: string | null;
          p_customer_name?: string | null;
          p_customer_phone?: string | null;
        };
        Returns: Json;
      };
      approve_refund: {
        Args: { p_id: number };
        Returns: Json;
      };
      decline_refund: {
        Args: { p_id: number; p_reason?: string | null };
        Returns: Json;
      };
      /** Gross profit for a period, computed server-side. */
      sales_profit: {
        Args: { p_from: string; p_to: string };
        Returns: Json;
      };
      /* Stock intake. Receiving is a posting, not an edit: stock, cost, serials
         and the movement record move together or not at all. */
      receive_grv: {
        Args: { p_id: number };
        Returns: Json;
      };
      grv_from_purchase_order: {
        Args: { p_po_id: number };
        Returns: Json;
      };
      /* Finance. Reports are computed server-side so the figure a manager reads
         and the figure the books hold cannot drift apart. */
      vat_return: { Args: { p_from: string; p_to: string }; Returns: Json };
      /** The listing behind the return: one row per document, IQ's columns. */
      vat_transactions: {
        Args: { p_from: string; p_to: string };
        Returns: Array<{
          tx_date: string;
          reference: string;
          description: string;
          excl: number;
          vat: number;
          incl: number;
          doc_type: string;
          status: string;
        }>;
      };
      stock_valuation: { Args: { p_dead_days?: number }; Returns: Json };
      debtors_ageing: { Args: Record<PropertyKey, never>; Returns: Json };
      supplier_recon: { Args: { p_from: string; p_to: string }; Returns: Json };
      close_period: { Args: { p_from: string; p_to: string; p_notes?: string | null }; Returns: Json };
      reopen_period: { Args: { p_id: number; p_reason: string }; Returns: Json };
      is_period_locked: { Args: { p_when: string }; Returns: boolean };
      /* Error tracking. Repeats fold into a counter rather than a new row. */
      report_client_error: {
        Args: {
          p_fingerprint: string;
          p_message: string;
          p_stack?: string | null;
          p_surface?: string | null;
          p_url?: string | null;
          p_user_agent?: string | null;
          p_context?: Json | null;
        };
        Returns: undefined;
      };
      resolve_client_error: { Args: { p_id: number }; Returns: Json };
      sales_analysis: { Args: { p_from: string; p_to: string }; Returns: Json };
      /**
       * Counts one storefront page view. Open to anonymous shoppers; the
       * first view of a session carries where they came from in `p_landing`.
       */
      record_site_visit: {
        Args: { p_session: string; p_visitor: string; p_path: string; p_landing?: Json | null };
        Returns: undefined;
      };
      /** Visitors, sources, pages and places for the last `p_days` days. Admin only. */
      site_analytics: { Args: { p_days?: number }; Returns: Json };
      generate_alerts: { Args: Record<PropertyKey, never>; Returns: number };
      acknowledge_alert: { Args: { p_id: number }; Returns: Json };
      amend_cash_up: {
        Args: { p_shift_id: number; p_counts: Json; p_reason: string; p_notes?: string | null };
        Returns: Json;
      };
      /**
       * Takes an instalment against a layby: appends it to `payments`,
       * recalculates the balance, closes the layby once settled, and stamps the
       * open shift so the money reaches that day's cash-up.
       */
      take_layby_payment: {
        Args: { p_layby_id: number; p_amount: number; p_method: string };
        Returns: Json;
      };
      staff_has_login: { Args: { p_email: string }; Returns: boolean };
      is_staff: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      denomination_total: {
        Args: { p_counts: Json };
        Returns: number;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
}

/* ── Convenience aliases ─────────────────────────────────────────────────── */

export type Tables = Database['public']['Tables'];
export type TableName = keyof Tables;
export type Row<T extends TableName> = Tables[T]['Row'];
export type Insert<T extends TableName> = Tables[T]['Insert'];
export type Update<T extends TableName> = Tables[T]['Update'];
