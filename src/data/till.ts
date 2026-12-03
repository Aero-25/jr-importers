import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type {
  DenominationCounts,
  ExpenseRow,
  LineItem,
  OrderRow,
  ShiftStockLine,
  TillShiftRow,
} from '@/lib/database.types';
import { DEFAULT_VAT_RATE, amount, round2, vatFromInclusive } from '@/lib/format';
import { keys } from './keys';

/** One invoice on a cash-up: raised in this shift, settled in it, or both. */
export interface CashUpInvoice {
  id: number;
  invoice_number: string | null;
  doc_type: string;
  customer_name: string | null;
  total_amount: number;
  status: string;
  payment_method: string | null;
  raised_here: boolean;
  settled_here: boolean;
  raised_shift_id: number | null;
  settled_shift_id: number | null;
  created_at: string;
  paid_at: string | null;
}

/**
 * What happened to an invoice in this shift, in the cashier's words. Shared
 * by the screen and the PDF so the two never describe a document differently.
 */
export function cashUpInvoiceNote(inv: CashUpInvoice, shiftId: number): string {
  if (inv.doc_type === 'credit_note') return 'Credit note';
  if (inv.status !== 'paid') return 'Owed';

  const paidBy = inv.payment_method ? `Paid · ${inv.payment_method}` : 'Paid';
  if (inv.settled_here) {
    if (inv.raised_here) return paidBy;
    return inv.raised_shift_id
      ? `${paidBy} · raised on shift #${inv.raised_shift_id}`
      : `${paidBy} · raised with no till open`;
  }
  // Raised here, paid elsewhere: the money is on another cash-up, or on none yet.
  return inv.settled_shift_id && inv.settled_shift_id !== shiftId
    ? `Settled on shift #${inv.settled_shift_id}`
    : 'Paid · not yet on a cash up';
}

/** Everything the cash-up report needs, computed server-side. */
export interface CashUp {
  ok: boolean;
  shift_id: number;
  till_id: number;
  cashier: string | null;
  closed_by: string | null;
  status: string;
  opened_at: string;
  closed_at: string | null;
  opening_float: number;
  cash_sales: number;
  card_sales: number;
  eft_sales: number;
  other_sales: number;
  total_sales: number;
  /**
   * Of the total above, what was commission earned rather than goods sold
   * (the SVC-COMMISSION line). Reported, never subtracted here: a commission
   * taken in cash is still cash in the drawer and must still be counted.
   */
  commission_sales: number;
  commission_count: number;
  transaction_count: number;
  /** Of the totals above, the part that came from invoices raised in the shift. */
  invoice_sales: number;
  invoice_count: number;
  /** The part of that not settled in this shift — still owed, or paid in a later one. */
  invoice_unpaid: number;
  invoice_unpaid_count: number;
  /**
   * Money taken against invoices in this shift, whichever shift raised them.
   * Already inside the tender totals above.
   */
  invoice_paid?: number;
  invoice_paid_count?: number;
  /**
   * Of that, what settled a sale from an earlier shift. The tender lines add
   * up to total sales plus this figure, which is why the report names it.
   */
  invoice_paid_earlier?: number;
  invoice_paid_earlier_count?: number;
  /** Every console invoice raised or settled in this shift, by number. */
  invoices?: CashUpInvoice[];
  /** Payments onto customer accounts taken in this shift. In the tender totals, not in total sales. */
  account_payments?: number;
  account_payment_count?: number;
  /** Layby instalments taken in this shift. Already inside the tender totals. */
  layby_payments: number;
  layby_payment_count: number;
  petty_cash: number;
  /** Approved refunds in this shift. Only the cash ones come out of the drawer. */
  refunds: number;
  cash_refunds: number;
  refund_count: number;
  expected_cash: number;
  counted_cash: number;
  variance: number;
  /** The card machine's own total, off the swipe slip. Null until it is entered. */
  counted_card: number | null;
  /** Slip total less what the till rang up on card. Null until the slip is entered. */
  card_variance: number | null;
  /** Why the slip and the till differ. Null when they agree. */
  card_variance_reason: string | null;
  /** Who gave that reason. */
  card_variance_by: string | null;
  /** What the float should be restored to. From the `till_float_target` setting. */
  float_target: number;
  /** What stays in the drawer. Capped at the counted cash on a thin day. */
  float_retained: number;
  /** Counted cash less the retained float. Never negative. */
  cash_to_bank: number;
  /** How far the float falls short of its target, or 0. */
  float_short: number;
  opening_denominations: DenominationCounts;
  closing_denominations: DenominationCounts;
  stock_count: ShiftStockLine[];
  stock_lines_off: number;
  stock_variance_total: number;
  /** Set only when a manager closed the shift on a drawer that did not balance. */
  variance_accepted_reason?: string | null;
  variance_accepted_by?: string | null;
  notes: string | null;
}

