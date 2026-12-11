import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FileText, Plus, Search, Trash2 } from 'lucide-react';
import type { createResource } from '@/data/crud';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/cn';
import { keys } from '@/data/keys';
import { PAYMENT_METHODS } from '@/lib/constants';
import { customers, suppliers } from '@/data/resources';
import { uploadDamagePhoto } from '@/data/storage';
import { products } from '@/data/products';
import type { DamageReportRow, InvoiceRow, JobCardRow, LineItem, QuoteRow } from '@/lib/database.types';
import { PARTS_SKU, fetchPartsProduct, repairLine } from '@/data/jobCardInvoice';
import {
  DEFAULT_VAT_RATE,
  formatDate,
  formatDateTime,
  money,
  percent,
  round2,
  toDateInput,
  toNumber,
  truncate,
  vatFromInclusive,
} from '@/lib/format';
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  Pagination,
  Input,
  Modal,
  Notice,
  Select,
  Textarea,
  type Column,
  useToast,
} from '@/ui';
import { ImeiChooser, colourOfUnits, useAvailableUnits } from '../components/ImeiChooser';
import { ModuleHeader } from '../components/AdminShell';
import { CreditInvoiceDialog } from '../components/CreditInvoiceDialog';
import { StaffLogin } from '../components/StaffLogin';
import { PdfActions } from '../components/PdfActions';
import { RECORD_SPECS, type FieldSpec, type RecordSpec } from './recordSpecs';

type AnyRow = Record<string, unknown>;

/**
 * A new document opened already filled in, and the quote it came from.
 * Nothing is written until the person presses Create: an invoice is numbered
 * out of a gapless series and can never be deleted, so one must not exist
 * merely because a button was pressed and the screen then closed.
 */
interface NewDraft {
  values: AnyRow;
  fromQuote?: { id: number; number: string | null };
}

/** The invoice a quote becomes: same customer, same lines, today's date. */
function invoiceDraftFromQuote(quote: QuoteRow): NewDraft {
  const q = quote as unknown as AnyRow;
  const number = (q.quote_number as string | null) ?? null;
  const quoteNotes = String(q.notes ?? '').trim();
  return {
    values: {
      customer_id: q.customer_id ?? null,
      customer_name: q.customer_name ?? '',
      customer_email: q.customer_email ?? '',
      items: Array.isArray(q.items) ? (q.items as LineItem[]).map((line) => ({ ...line })) : [],
      charge_vat: q.charge_vat !== false,
      notes: [number ? `As quoted on ${number}.` : '', quoteNotes].filter(Boolean).join(' '),
    },
    fromQuote: { id: Number(q.id), number },
  };
}

type Resource = ReturnType<typeof createResource>;

/**
 * Renders a whole console module from a `RecordSpec`.
 *
 * Thirteen of the console's modules are the same shape — search a table, scan
 * a list, open a record, edit fields, save. Describing them as data rather
 * than duplicating a screen thirteen times means a fix to focus handling or
 * error reporting lands in all of them at once.
 */
export default function Records({ resource: specKey }: { resource: string }) {
  const spec = RECORD_SPECS[specKey];

  if (!spec) {
    return (
      <div className="p-8">
        <Notice tone="danger" title="Unknown module">
          No record specification is registered for “{specKey}”.
        </Notice>
      </div>
    );
  }

  return <RecordsModule key={specKey} spec={spec} />;
}

/** Fifty rows fills a laptop screen without making the browser sort a thousand. */
const PAGE_SIZE = 50;

function RecordsModule({ spec }: { spec: RecordSpec }) {
  const navigate = useNavigate();
  const resource = spec.resource as unknown as Resource;
  const companion = spec.companion;
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<AnyRow | 'new' | null>(null);
  const [draft, setDraft] = useState<NewDraft | null>(null);

  // Another screen can hand over a record to open — the job card that just
  // raised its invoice sends the person here with ?open=<id>. Read once,
  // then cleared so a refresh does not reopen it.
  const [params, setParams] = useSearchParams();
  const openId = params.get('open');
  useEffect(() => {
    if (!openId) return;
    let cancelled = false;
    void supabase.from(spec.table).select('*').eq('id', openId).maybeSingle().then(({ data }) => {
      if (cancelled) return;
      if (data) setEditing(data as AnyRow);
      setParams((current) => { current.delete('open'); return current; }, { replace: true });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, spec.table]);

  // A quote being converted lands here with ?fromQuote=<id>: the new invoice
  // opens filled in from it, unsaved, so the PO and IMEIs can be added first.
  const fromQuoteId = spec.table === 'invoices' ? params.get('fromQuote') : null;
  useEffect(() => {
    if (!fromQuoteId) return;
    let cancelled = false;
    void supabase.from('quotes').select('*').eq('id', Number(fromQuoteId)).maybeSingle().then(({ data }) => {
      if (cancelled) return;
      if (data) {
        setDraft(invoiceDraftFromQuote(data as QuoteRow));
        setEditing('new');
      }
      setParams((current) => { current.delete('fromQuote'); return current; }, { replace: true });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromQuoteId]);

  // Filtering changes what "page 3" means, so it starts again from the top.
  function searchFor(term: string) {
    setSearch(term);
    setPage(0);
  }

  const list = resource.usePage(
    { search: search ? { term: search, columns: spec.searchColumns as never } : undefined },
    page,
    PAGE_SIZE,
  );

  const columns = useMemo<Column<AnyRow>[]>(
    () =>
      spec.fields
        .filter((field) => field.inList)
        .map((field) => ({
          key: field.key,
          header: field.label,
          align: field.align,
          secondary: field.secondary,
          render: (row) => renderCell(field, row[field.key]),
          sortValue: (row) => sortValueOf(field, row[field.key]),
        })),
    [spec.fields],
  );

  return (
    <>
      <ModuleHeader
        title={spec.title}
        description={spec.description}
        actions={
          <>
            {companion && (
              <Button
                variant="secondary"
                icon={<FileText className="h-4 w-4" />}
                onClick={() => navigate(companion.path)}
              >
                {companion.label}
              </Button>
            )}
            {!spec.readOnly && (
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>
                {spec.createLabel ?? 'New'}
              </Button>
            )}
          </>
        }
      />

      <div className="p-6">
        <Input
          label="Search"
          value={search}
          onChange={(e) => searchFor(e.target.value)}
          placeholder={`Search ${spec.title.toLowerCase()}…`}
          leading={<Search className="h-4 w-4" />}
          containerClassName="mb-4 max-w-md"
        />

        <div className="overflow-hidden rounded-card border border-hairline bg-surface">
          <DataTable
            rows={(list.data?.rows ?? []) as AnyRow[]}
            columns={columns}
            rowKey={(row) => String(row.id)}
            loading={list.isLoading}
            onRowClick={setEditing}
            empty={{
              title: search ? 'Nothing matches' : `No ${spec.title.toLowerCase()} yet`,
              message: search
                ? 'Try a different search term.'
                : spec.readOnly
                  ? 'Records appear here as customers send them.'
                  : undefined,
            }}
            footer={
              <Pagination
                page={page}
                pageSize={PAGE_SIZE}
                total={list.data?.total ?? 0}
                onPage={setPage}
              />
            }
          />
        </div>
      </div>

      {editing && (
        <RecordDialog
          spec={spec}
          record={editing}
          draft={editing === 'new' ? draft : null}
          onClose={() => { setEditing(null); setDraft(null); }}
        />
      )}
    </>
  );
}

function renderCell(field: FieldSpec, value: unknown) {
  if (value === null || value === undefined || value === '') {
    return <span className="text-xs text-ink-subtle">—</span>;
  }

  switch (field.type) {
    case 'money':
      return <span className="tabular font-medium">{money(value as number)}</span>;
    case 'number':
      return <span className="tabular">{String(value)}</span>;
    case 'date':
      return <span className="text-sm">{formatDate(value as string)}</span>;
    case 'checkbox':
      return value ? (
        <Badge tone="success" size="sm">
          Yes
        </Badge>
      ) : (
        <Badge tone="neutral" size="sm">
          No
        </Badge>
      );
    case 'select':
      return (
        <Badge tone={toneForStatus(String(value))} size="sm">
          {String(value)}
        </Badge>
      );
    case 'readonly':
      // `created_at`-style keys are timestamps; anything else prints as text.
      return /_at$|^last_/.test(field.key) ? (
        <span className="text-xs text-ink-muted">{formatDateTime(value as string)}</span>
      ) : (
        <span className="text-sm">{truncate(String(value), 80)}</span>
      );
    default:
      return <span className="text-sm">{truncate(String(value), 60)}</span>;
  }
}

function sortValueOf(field: FieldSpec, value: unknown): string | number {
  if (value === null || value === undefined) return field.type === 'money' ? -1 : '';
  if (field.type === 'money' || field.type === 'number') return Number(value) || 0;
  if (field.type === 'checkbox') return value ? 1 : 0;
  return String(value);
}

function toneForStatus(status: string) {
  const s = status.toLowerCase();
  if (/paid|accepted|completed|received|active|converted|notified/.test(s)) return 'success';
  if (/draft|new|waiting|in_progress|sent|ordered/.test(s)) return 'info';
  if (/pending|quoted|deposit|partially/.test(s)) return 'warn';
  if (/cancelled|declined|expired|void|disputed|closed/.test(s)) return 'danger';
  return 'neutral';
}

function RecordDialog({
  spec,
  record,
  draft = null,
  onClose,
}: {
  spec: RecordSpec;
  record: AnyRow | 'new';
  draft?: NewDraft | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const prefill = draft?.values ?? null;
  const qc = useQueryClient();
  const resource = spec.resource as unknown as Resource;
  const create = resource.useCreate();
  const update = resource.useUpdate();
  const remove = resource.useRemove();

  const isNew = record === 'new';
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmCredit, setConfirmCredit] = useState(false);

  // Document lines, for specs that carry them. Prices are VAT-inclusive, so
  // the money fields are derived here and never typed.
  const [items, setItems] = useState<LineItem[]>(() => {
    const source = isNew ? prefill : (record as AnyRow);
    return spec.lineItems && source && Array.isArray(source.items) ? (source.items as LineItem[]) : [];
  });
  // A repair picked onto this document. The customer comes across only when
  // the invoice has none yet — picking a job card onto an account invoice
  // must not overwrite the account — and the PARTS line is added once.
  async function linkJobCard(job: JobCardRow) {
    setForm((current) => {
      const hasCustomer = String(current.customer_name ?? '').trim().length > 0;
      return hasCustomer
        ? current
        : { ...current, customer_id: job.customer_id, customer_name: job.customer_name, customer_email: job.customer_email ?? '' };
    });
    if (items.some((line) => line.sku === PARTS_SKU)) return;
    try {
      const parts = await fetchPartsProduct();
      setItems((current) => (current.some((line) => line.sku === PARTS_SKU) ? current : [...current, repairLine(job, parts)]));
    } catch (error) {
      toast.error('Could not add the repair line', error instanceof Error ? error.message : undefined);
    }
  }

  // Whether this document carries VAT at all. Commission is not the shop's own
  // supply, so it is invoiced with none — and before this the 15% was worked
  // out of the total regardless, printing tax that was never charged. Anything
  // raised before the column existed, and everything from the till, charges VAT.
  const [chargeVat, setChargeVat] = useState<boolean>(
    () => (isNew ? prefill?.charge_vat !== false : (record as AnyRow).charge_vat !== false),
  );

  const itemTotals = useMemo(() => {
    const total = round2(items.reduce((n, l) => n + (Number(l.line_total) || 0), 0));
    // Zero-rated: the lines are VAT-inclusive either way, so the customer owes
    // the same — the whole total is simply net.
    const { net, vat } = vatFromInclusive(total, chargeVat ? DEFAULT_VAT_RATE : 0);
    return { total, vat, subtotal: net };
  }, [items, chargeVat]);

  const [form, setForm] = useState<Record<string, unknown>>(() => {
    const initial: Record<string, unknown> = {};
    for (const field of spec.fields) {
      const raw = isNew ? prefill?.[field.key] : record[field.key];
      // The columns a control writes beside its own, such as the customer's
      // id, come across too, or a converted quote would lose its account link.
      if (isNew && prefill) {
        for (const extra of field.extraKeys ?? []) {
          if (prefill[extra] != null) initial[extra] = prefill[extra];
        }
      }
      initial[field.key] =
        field.type === 'checkbox'
          ? (raw ?? field.defaultChecked ?? false)
          : field.type === 'date'
            ? raw
              ? toDateInput(raw as string)
              : ''
            : (raw ?? '');
    }
    return initial;
  });

  function set(key: string, value: unknown) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    const missing = spec.fields.find(
      (field) => field.required && !String(form[field.key] ?? '').trim(),
    );
    if (missing) {
      toast.warn(`${missing.label} is required`);
      return;
    }

    // Read-only fields are display-only projections of server state; sending
    // them back would fight triggers like `times_used`. Computed fields are
    // the dialog's own arithmetic, written below from the lines.
    const values: Record<string, unknown> = {};
    for (const field of spec.fields) {
      // Instalments are written by take_layby_payment, never by this form:
      // sending the array back would overwrite a payment taken at the counter
      // while the record sat open on someone else's screen.
      if (
        field.type === 'readonly' ||
        field.type === 'record' ||
        field.type === 'payments' ||
        field.type === 'collections' ||
        field.computed
      )
        continue;
      const raw = form[field.key];

      if (field.type === 'checkbox') values[field.key] = Boolean(raw);
      // List controls hold arrays, and the string branch below would ruin one:
      // `String(['a','b'])` flattens it to "a,b", and an empty list becomes
      // null. `damage_reports.photos` is NOT NULL, so that null was rejected
      // outright — a report could not be saved until a photograph was attached.
      // `coupons.product_ids` has the same shape and would have been written as
      // a string rather than an array.
      else if (field.type === 'photos' || field.type === 'productScope')
        values[field.key] = Array.isArray(raw) ? raw : [];
      else if (field.type === 'money' || field.type === 'number')
        values[field.key] = raw === '' ? null : toNumber(raw as string);
      else if (field.type === 'jobcard')
        values[field.key] = raw === '' || raw == null ? null : Number(raw);
      else values[field.key] = String(raw ?? '').trim() || null;

      // A field left blank means two different things, and sending null for
      // both breaks the first. On a NEW record it means "not specified", so the
      // key is dropped and the column's own default applies — sending an
      // explicit null instead overrides that default, and against a NOT NULL
      // column (invoices.status, orders.status, customers.customer_type and 45
      // others) the insert is rejected outright. On an EXISTING record a blank
      // is a deliberate clearing, so null is exactly right and is kept.
      if (isNew && values[field.key] === null) delete values[field.key];

      // Columns the control writes alongside its own key.
      for (const extra of field.extraKeys ?? []) {
        const value = form[extra];
        if (value !== undefined && value !== '') values[extra] = value;
      }
    }

    if (spec.lineItems) {
      if (items.length === 0) {
        toast.warn('Add at least one line', 'A document with nothing on it says nothing.');
        return;
      }
      values.items = items;
      values.charge_vat = chargeVat;
      values.total_amount = itemTotals.total;
      values.vat_amount = itemTotals.vat;
      values.subtotal_amount = itemTotals.subtotal;
    }

    try {
      if (isNew) {
        await create.mutateAsync(values as never);
        toast.success(`${spec.title.replace(/s$/, '')} created`);
        if (draft?.fromQuote) {
          const { error } = await supabase
            .from('quotes')
            .update({ status: 'converted' })
            .eq('id', draft.fromQuote.id);
          if (error) toast.warn(`Invoice saved, but ${draft.fromQuote.number ?? 'the quote'} was not marked converted`, error.message);
          void qc.invalidateQueries({ queryKey: keys.table('quotes') });
        }
      } else {
        await update.mutateAsync({ id: record.id as string | number, values: values as never });
        toast.success('Saved');
      }
      onClose();
    } catch (error) {
      toast.error('Could not save', error instanceof Error ? error.message : undefined);
    }
  }

  const editable = spec.fields.filter(
    (field) =>
      (!spec.readOnly || field.type === 'readonly' || field.type === 'record') && !field.computed,
  );
  // What the preview prints before anything is saved.
  //
  // Imported invoices can carry header totals and no itemised lines, so those
  // totals stand until the lines are actually touched. Ticking VAT off is a
  // change to the totals too, though, and it has no lines to recompute from —
  // so the header total is re-split at the chosen rate instead.
  const linesEdited =
    !isNew && items !== record.items && (Array.isArray(record.items) || items.length > 0);
  const vatToggled =
    !isNew && Boolean(spec.lineItems) && chargeVat !== ((record as AnyRow).charge_vat !== false);
  const headerSplit = vatFromInclusive(
    isNew ? 0 : Number((record as AnyRow).total_amount ?? 0),
    chargeVat ? DEFAULT_VAT_RATE : 0,
  );
  const pdfTotals = linesEdited
    ? {
        total_amount: itemTotals.total,
        vat_amount: itemTotals.vat,
        subtotal_amount: itemTotals.subtotal,
      }
    : vatToggled
      ? { vat_amount: headerSplit.vat, subtotal_amount: headerSplit.net }
      : {};

  const pdfRecord = isNew ? null : {
    ...record,
    ...Object.fromEntries(Object.entries(form).filter(([key]) => {
      const field = spec.fields.find((candidate) => candidate.key === key);
      return !field || (field.type !== 'readonly' && !field.computed);
    })),
    items,
    ...(spec.lineItems ? { charge_vat: chargeVat } : {}),
    ...pdfTotals,
  };

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={
          isNew
            ? draft?.fromQuote
              ? `New invoice from ${draft.fromQuote.number ?? 'quote'}`
              : `New ${spec.title.replace(/s$/, '').toLowerCase()}`
            : spec.title
        }
        size="lg"
        footer={
          spec.readOnly ? (
            <Button onClick={onClose}>Close</Button>
          ) : (
            <>
              {!isNew && !spec.neverDelete && (
                <Button
                  variant="danger"
                  className="mr-auto"
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete
                </Button>
              )}
              {!isNew && spec.pdf === 'invoice' && (
                <Button
                  variant="danger"
                  className="mr-auto"
                  onClick={() => setConfirmCredit(true)}
                >
                  Credit this invoice
                </Button>
              )}
              {!isNew && spec.pdf === 'quote' && (
                <Button
                  variant="secondary"
                  onClick={() => navigate(`/invoices?fromQuote=${String((record as AnyRow).id)}`)}
                >
                  {(record as AnyRow).status === 'converted' ? 'Convert to invoice again' : 'Convert to invoice'}
                </Button>
              )}
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={save} loading={create.isPending || update.isPending}>
                {isNew ? 'Create' : 'Save changes'}
              </Button>
            </>
          )
        }
      >
        {!isNew && spec.pdf && (
          <>
            <PdfActions
              disabled={update.isPending || remove.isPending}
              document={
                spec.pdf === 'quote'
                  ? { kind: 'quote', record: pdfRecord as QuoteRow }
                  : spec.pdf === 'damage_report'
                    ? { kind: 'damage', record: pdfRecord as unknown as DamageReportRow }
                    : { kind: 'invoice', record: pdfRecord as InvoiceRow }
              }
            />
            <p className="mb-4 text-xs text-ink-muted">
              {spec.pdf === 'damage_report'
                ? 'The report goes to the insurer or supplier, not the customer. Save changes to keep any edits on file.'
                : 'The PDF uses the details below. Save changes to keep any edits in the register.'}
            </p>
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {editable.map((field, index) => (
            <FieldControl
              key={field.key}
              field={field}
              value={form[field.key]}
              onChange={(value) => set(field.key, value)}
              onPatch={(patch) => setForm((current) => ({ ...current, ...patch }))}
              onJobCard={(job) => void linkJobCard(job)}
              recordId={isNew ? null : ((record as AnyRow).id as number)}
              disabled={spec.readOnly}
              autoFocus={index === 0 && !spec.readOnly}
            />
          ))}
        </div>

        {spec.lineItems && !spec.readOnly && (
          <div className="mt-4">
            <LineItemsEditor
              items={items}
              onChange={setItems}
              totals={itemTotals}
              chargeVat={chargeVat}
              onChargeVat={setChargeVat}
            />
          </div>
        )}

        {/* Staff only. The record says what somebody may do; this says whether
            they can get through the door at all, and the two were separate
            with nothing in the console joining them up. */}
        {spec.table === 'users' && !isNew && (
          <div className="mt-4">
            <StaffLogin email={String(form.email ?? '')} />
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (isNew) return;
          try {
            await remove.mutateAsync(record.id as string | number);
            toast.success('Deleted');
            onClose();
          } catch (error) {
            toast.error('Could not delete', error instanceof Error ? error.message : undefined);
          }
          setConfirmDelete(false);
        }}
        title="Delete this record?"
        message="This cannot be undone. If the record is referenced elsewhere, deactivate it instead."
        confirmLabel="Delete"
        loading={remove.isPending}
      />

      <CreditInvoiceDialog
        open={confirmCredit}
        invoice={isNew ? null : (record as unknown as {
          id: number;
          invoice_number?: string | null;
          items?: unknown;
        })}
        onClose={() => setConfirmCredit(false)}
        onCredited={(message) => {
          toast.success('Credit note raised', message);
          void qc.invalidateQueries({ queryKey: keys.table('invoices') });
          void qc.invalidateQueries({ queryKey: keys.table('orders') });
          void qc.invalidateQueries({ queryKey: keys.table('products') });
          void qc.invalidateQueries({ queryKey: keys.table('product_imeis') });
          onClose();
        }}
      />
    </>
  );
}

function FieldControl({
  field,
  value,
  onChange,
  onPatch,
  recordId,
  disabled,
  autoFocus,
  onJobCard,
}: {
  field: FieldSpec;
  value: unknown;
  onChange: (value: unknown) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Writes several columns at once — a picked customer fills name, email and id. */
  onPatch?: (patch: Record<string, unknown>) => void;
  /** The saved row's id, or null while the record is still being created. */
  recordId?: number | null;
  /** A job card was picked: the dialog adds the repair line to the document. */
  onJobCard?: (job: JobCardRow) => void;
}) {
  const wide = field.wide ? 'sm:col-span-2' : undefined;
  const common = { label: field.label, hint: field.hint, required: field.required, disabled };

  switch (field.type) {
    case 'readonly':
      return (
        <div className={wide}>
          <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
            {field.label}
          </p>
          <p className="mt-1 whitespace-pre-line text-sm text-ink">
            {value === null || value === undefined || value === ''
              ? '—'
              : /_at$|^last_/.test(field.key)
                ? formatDateTime(value as string)
                : String(value)}
          </p>
          {field.hint && (value === null || value === undefined || value === '') && (
            <p className="mt-0.5 text-xs text-ink-subtle">{field.hint}</p>
          )}
        </div>
      );

    case 'record': {
      // An imported record kept verbatim — every field the old system held,
      // under its own field names. Read-only by nature: these are history, not
      // the shop's live values, and editing one would only make the copy lie.
      const entries =
        value && typeof value === 'object' && !Array.isArray(value)
          ? Object.entries(value as Record<string, unknown>)
          : [];
      return (
        <div className="sm:col-span-2">
          <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
            {field.label}
            {entries.length > 0 && (
              <span className="ml-2 font-normal normal-case tracking-normal text-ink-subtle">
                {entries.length} fields
              </span>
            )}
          </p>
          {field.hint && <p className="mt-0.5 text-xs text-ink-subtle">{field.hint}</p>}
          {entries.length === 0 ? (
            <p className="mt-1 text-sm text-ink-muted">—</p>
          ) : (
            <dl className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-line bg-surface-sunken p-3 text-xs">
              {entries.map(([key, val]) => (
                <div key={key} className="flex gap-3 border-b border-line/50 py-1 last:border-0">
                  <dt className="w-2/5 shrink-0 font-medium text-ink-muted">{key}</dt>
                  <dd className="min-w-0 flex-1 break-words text-ink">{String(val)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      );
    }

    case 'payments':
      return <LaybyPayments laybyId={recordId ?? null} payments={value} disabled={disabled} />;

    case 'collections':
      return <LaybyCollections collections={value} />;

    case 'productScope':
      return (
        <ProductScopeField
          field={field}
          value={value}
          disabled={disabled}
          containerClassName={wide}
          onChange={onChange}
        />
      );

    case 'photos':
      return (
        <PhotoField
          field={field}
          value={value}
          disabled={disabled}
          containerClassName={wide}
          onChange={onChange}
        />
      );

    case 'customer':
      return (
        <CustomerPicker
          field={field}
          value={String(value ?? '')}
          disabled={disabled}
          containerClassName={wide}
          onPick={(picked) => onPatch?.(picked)}
        />
      );

    case 'jobcard':
      return (
        <JobCardPicker
          field={field}
          value={value == null || value === '' ? null : Number(value)}
          disabled={disabled}
          containerClassName={wide}
          onPick={(job) => {
            onPatch?.({ job_card_id: job?.id ?? null });
            if (job) onJobCard?.(job);
          }}
        />
      );

    case 'lookup':
      return (
        <LookupSelect
          field={field}
          value={String(value ?? '')}
          onChange={onChange}
          disabled={disabled}
          containerClassName={wide}
        />
      );

    case 'checkbox':
      return (
        <div className={wide}>
          <Checkbox
            label={field.label}
            hint={field.hint}
            checked={Boolean(value)}
            disabled={disabled}
            onChange={(e) => onChange(e.target.checked)}
          />
        </div>
      );

    case 'select':
      return (
        <Select
          {...common}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
          options={[...(field.options ?? [])]}
          placeholder="—"
          containerClassName={wide}
        />
      );

    case 'textarea':
      return (
        <Textarea
          {...common}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
          className={wide}
        />
      );

    case 'money':
    case 'number':
      return (
        <Input
          {...common}
          type="number"
          inputMode="decimal"
          step={field.type === 'money' ? '0.01' : '1'}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
          containerClassName={wide}
          autoFocus={autoFocus}
        />
      );

    case 'date':
      return (
        <Input
          {...common}
          type="date"
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
          containerClassName={wide}
        />
      );

    default:
      return (
        <Input
          {...common}
          type={field.type === 'text' ? 'text' : field.type}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
          containerClassName={wide}
          autoFocus={autoFocus}
        />
      );
  }
}

/**
 * What has been handed over against a layby.
 *
 * Nothing here is typed. Ringing the goods up at the till and choosing the
 * "Layby" tender is the collection: the database writes it onto the
 * customer's layby when the sale lands, so the record and the invoice cannot
 * disagree about what left the shop.
 */
function LaybyCollections({ collections }: { collections: unknown }) {
  const history = Array.isArray(collections) ? (collections as Array<Record<string, unknown>>) : [];
  const collected = history.reduce((n, c) => n + (Number(c.amount) || 0), 0);

  return (
    <div className="sm:col-span-2">
      <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
        Collected
        {history.length > 0 && (
          <span className="ml-2 font-normal normal-case tracking-normal text-ink-subtle">
            {money(collected)} handed over
          </span>
        )}
      </p>

      {history.length > 0 ? (
        <ul className="mt-2 divide-y divide-hairline rounded-lg border border-hairline text-sm">
          {history.map((collection, index) => (
            <li key={index} className="flex items-center gap-3 px-3 py-1.5">
              <span className="tabular w-24 font-medium text-ink">
                {money(Number(collection.amount) || 0)}
              </span>
              <span className="min-w-0 truncate text-xs text-ink-muted">
                {String(collection.items ?? '—')}
              </span>
              <span className="ml-auto shrink-0 text-xs text-ink-subtle">
                {collection.date ? formatDateTime(String(collection.date)) : '—'}
                {collection.invoice_number ? ` · ${String(collection.invoice_number)}` : ''}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-ink-subtle">
          Nothing handed over yet. When the customer collects, ring the goods up at the till and
          choose Layby as the payment method: it comes off this layby by itself.
        </p>
      )}
    </div>
  );
}

/**
 * A layby's instalments, and a way to take the next one.
 *
 * Payments go through `take_layby_payment` rather than being edited into the
 * row: it recalculates the balance, closes the layby once it is settled,
 * refuses an overpayment, and stamps the shift so the money reaches that day's
 * cash-up. Editing the array by hand would do none of that, and the drawer
 * would be over by whatever was taken.
 */
function LaybyPayments({
  laybyId,
  payments,
  disabled,
}: {
  laybyId: number | null;
  payments: unknown;
  disabled?: boolean;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<string>('Cash');
  const [busy, setBusy] = useState(false);

  const history = Array.isArray(payments) ? (payments as Array<Record<string, unknown>>) : [];
  const taken = history.reduce((n, p) => n + (Number(p.amount) || 0), 0);

  async function record() {
    const value = toNumber(amount);
    if (!laybyId) {
      toast.warn('Save the layby first', 'A payment needs a layby to belong to.');
      return;
    }
    if (value <= 0) {
      toast.warn('Enter an amount');
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('take_layby_payment', {
        p_layby_id: laybyId,
        p_amount: value,
        p_method: method,
      });
      if (error) throw new Error(error.message);
      const result = data as { ok?: boolean; message?: string; balance_amount?: number };
      if (!result?.ok) throw new Error(result?.message ?? 'The payment was not accepted.');
      toast.success('Payment recorded', `Balance now ${money(Number(result.balance_amount ?? 0))}.`);
      setAmount('');
      void qc.invalidateQueries({ queryKey: keys.table('laybys') });
    } catch (error) {
      toast.error('Could not record the payment', error instanceof Error ? error.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sm:col-span-2">
      <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
        Instalments
        {history.length > 0 && (
          <span className="ml-2 font-normal normal-case tracking-normal text-ink-subtle">
            {history.length} taken · {money(taken)}
          </span>
        )}
      </p>

      {history.length > 0 && (
        <ul className="mt-2 divide-y divide-hairline rounded-lg border border-hairline text-sm">
          {history.map((payment, index) => (
            <li key={index} className="flex items-center gap-3 px-3 py-1.5">
              <span className="tabular w-24 font-medium text-ink">
                {money(Number(payment.amount) || 0)}
              </span>
              <span className="text-xs text-ink-muted">{String(payment.method ?? '—')}</span>
              <span className="ml-auto text-xs text-ink-subtle">
                {payment.date ? formatDateTime(String(payment.date)) : '—'}
                {payment.by ? ` · ${String(payment.by)}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}

      {!disabled && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <Input
            label="Amount"
            type="number"
            inputMode="decimal"
            className="w-28"
            containerClassName="w-32"
            value={amount}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setAmount(e.target.value)}
          />
          <Select
            label="Method"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            options={[...PAYMENT_METHODS]}
            containerClassName="w-40"
          />
          <Button size="sm" variant="secondary" loading={busy} onClick={() => void record()}>
            Record payment
          </Button>
          {!laybyId && <span className="pb-2 text-xs text-ink-subtle">Save the layby first.</span>}
        </div>
      )}
    </div>
  );
}

/**
 * Line items on a document: search the catalogue, set quantities and prices,
 * and watch the totals follow. Custom lines cover what the catalogue does
 * not — delivery, labour, a discount stated as its own line.
 */
function LineItemsEditor({
  items,
  onChange,
  totals,
  chargeVat,
  onChargeVat,
}: {
  items: LineItem[];
  onChange: (items: LineItem[]) => void;
  totals: { total: number; vat: number; subtotal: number };
  chargeVat: boolean;
  onChargeVat: (charge: boolean) => void;
}) {
  const [term, setTerm] = useState('');
  const lookup = products.useList(
    {
      search: { term, columns: ['name', 'sku', 'barcode'] },
      eq: { active: true },
      limit: 12,
      orderBy: { column: 'name', ascending: true },
    },
    { enabled: term.trim().length > 1 },
  );

  // Shared with the till, so the two cannot drift apart again.
  const { units, loading: unitsLoading } = useAvailableUnits(items);
  function patch(index: number, values: Partial<LineItem>) {
    onChange(
      items.map((line, i) => {
        if (i !== index) return line;
        const next = { ...line, ...values };
        next.line_total = Math.round(next.quantity * next.price * 100) / 100;
        return next;
      }),
    );
  }

  function addProduct(p: {
    id: number;
    name: string;
    sku: string | null;
    color: string | null;
    price: number;
    cost_price: number;
  }) {
    setTerm('');
    if (items.some((l) => l.product_id === p.id)) return;
    onChange([
      ...items,
      {
        product_id: p.id,
        name: p.name,
        sku: p.sku,
        color: p.color,
        price: Number(p.price) || 0,
        cost_price: Number(p.cost_price) || 0,
        quantity: 1,
        line_total: Number(p.price) || 0,
      },
    ]);
  }

  return (
    <div className="rounded-xl border border-hairline p-3">
      <p className="text-sm font-semibold text-ink">Lines</p>

      <div className="mt-2">
        <Input
          placeholder="Search the catalogue by name, SKU or barcode…"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          leading={<Search className="h-4 w-4" />}
        />
        {(lookup.data ?? []).length > 0 && (
          <ul className="mt-2 max-h-40 divide-y divide-hairline/70 overflow-y-auto rounded-xl border border-hairline">
            {(lookup.data ?? []).map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => addProduct(p)}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-raised"
                >
                  <span className="min-w-0 flex-1 truncate text-sm text-ink">{p.name}</span>
                  <span className="tabular shrink-0 text-xs text-ink-subtle">
                    {money(Number(p.price) || 0)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {items.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-hairline p-4 text-center text-sm text-ink-muted">
          Nothing on this document yet.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {items.map((line, index) => (
            <li
              key={`${line.product_id ?? 'custom'}-${index}`}
              className="flex flex-wrap items-end gap-2 rounded-lg border border-hairline px-3 py-2"
            >
              {/*
                Editable on catalogue lines too: the counter needs to say
                "Commission — Erindi trade-in" on the document without that
                rewording touching the product itself. Only the wording is
                free — `product_id` and the SKU stay put, so stock and
                margin still follow the catalogue entry.
              */}
              <Input
                label={
                  <span className="block truncate">
                    {line.product_id ? `Description · ${line.sku ?? '—'}` : 'Description'}
                  </span>
                }
                placeholder="Describe the line…"
                value={line.name}
                onChange={(e) => patch(index, { name: e.target.value })}
                containerClassName="min-w-[9rem] flex-1"
              />
              <Input
                label="Qty"
                type="number"
                inputMode="numeric"
                min={0}
                className="w-18"
                containerClassName="w-20"
                value={line.quantity || ''}
                onChange={(e) =>
                  patch(index, { quantity: Math.max(0, Math.floor(toNumber(e.target.value))) })
                }
              />
              <Input
                label="Price (incl)"
                type="number"
                inputMode="decimal"
                className="w-24"
                containerClassName="w-28"
                value={line.price || ''}
                onChange={(e) => patch(index, { price: toNumber(e.target.value) })}
              />
              <span className="tabular pb-2 text-sm font-semibold text-ink">
                {money(line.line_total ?? 0)}
              </span>
              <Button
                size="sm"
                variant="ghost"
                icon={<Trash2 className="h-4 w-4" />}
                onClick={() => onChange(items.filter((_, i) => i !== index))}
              />
              {line.product_id ? (
                <ImeiChooser
                  line={line}
                  units={units[line.product_id] ?? []}
                  loading={unitsLoading}
                  onChange={(imeis) =>
                    // `imei` mirrors the first so screens reading a single
                    // serial (dispatch notes) keep working unchanged.
                    patch(index, { imeis, imei: imeis[0] ?? null, color: colourOfUnits(imeis, units[line.product_id!] ?? [], line.color) })
                  }
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus className="h-4 w-4" />}
          onClick={() =>
            onChange([...items, { name: '', price: 0, quantity: 1, line_total: 0 }])
          }
        >
          Custom line
        </Button>
        <dl className="ml-auto space-y-0.5 text-right text-sm">
          <div className="flex justify-end gap-6">
            <dt className="text-ink-muted">Subtotal (excl VAT)</dt>
            <dd className="tabular w-24 text-ink">{money(totals.subtotal)}</dd>
          </div>
          {/*
            The tick sits with the figure it governs, because that is where the
            question comes up: commission and anything else zero-rated is
            invoiced with no VAT. Prices are VAT-inclusive, so unticking does
            not change what the customer owes — the whole total becomes net.
          */}
          <div className="flex items-center justify-end gap-6">
            <dt className="text-ink-muted">
              <Checkbox
                label={chargeVat ? `VAT ${percent(DEFAULT_VAT_RATE)}` : 'VAT — zero-rated'}
                checked={chargeVat}
                onChange={(e) => onChargeVat(e.target.checked)}
              />
            </dt>
            <dd className="tabular w-24 text-ink">{money(totals.vat)}</dd>
          </div>
          <div className="flex justify-end gap-6 font-semibold">
            <dt className="text-ink">Total (incl)</dt>
            <dd className="tabular w-24 text-ink">{money(totals.total)}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

/**
 * A dropdown fed by another table's names, stored as plain text.
 *
 * Typing supplier names freehand produced "MTC", "M.T.C." and "mtc" as three
 * different suppliers, which quietly splits the purchase history three ways.
 * The record keeps a text column so nothing existing breaks — but the value
 * saved on a record that predates the list, or whose supplier was deleted,
 * still has to be shown and re-savable, so it is folded into the options.
 */
/**
 * Pick a customer by searching for them.
 *
 * A plain dropdown cannot carry 2,492 debtors, and the old one stored only the
 * name — so two customers called J Titus were indistinguishable and the invoice
 * had no way back to the account it belonged to.
 *
 * Searches name, IQ account code, phone and email, because the counter is told
 * whichever of those the customer happens to quote. Writes the customer's id
 * alongside the name so the document can reach their address and account.
 */
/**
 * Which products a coupon applies to.
 *
 * Empty means the whole catalogue, which is what every coupon issued before
 * this existed does — so the default has to stay "everything" rather than
 * "nothing", or an old code would suddenly discount no lines at all.
 */
function ProductScopeField({
  field,
  value,
  disabled,
  containerClassName,
  onChange,
}: {
  field: FieldSpec;
  value: unknown;
  disabled?: boolean;
  containerClassName?: string;
  onChange: (value: unknown) => void;
}) {
  const ids = Array.isArray(value) ? (value as number[]).filter((n) => Number.isFinite(n)) : [];
  const scoped = ids.length > 0;
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<Array<{ id: number; name: string; sku: string | null }>>([]);
  const [chosen, setChosen] = useState<Array<{ id: number; name: string }>>([]);

  // Names for ids already saved, so an existing coupon does not open showing
  // bare numbers.
  useEffect(() => {
    if (ids.length === 0) { setChosen([]); return; }
    let live = true;
    void supabase
      .from('products')
      .select('id, name')
      .in('id', ids)
      .then(({ data }) => {
        if (live) setChosen((data ?? []) as Array<{ id: number; name: string }>);
      });
    return () => { live = false; };
  }, [JSON.stringify(ids)]);

  useEffect(() => {
    const q = term.trim();
    if (q.length < 2) { setResults([]); return; }
    let live = true;
    const timer = setTimeout(() => {
      void supabase
        .from('products')
        .select('id, name, sku')
        .or(`name.ilike.%${q}%,sku.ilike.%${q}%`)
        .eq('active', true)
        .limit(8)
        .then(({ data }) => {
          if (live) setResults((data ?? []) as Array<{ id: number; name: string; sku: string | null }>);
        });
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [term]);

  return (
    <div className={containerClassName}>
      <p className="text-sm font-medium text-ink">{field.label}</p>

      <div className="mt-2 flex gap-1 rounded-xl border border-hairline p-1">
        {([[false, 'All products'], [true, 'Only selected products']] as const).map(([on, text]) => (
          <button
            key={String(on)}
            type="button"
            disabled={disabled}
            onClick={() => onChange(on ? ids : [])}
            className={cn(
              'flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
              scoped === on ? 'bg-brand-600 text-white' : 'text-ink-muted hover:bg-raised',
            )}
          >
            {text}
          </button>
        ))}
      </div>

      {!scoped ? (
        <p className="mt-2 text-xs text-ink-muted">
          The code works on anything in the basket.
        </p>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {chosen.map((p) => (
              <span
                key={p.id}
                className="inline-flex items-center gap-1.5 rounded-full bg-raised px-2.5 py-1 text-xs font-medium text-ink"
              >
                {p.name}
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => onChange(ids.filter((n) => n !== p.id))}
                    aria-label={`Remove ${p.name}`}
                    className="text-ink-subtle transition-colors hover:text-danger"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>

          {!disabled && (
            <div className="relative mt-2">
              <Input
                label=""
                placeholder="Search a product by name or SKU"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
              {results.length > 0 && (
                <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-hairline bg-surface shadow-lg">
                  {results.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-raised"
                        onClick={() => {
                          if (!ids.includes(p.id)) onChange([...ids, p.id]);
                          setTerm('');
                          setResults([]);
                        }}
                      >
                        <span className="text-ink">{p.name}</span>
                        <span className="text-2xs text-ink-subtle">{p.sku}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {ids.length === 0 && (
            <p className="mt-1.5 text-xs text-danger">
              Pick at least one product, or switch back to all products.
            </p>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Evidence photographs for a claim.
 *
 * The value is a plain array of public URLs, which is what the column stores
 * and what the PDF reads. Uploads happen immediately rather than on save: an
 * assessor's photos are the part of a claim worth losing least, and a failed
 * save should not take them with it.
 */
function PhotoField({
  field,
  value,
  disabled,
  containerClassName,
  onChange,
}: {
  field: FieldSpec;
  value: unknown;
  disabled?: boolean;
  containerClassName?: string;
  onChange: (value: unknown) => void;
}) {
  const urls = Array.isArray(value) ? (value as string[]) : [];
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function add(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;

    setBusy(true);
    const added: string[] = [];
    for (const file of files) {
      try {
        const { url } = await uploadDamagePhoto(file, 'claim');
        added.push(url);
      } catch (error) {
        toast.error(
          `Could not upload ${file.name}`,
          error instanceof Error ? error.message : undefined,
        );
      }
    }
    setBusy(false);
    if (added.length > 0) onChange([...urls, ...added]);
  }

  return (
    <div className={containerClassName}>
      <p className="text-sm font-medium text-ink">{field.label}</p>
      {field.hint && <p className="mt-0.5 text-xs text-ink-muted">{field.hint}</p>}

      <div className="mt-2 flex flex-wrap gap-2">
        {urls.map((url) => (
          <div
            key={url}
            className="relative h-24 w-24 overflow-hidden rounded-xl border border-hairline bg-raised"
          >
            <img src={url} alt="" className="h-full w-full object-cover" />
            {!disabled && (
              <button
                type="button"
                onClick={() => onChange(urls.filter((u) => u !== url))}
                className="absolute right-1 top-1 rounded-full bg-ink/70 p-1 text-white transition-colors hover:bg-danger"
                aria-label="Remove photograph"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}

        {!disabled && (
          <label
            className={cn(
              'flex h-24 w-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-hairline text-xs font-medium text-ink-muted transition-colors hover:border-brand-400 hover:text-ink',
              busy && 'pointer-events-none opacity-60',
            )}
          >
            <Plus className="h-4 w-4" />
            {busy ? 'Uploading…' : 'Add photo'}
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(event) => void add(event)}
            />
          </label>
        )}
      </div>

      {urls.length === 0 && (
        <p className="mt-2 text-xs text-ink-subtle">
          No photographs yet. A claim without them is usually sent back.
        </p>
      )}
    </div>
  );
}

function CustomerPicker({
  field,
  value,
  disabled,
  containerClassName,
  onPick,
}: {
  field: FieldSpec;
  value: string;
  disabled?: boolean;
  containerClassName?: string;
  onPick: (patch: Record<string, unknown>) => void;
}) {
  const [term, setTerm] = useState(value);
  const [results, setResults] = useState<Array<Record<string, unknown>>>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  // The name can be set from outside — a job card picked onto the invoice
  // brings its customer with it — and the box has to show it, not the last
  // thing typed here.
  useEffect(() => { setTerm(value); }, [value]);

  useEffect(() => {
    const q = term.trim();
    if (!open || q.length < 2) { setResults([]); setBusy(false); return; }
    let cancelled = false;
    // Debounced: a search per keystroke against 2,492 rows is wasted work and
    // the results only matter once the typing pauses.
    const timer = window.setTimeout(() => {
      setBusy(true);
      const like = `%${q.replace(/[%,]/g, '')}%`;
      void supabase
        .from('customers')
        .select('id, name, email, phone, account_code, address')
        .or(
          `name.ilike.${like},account_code.ilike.${like},phone.ilike.${like},email.ilike.${like}`,
        )
        .order('name')
        .limit(20)
        .then(({ data }) => {
          if (cancelled) return;
          setResults((data ?? []) as Array<Record<string, unknown>>);
          setBusy(false);
        });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [term, open]);

  return (
    <div className={containerClassName}>
      <Input
        label={field.label}
        hint={field.hint}
        required={field.required}
        disabled={disabled}
        value={term}
        placeholder="Search name, account, phone or email"
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          setTerm(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
      />
      {open && term.trim().length >= 2 && (
        <div className="relative">
          <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-line bg-surface shadow-lg">
            {busy && <li className="px-3 py-2 text-sm text-ink-muted">Searching…</li>}
            {!busy && results.length === 0 && (
              <li className="px-3 py-2 text-sm text-ink-muted">No customer matches that.</li>
            )}
            {results.map((c) => (
              <li key={String(c.id)}>
                <button
                  type="button"
                  className="flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left hover:bg-surface-sunken"
                  onClick={() => {
                    onPick({
                      customer_id: c.id,
                      customer_name: c.name ?? '',
                      customer_email: c.email ?? '',
                      ...(field.extraKeys?.includes('customer_phone') ? { customer_phone: c.phone ?? '' } : {}),
                    });
                    setTerm(String(c.name ?? ''));
                    setOpen(false);
                  }}
                >
                  <span className="text-sm font-medium text-ink">{String(c.name ?? '—')}</span>
                  <span className="text-xs text-ink-muted">
                    {[c.account_code, c.phone, c.email].filter(Boolean).join('  ·  ') || 'no contact details'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * Search-as-you-type job card picker for an invoice.
 *
 * Shows the linked job card by number and handset once picked, with a way to
 * unlink it. Searches by job number, customer, handset or IMEI — whatever the
 * person at the counter has in front of them.
 */
function JobCardPicker({
  field,
  value,
  disabled,
  containerClassName,
  onPick,
}: {
  field: FieldSpec;
  value: number | null;
  disabled?: boolean;
  containerClassName?: string;
  onPick: (job: JobCardRow | null) => void;
}) {
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<JobCardRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [linked, setLinked] = useState<JobCardRow | null>(null);

  // What is linked already, so an existing invoice shows its repair.
  useEffect(() => {
    if (value == null) { setLinked(null); return; }
    if (linked?.id === value) return;
    let cancelled = false;
    void supabase.from('job_cards').select('*').eq('id', value).maybeSingle().then(({ data }) => {
      if (!cancelled) setLinked((data as JobCardRow | null) ?? null);
    });
    return () => { cancelled = true; };
  }, [value, linked?.id]);

  useEffect(() => {
    const q = term.trim();
    if (!open || q.length < 1) { setResults([]); setBusy(false); return; }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setBusy(true);
      const like = `%${q.replace(/[%,]/g, '')}%`;
      const filters = [`customer_name.ilike.${like}`, `handset_type.ilike.${like}`, `imei.ilike.${like}`, `customer_phone.ilike.${like}`];
      if (/^d+$/.test(q)) filters.push(`job_number.eq.${q}`);
      void supabase
        .from('job_cards')
        .select('*')
        .or(filters.join(','))
        .order('created_at', { ascending: false })
        .limit(15)
        .then(({ data }) => {
          if (cancelled) return;
          setResults((data ?? []) as JobCardRow[]);
          setBusy(false);
        });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [term, open]);

  if (linked) {
    const what = [linked.handset_type, linked.fault].filter(Boolean).join(' · ');
    return (
      <div className={containerClassName}>
        <p className="text-sm font-medium text-ink">{field.label}</p>
        <div className="mt-1 flex flex-wrap items-center gap-3 rounded-lg border border-hairline bg-raised px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink">Job #{linked.job_number} — {linked.customer_name}</p>
            <p className="truncate text-xs text-ink-muted">{what || 'No handset recorded'} · {linked.status}</p>
          </div>
          {!disabled && (
            <Button size="sm" variant="ghost" onClick={() => { setLinked(null); onPick(null); }}>
              Unlink
            </Button>
          )}
        </div>
        {field.hint && <p className="mt-1 text-xs text-ink-muted">{field.hint}</p>}
      </div>
    );
  }

  return (
    <div className={containerClassName}>
      <Input
        label={field.label}
        hint={field.hint}
        disabled={disabled}
        value={term}
        placeholder="Search by job number, customer, handset or IMEI"
        onChange={(e: ChangeEvent<HTMLInputElement>) => { setTerm(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
      />
      {open && term.trim().length >= 1 && (
        <div className="relative">
          <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-line bg-surface shadow-lg">
            {busy && <li className="px-3 py-2 text-sm text-ink-muted">Searching…</li>}
            {!busy && results.length === 0 && (
              <li className="px-3 py-2 text-sm text-ink-muted">No job card matches that.</li>
            )}
            {results.map((job) => (
              <li key={job.id}>
                <button
                  type="button"
                  className="flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left hover:bg-surface-sunken"
                  onClick={() => { setLinked(job); setTerm(''); setOpen(false); onPick(job); }}
                >
                  <span className="text-sm font-medium text-ink">Job #{job.job_number} — {job.customer_name}</span>
                  <span className="text-xs text-ink-muted">
                    {[job.handset_type, job.fault, job.status, formatDate(job.created_at)].filter(Boolean).join('  ·  ')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function LookupSelect({
  field,
  value,
  onChange,
  disabled,
  containerClassName,
}: {
  field: FieldSpec;
  value: string;
  onChange: (value: unknown) => void;
  disabled?: boolean;
  containerClassName?: string;
}) {
  const source = field.lookup === 'customers' ? customers : suppliers;
  const list = source.useList({ orderBy: { column: 'name', ascending: true } });

  const names = useMemo(() => {
    const fromTable = (list.data ?? [])
      .map((row) => String((row as { name?: unknown }).name ?? '').trim())
      .filter(Boolean);
    const unique = [...new Set(fromTable)];
    if (value && !unique.includes(value)) unique.unshift(value);
    return unique;
  }, [list.data, value]);

  return (
    <Select
      label={field.label}
      hint={field.hint}
      required={field.required}
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      options={names}
      placeholder={list.isLoading ? 'Loading…' : '—'}
      containerClassName={containerClassName}
    />
  );
}