/* ── Shifts ──────────────────────────────────────────────────────────────── */

export function useOpenShift(tillId = 1) {
  return useQuery<TillShiftRow | null, Error>({
    queryKey: keys.openTill(),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('till_shifts')
        .select('*')
        .eq('till_id', tillId)
        .eq('status', 'Open')
        .order('opening_time', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },
  });
}

/**
 * Commission billed against each shift, keyed by shift id.
 *
 * Read from the `till_shift_commission` view rather than a column on the
 * shift, so a commission invoice corrected after the till closed is reflected
 * straight away — the same reason the cash-up report is re-derived on open
 * rather than read back from what was written at close.
 */
export function useCommissionByShift() {
  return useQuery<Record<number, number>, Error>({
    queryKey: keys.shiftCommission(),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('till_shift_commission')
        .select('shift_id, commission_sales');
      if (error) throw new Error(error.message);
      const byShift: Record<number, number> = {};
      for (const row of data ?? []) {
        byShift[Number(row.shift_id)] = Number(row.commission_sales ?? 0);
      }
      return byShift;
    },
  });
}

export function useShifts(limit = 60) {
  return useQuery<TillShiftRow[], Error>({
    queryKey: keys.list('till_shifts', { recent: limit }),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('till_shifts')
        .select('*')
        .order('opening_time', { ascending: false })
        .limit(limit);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

/**
 * Opens a till against a counted drawer.
 *
 * The float is the sum of the denominations, never a typed figure — a typed
 * float is an assertion, a counted one is evidence, and at close the gap
 * between the two is the only number worth discussing.
 */
export function useOpenTill() {
  const qc = useQueryClient();

  return useMutation<
    TillShiftRow,
    Error,
    { tillId?: number; cashierName: string; counts: DenominationCounts; total: number }
  >({
    mutationFn: async ({ tillId = 1, cashierName, counts, total }) => {
      const { data: existing } = await supabase
        .from('till_shifts')
        .select('id')
        .eq('till_id', tillId)
        .eq('status', 'Open')
        .maybeSingle();
      if (existing) throw new Error('This till already has an open shift. Close it first.');

      const { data, error } = await supabase
        .from('till_shifts')
        .insert({
          till_id: tillId,
          cashier_name: cashierName,
          opening_float: total,
          opening_denominations: counts,
          status: 'Open',
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.table('till_shifts') }),
  });
}

/** What closing came back with: the reconciliation, and whether it went through. */
export interface CloseOutcome {
  summary: CashUp;
  /** False when the drawer did not balance and nobody accepted it: the shift is still open. */
  closed: boolean;
}

/** The drawer balances when counted and expected agree to the cent. */
export function drawerBalances(summary: CashUp): boolean {
  return Math.abs(summary.variance) < 0.005;
}

/** The card machine agrees with what the till rang up on card. */
export function cardAgrees(summary: CashUp): boolean {
  return Math.abs(summary.card_variance ?? 0) < 0.005;
}

/** Nothing to explain: both counts agree. */
export function countsAgree(summary: CashUp): boolean {
  return drawerBalances(summary) && cardAgrees(summary);
}

/**
 * Closes a shift.
 *
 * Totals come from `till_cash_up` rather than being recomputed here, so the
 * figure written onto the shift is the same one the report shows. The phone
 * count is stored for the report and deliberately does not touch stock.
 *
 * The count is saved first and the reconciliation read back before anything
 * is closed. If the drawer does not balance the shift is left open with the
 * count on it, and the outcome says so: the cashier recounts, or a manager
 * accepts the difference with a reason. The database refuses a close on an
 * unbalanced drawer regardless — this only spares the screen the error.
 */
export function useCloseTill() {
  const qc = useQueryClient();

  return useMutation<
    CloseOutcome,
    Error,
    {
      shift: TillShiftRow;
      counts: DenominationCounts;
      counted: number;
      stockCount: ShiftStockLine[];
      closedBy: string;
      notes?: string;
      /** The card machine's total for the shift, off the swipe slip. */
      countedCard: number;
      /**
       * Why the slip differs from the till's card takings. Required when
       * they differ — a card difference is ordinary, an unexplained one is
       * not — but it needs no manager, unlike a drawer that is out.
       */
      cardReason?: string;
      /** A manager's reason for closing on a count that does not agree. */
      acceptVariance?: string;
    }
  >({
    mutationFn: async ({ shift, counts, counted, stockCount, closedBy, notes, countedCard, cardReason, acceptVariance }) => {
      const variance = stockCount.reduce((n, line) => n + Math.abs(line.variance), 0);

      const { error: saveError } = await supabase
        .from('till_shifts')
        .update({
          closing_denominations: counts,
          actual_cash: counted,
          closing_stock_count: stockCount,
          stock_variance_total: variance,
          closed_by: closedBy,
          counted_card: countedCard,
          notes: notes ?? null,
        })
        .eq('id', shift.id);
      if (saveError) throw new Error(saveError.message);

      // Ask the server for the reconciliation, then persist its numbers.
      const summary = await fetchCashUp(shift.id);

      // The drawer is what stops a close: money is missing and a manager has
      // to say why. A card difference only has to be explained, and the
      // explanation was given on the card screen.
      const balanced = drawerBalances(summary);
      const reason = acceptVariance?.trim() || null;
      if (!balanced && !reason) return { summary, closed: false };

      const { error: closeError } = await supabase
        .from('till_shifts')
        .update({
          closing_time: new Date().toISOString(),
          expected_cash: summary.expected_cash,
          cash_variance: summary.variance,
          counted_card: countedCard,
          card_variance: summary.card_variance ?? 0,
          card_variance_reason: cardAgrees(summary) ? null : (cardReason?.trim() || null),
          total_sales: summary.total_sales,
          cash_sales: summary.cash_sales,
          card_sales: round2(summary.card_sales + summary.eft_sales + summary.other_sales),
          petty_cash_total: summary.petty_cash,
          float_retained: summary.float_retained,
          cash_banked: summary.cash_to_bank,
          transaction_count: summary.transaction_count,
          variance_accepted_reason: balanced ? null : reason,
          status: 'Closed',
        })
        .eq('id', shift.id);
      if (closeError) throw new Error(closeError.message);

      return {
        summary: {
          ...summary,
          variance_accepted_reason: balanced ? null : reason,
          variance_accepted_by: balanced ? null : closedBy,
          card_variance_reason: cardAgrees(summary) ? null : (cardReason?.trim() || null),
          card_variance_by: cardAgrees(summary) ? null : closedBy,
        },
        closed: true,
      };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.table('till_shifts') });
      void qc.invalidateQueries({ queryKey: keys.table('expenses') });
    },
  });
}

export async function fetchCashUp(shiftId: number): Promise<CashUp> {
  const { data, error } = await supabase.rpc('till_cash_up', { p_shift_id: shiftId });
  if (error) throw new Error(error.message);

  const result = data as unknown as CashUp;
  if (!result?.ok) throw new Error('Could not build the cash-up for that shift.');

  // A difference a manager signed off travels with the report, so the screen
  // and the PDF both say who accepted it and why — months later included.
  const { data: shift } = await supabase
    .from('till_shifts')
    .select('variance_accepted_by, variance_accepted_reason')
    .eq('id', shiftId)
    .maybeSingle();
  return {
    ...result,
    variance_accepted_by: shift?.variance_accepted_by ?? null,
    variance_accepted_reason: shift?.variance_accepted_reason ?? null,
  };
}

export function useCashUp(shiftId: number | null | undefined) {
  return useQuery<CashUp, Error>({
    queryKey: ['cash_up', shiftId],
    enabled: Boolean(shiftId),
    staleTime: 10_000,
    queryFn: () => fetchCashUp(shiftId!),
  });
}

/* ── Petty cash ──────────────────────────────────────────────────────────── */

/**
 * Money taken out of the drawer during a shift.
 *
 * Recorded in the ordinary expenses ledger with the shift attached, rather
 * than a separate petty-cash table: it is a real business expense that also
 * happens to reduce the cash on hand, and keeping one ledger means the monthly
 * expense report is complete without anyone remembering to merge two lists.
 */
export function usePettyCash(shiftId: number | null | undefined) {
  return useQuery<ExpenseRow[], Error>({
    queryKey: keys.list('expenses', { shift: shiftId }),
    enabled: Boolean(shiftId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('expenses')
        .select('*')
        .eq('till_shift_id', shiftId!)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

export function useAddPettyCash() {
  const qc = useQueryClient();

  return useMutation<
    ExpenseRow,
    Error,
    {
      shiftId: number;
      amount: number;
      description: string;
      invoiceNumber: string;
      paidTo?: string;
      category?: string;
      createdBy: string;
    }
  >({
    mutationFn: async (input) => {
      const { data, error } = await supabase
        .from('expenses')
        .insert({
          till_shift_id: input.shiftId,
          amount: round2(input.amount),
          description: input.description,
          receipt_number: input.invoiceNumber,
          supplier_vendor: input.paidTo ?? null,
          category: input.category ?? 'Petty cash',
          payment_method: 'Cash',
          expense_date: new Date().toISOString().slice(0, 10),
          created_by: input.createdBy,
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.table('expenses') });
      void qc.invalidateQueries({ queryKey: ['cash_up'] });
    },
  });
}

/**
 * Corrects the counted cash on a closed shift.
 *
 * The original count is kept beside the new one server-side. An amendment that
 * erases what it replaced is not a correction, it is a rewrite — and the whole
 * value of a cash-up is that it records what was actually found in the drawer.
 */
export function useAmendCashUp() {
  const qc = useQueryClient();

  return useMutation<
    TillShiftRow,
    Error,
    { shiftId: number; counts: DenominationCounts; reason: string; notes?: string }
  >({
    mutationFn: async ({ shiftId, counts, reason, notes }) => {
      const { data, error } = await supabase.rpc('amend_cash_up', {
        p_shift_id: shiftId,
        p_counts: counts as unknown as never,
        p_reason: reason,
        p_notes: notes ?? null,
      });
      if (error) throw new Error(error.message);

      const result = data as unknown as { ok: boolean; message?: string; shift?: TillShiftRow };
      if (!result?.ok) throw new Error(result?.message ?? 'Could not amend the cash-up.');
      return result.shift!;
    },
    onSuccess: (_shift, { shiftId }) => {
      void qc.invalidateQueries({ queryKey: keys.table('till_shifts') });
      void qc.invalidateQueries({ queryKey: ['cash_up', shiftId] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

/* ── Sales ───────────────────────────────────────────────────────────────── */

/** One tender on a sale paid more than one way. */
export interface Tender {
  method: string;
  amount: number;
}

/** "Cash 3,000.00 + Card 6,000.00" — what a split sale's payment method reads as. */
export function tenderSummary(payments: Tender[]): string {
  return payments.map((p) => `${p.method} ${amount(p.amount)}`).join(' + ');
}

export interface PosSaleInput {
  items: LineItem[];
  discount: number;
  /** The single method, or for a split the readable summary of the tenders. */
  paymentMethod: string;
  amountTendered?: number;
  /** Set only when the sale was paid more than one way. Sums to the total. */
  payments?: Tender[] | null;
  customer?: { id?: string | null; name?: string | null; phone?: string | null };
  cashierName: string;
  shiftId: number | null;
  notes?: string | null;
}

/**
 * Rings up a counter sale.
 *
 * Stamped with the shift so the cash-up is a query rather than a
 * reconstruction from timestamps, and decremented through the same
 * `reserve_order_stock` transaction the storefront uses — counter sales and
 * web orders move stock down exactly one code path.
 */
export function useCompleteSale() {
  const qc = useQueryClient();

  return useMutation<OrderRow, Error, PosSaleInput>({
    mutationFn: async (input) => {
      const subtotal = round2(
        input.items.reduce((sum, line) => sum + line.price * line.quantity, 0),
      );
      const discount = round2(Math.min(Math.max(input.discount, 0), subtotal));
      const total = round2(subtotal - discount);
      const { net, vat } = vatFromInclusive(total, DEFAULT_VAT_RATE);

      const { data: order, error } = await supabase
        .from('orders')
        .insert({
          user_id: input.customer?.id ?? null,
          customer_name: input.customer?.name || 'Walk-in customer',
          customer_phone: input.customer?.phone ?? null,
          items: input.items,
          subtotal,
          subtotal_amount: net,
          vat_amount: vat,
          total_amount: total,
          coupon_discount: discount || null,
          payment_method: input.paymentMethod,
          payments: input.payments?.length ? input.payments : null,
          delivery_method: 'Collection',
          status: 'Paid',
          paid_at: new Date().toISOString(),
          till_shift_id: input.shiftId,
          notes: [input.notes, `Sold by ${input.cashierName}`].filter(Boolean).join(' · '),
        })
        .select()
        .single();
      if (error) throw new Error(error.message);

      const { data: reservation, error: reserveError } = await supabase.rpc(
        'reserve_order_stock',
        { p_order_id: order.id },
      );

      if (reserveError) {
        await supabase.from('orders').update({ status: 'Cancelled' }).eq('id', order.id);
        throw new Error(reserveError.message);
      }

      const result = reservation as { ok?: boolean; message?: string } | null;
      if (result && result.ok === false) {
        await supabase.from('orders').update({ status: 'Cancelled' }).eq('id', order.id);
        throw new Error(result.message ?? 'Not enough stock to complete this sale.');
      }

      return order;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.table('orders') });
      void qc.invalidateQueries({ queryKey: keys.table('products') });
      void qc.invalidateQueries({ queryKey: ['cash_up'] });
    },
  });
}

/** Sales rung up on a given shift, for the report and the on-screen list. */
export function useShiftSales(shiftId: number | null | undefined) {
  return useQuery<OrderRow[], Error>({
    queryKey: keys.list('orders', { shift: shiftId }),
    enabled: Boolean(shiftId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .eq('till_shift_id', shiftId!)
        // A failed sale is inserted then cancelled; counting it would make the
        // on-screen takings disagree with the server-side cash-up.
        .neq('status', 'Cancelled')
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

/**
 * Till lookup: exact barcode/SKU first, then a name contains-match.
 *
 * A scanner types the full barcode and presses Enter, so an exact hit has to
 * win even when those digits also appear inside another product's name.
 * Reads the staff view: the sale line records the cost, which the public
 * cannot select on `products`.
 */
export function usePosSearch(term: string) {
  const query = term.trim();

  return useQuery({
    queryKey: keys.list('products', { pos: query }),
    enabled: query.length >= 2,
    staleTime: 10_000,
    queryFn: async () => {
      const safe = query.replace(/[,()]/g, ' ').trim();

      const { data: exact, error: exactError } = await supabase
        .from('products_staff')
        .select('*')
        .eq('active', true)
        .or(`barcode.eq.${safe},sku.eq.${safe}`)
        .limit(1);
      if (exactError) throw new Error(exactError.message);
      if (exact && exact.length > 0) return { rows: exact, exact: true };

      const { data, error } = await supabase
        .from('products_staff')
        .select('*')
        .eq('active', true)
        .or(`name.ilike.%${safe}%,brand.ilike.%${safe}%,sku.ilike.%${safe}%`)
        .order('name')
        .limit(24);
      if (error) throw new Error(error.message);
      return { rows: data ?? [], exact: false };
    },
  });
}
