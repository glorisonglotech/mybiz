import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Ban,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import ReceiptDialog from '@/components/pos/ReceiptDialog';
import { useAuth } from '@/context/AuthContext';
import api from '@/lib/api';
import { cn } from '@/lib/utils';

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

const formatMoney = (value, currency = 'KES') =>
  `${currency} ${round2(value).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const localDate = (date) => {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 10);
};

const today = () => localDate(new Date());

const STATUS_STYLES = {
  completed: 'border border-emerald-200 bg-emerald-50 text-emerald-900',
  awaiting_payment: 'border border-amber-200 bg-amber-50 text-amber-900',
  partially_refunded: 'border border-gray-200 bg-white text-foreground',
  refunded: 'border border-foreground bg-foreground text-white',
  voided: 'border border-destructive/20 bg-destructive/10 text-destructive',
  failed: 'border border-destructive/20 bg-destructive/10 text-destructive',
  processing: 'border border-gray-200 bg-white text-muted-foreground',
};

const statusLabel = (status) =>
  String(status || '')
    .replace(/_/g, ' ')
    .replace(/^\w/, (char) => char.toUpperCase());

const paymentLabel = (method) =>
  ({ cash: 'Cash', mpesa: 'M-Pesa', card: 'Card', bank: 'Bank', other: 'Other' }[method] || method);

const inputClass =
  'h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0';
const pillInputClass =
  'h-11 rounded-full border-2 border-gray-200 bg-white px-4 text-base text-foreground focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0';
const selectClass =
  'h-11 w-full rounded-full border-2 border-gray-200 bg-white px-4 text-base font-medium text-foreground outline-none focus:border-foreground';
const labelClass = 'text-base font-semibold text-foreground';
const dialogClass = 'max-h-[92vh] overflow-y-auto rounded-3xl border-0 p-7 sm:p-8';
const dialogTitleClass = 'text-2xl font-extrabold tracking-tight';
const cancelBtn = 'h-11 rounded-full px-6 text-base font-semibold';
const primaryBtn = 'h-11 rounded-full px-6 text-base font-semibold text-white';

function StatusPill({ status }) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold',
        STATUS_STYLES[status] || 'border border-gray-200 bg-white text-foreground'
      )}
    >
      {statusLabel(status)}
    </span>
  );
}

export default function PosSales() {
  const { user } = useAuth();
  const canRefund =
    user?.permissions?.canRefundPOS ??
    ['super_admin', 'admin', 'manager'].includes(user?.role);

  const [sales, setSales] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);

  const [filters, setFilters] = useState({
    q: '',
    status: 'all',
    method: 'all',
    locationId: 'all',
    from: today(),
    to: today(),
  });

  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [receipt, setReceipt] = useState(null);
  const [receiptSaleId, setReceiptSaleId] = useState(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  const [refundTarget, setRefundTarget] = useState(null);
  const [refundQuantities, setRefundQuantities] = useState({});
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundMethod, setRefundMethod] = useState('cash');
  const [refunding, setRefunding] = useState(false);

  const [voidTarget, setVoidTarget] = useState(null);
  const [voidReason, setVoidReason] = useState('');
  const [voiding, setVoiding] = useState(false);

  const fetchSales = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const params = {
          page,
          limit: 25,
          from: filters.from || undefined,
          to: filters.to || undefined,
          status: filters.status !== 'all' ? filters.status : undefined,
          method: filters.method !== 'all' ? filters.method : undefined,
          locationId: filters.locationId !== 'all' ? filters.locationId : undefined,
          q: filters.q.trim() || undefined,
        };
        const { data } = await api.get('/pos/sales', { params });
        setSales(data.sales || []);
        setTotal(data.total || 0);
        setPages(data.pages || 1);
      } catch (error) {
        toast.error(error.response?.data?.message || 'Could not load sales');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [page, filters]
  );

  useEffect(() => {
    fetchSales();
  }, [fetchSales]);

  useEffect(() => {
    api
      .get('/locations')
      .then(({ data }) => setLocations(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  const openDetail = async (saleId) => {
    setDetailLoading(true);
    try {
      const { data } = await api.get(`/pos/sales/${saleId}`);
      setDetail(data);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not load the sale');
    } finally {
      setDetailLoading(false);
    }
  };

  const openReceipt = () => {
    if (!detail) return;
    setReceipt(detail.receipt);
    setReceiptSaleId(detail.sale._id);
    setReceiptOpen(true);
  };

  const refundedFor = (item) =>
    (refundTarget?.sale?.refunds || [])
      .flatMap((refund) => refund.items || [])
      .filter(
        (row) =>
          String(row.productId) === String(item.productId) &&
          String(row.variationName || '') === String(item.variationName || '')
      )
      .reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);

  const openRefund = () => {
    if (!detail) return;
    setRefundTarget(detail);
    setRefundQuantities({});
    setRefundAmount('');
    setRefundReason('');
    setRefundMethod('cash');
  };

  const refundLines = (refundTarget?.sale?.items || [])
    .map((item) => {
      const key = `${item.productId}:${item.variationName || ''}`;
      const quantity = Number(refundQuantities[key]) || 0;
      return {
        key,
        item,
        quantity,
        max: Math.max(Number(item.quantity) - refundedFor(item), 0),
      };
    })
    .filter((line) => line.quantity > 0);

  const computedRefund = refundLines.reduce(
    (sum, line) => sum + (Number(line.item.unitPrice) || 0) * line.quantity,
    0
  );
  const refundPreview = refundAmount !== '' ? Number(refundAmount) || 0 : computedRefund;
  const refundableBalance = refundTarget
    ? round2((Number(refundTarget.sale.paidAmount) || 0) - (Number(refundTarget.sale.refundedAmount) || 0))
    : 0;

  const submitRefund = async () => {
    if (!refundTarget) return;
    if (!refundReason.trim()) {
      toast.error('Give a reason for the refund');
      return;
    }
    if (refundLines.length === 0 && refundAmount === '') {
      toast.error('Choose the items being returned or enter an amount');
      return;
    }
    if (refundPreview <= 0) {
      toast.error('The refund must be greater than zero');
      return;
    }
    if (refundPreview > refundableBalance) {
      toast.error(`The refundable balance is ${formatMoney(refundableBalance, refundTarget.sale.currency)}`);
      return;
    }

    setRefunding(true);
    try {
      const { data } = await api.post(`/pos/sales/${refundTarget.sale._id}/refund`, {
        items: refundLines.map((line) => ({
          productId: line.item.productId,
          variationName: line.item.variationName,
          quantity: line.quantity,
        })),
        ...(refundAmount !== '' ? { amount: round2(refundAmount) } : {}),
        reason: refundReason.trim(),
        method: refundMethod,
      });
      toast.success(data.message || 'Refund recorded');
      setRefundTarget(null);
      await fetchSales({ silent: true });
      if (detail && String(detail.sale._id) === String(data.sale._id)) {
        setDetail((current) => (current ? { ...current, sale: data.sale } : current));
        openDetail(data.sale._id);
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not record the refund');
    } finally {
      setRefunding(false);
    }
  };

  const submitVoid = async () => {
    if (!voidTarget) return;
    if (!voidReason.trim()) {
      toast.error('Give a reason for voiding the sale');
      return;
    }
    setVoiding(true);
    try {
      const { data } = await api.post(`/pos/sales/${voidTarget.sale._id}/void`, {
        reason: voidReason.trim(),
      });
      toast.success(data.message || 'Sale voided');
      setVoidTarget(null);
      setDetail(null);
      await fetchSales({ silent: true });
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not void the sale');
    } finally {
      setVoiding(false);
    }
  };

  const changeFilter = (field, value) => {
    setPage(1);
    setFilters((current) => ({ ...current, [field]: value }));
  };

  // Net of refunds, so a partly refunded sale doesn't count in full
  const summary = useMemo(() => {
    const completed = sales.filter((sale) => ['completed', 'partially_refunded'].includes(sale.status));
    const revenue = completed.reduce(
      (sum, sale) => sum + (Number(sale.totalAmount) || 0) - (Number(sale.refundedAmount) || 0),
      0
    );
    return { count: completed.length, revenue };
  }, [sales]);

  const detailSale = detail?.sale;
  const detailCurrency = detailSale?.currency;

  return (
    <div className="space-y-10 pb-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
            Every sale, <span className="text-muted-foreground">on record.</span>
          </h1>
          <p className="mt-3 text-lg text-muted-foreground">
            Till transactions, receipts and refunds for your business.
          </p>
        </div>
        <Button
          variant="ghost"
          className="h-11 rounded-full px-5 text-base"
          onClick={() => fetchSales({ silent: true })}
          disabled={refreshing}
        >
          <RefreshCw className={cn('mr-2 h-4 w-4', refreshing && 'animate-spin')} aria-hidden="true" />
          Refresh
        </Button>
      </div>

      {/* Filters */}
      <section aria-label="Filters" className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
        <div className="relative xl:col-span-2">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search sales"
            value={filters.q}
            onChange={(event) => changeFilter('q', event.target.value)}
            placeholder="Sale number, receipt, customer or phone"
            className={cn(pillInputClass, 'pl-11')}
          />
        </div>
        <Input
          type="date"
          value={filters.from}
          onChange={(event) => changeFilter('from', event.target.value)}
          aria-label="From date"
          className={pillInputClass}
        />
        <Input
          type="date"
          value={filters.to}
          onChange={(event) => changeFilter('to', event.target.value)}
          aria-label="To date"
          className={pillInputClass}
        />
        <select
          aria-label="Status"
          value={filters.status}
          onChange={(event) => changeFilter('status', event.target.value)}
          className={selectClass}
        >
          <option value="all">All statuses</option>
          <option value="completed">Completed</option>
          <option value="awaiting_payment">Awaiting payment</option>
          <option value="partially_refunded">Partially refunded</option>
          <option value="refunded">Refunded</option>
          <option value="voided">Voided</option>
          <option value="failed">Failed</option>
        </select>
        <select
          aria-label="Payment method"
          value={filters.method}
          onChange={(event) => changeFilter('method', event.target.value)}
          className={selectClass}
        >
          <option value="all">All methods</option>
          <option value="cash">Cash</option>
          <option value="mpesa">M-Pesa</option>
          <option value="card">Card</option>
          <option value="bank">Bank</option>
          <option value="other">Other</option>
        </select>
        {locations.length > 0 && (
          <select
            aria-label="Branch"
            value={filters.locationId}
            onChange={(event) => changeFilter('locationId', event.target.value)}
            className={selectClass}
          >
            <option value="all">All branches</option>
            {locations.map((location) => (
              <option key={location._id} value={String(location._id)}>
                {location.name}
              </option>
            ))}
          </select>
        )}
      </section>

      {/* Numbers */}
      <section aria-label="Summary" className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col justify-between rounded-3xl bg-stone-950 p-6 text-white sm:col-span-1">
          <p className="text-base font-medium text-white/70">Revenue on this page</p>
          <div className="mt-8">
            <p className="break-words text-3xl font-extrabold leading-none tracking-tight tabular-nums text-white">
              {formatMoney(summary.revenue)}
            </p>
            <p className="mt-3 text-sm text-white/70">After refunds, completed sales only</p>
          </div>
        </div>
        <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
          <p className="text-base font-medium text-muted-foreground">Sales found</p>
          <p className="mt-8 text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
            {total.toLocaleString()}
          </p>
        </div>
        <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
          <p className="text-base font-medium text-muted-foreground">Completed on this page</p>
          <p className="mt-8 text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
            {summary.count}
          </p>
        </div>
      </section>

      {/* Transactions */}
      <section aria-label="Transactions">
        <div className="mb-5">
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Transactions</h2>
          <p className="mt-1 text-base text-muted-foreground">
            {filters.from || 'The start'} to {filters.to || 'now'}, newest first.
          </p>
        </div>

        {loading ? (
          <div className="space-y-3" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-2xl border border-gray-200 bg-white" />
            ))}
          </div>
        ) : sales.length === 0 ? (
          <div className="flex flex-col items-center rounded-3xl border border-gray-200 bg-white px-6 py-16 text-center">
            <p className="text-2xl font-bold tracking-tight text-foreground">No sales in this range.</p>
            <p className="mt-2 max-w-sm text-base text-muted-foreground">
              Change the dates or filters, or take a sale at the terminal.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-3xl border border-gray-200 bg-white px-2">
            <table className="w-full min-w-[820px] text-left text-base">
              <thead>
                <tr className="border-b border-gray-200">
                  {['Sale', 'Date', 'Customer', 'Cashier', 'Paid with', 'Total', 'Status', ''].map(
                    (h, i) => (
                      <th
                        key={i}
                        scope="col"
                        className={cn(
                          'px-3 py-3 font-mono text-sm font-medium uppercase tracking-widest text-muted-foreground',
                          h === 'Total' && 'text-right'
                        )}
                      >
                        {h || <span className="sr-only">Actions</span>}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {sales.map((sale) => (
                  <tr
                    key={sale._id}
                    className="border-b border-gray-200 transition-colors last:border-0 hover:bg-gray-50"
                  >
                    <td className="px-3 py-4">
                      <p className="font-mono text-sm font-bold text-foreground">{sale.saleNumber}</p>
                      <p className="font-mono text-xs text-muted-foreground">{sale.receiptNumber}</p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-4 text-muted-foreground">
                      {new Date(sale.createdAt).toLocaleString('en-KE', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="px-3 py-4">
                      <p className="font-semibold text-foreground">{sale.customerName || 'Walk-in'}</p>
                      {sale.customerPhone && (
                        <p className="text-sm text-muted-foreground">{sale.customerPhone}</p>
                      )}
                    </td>
                    <td className="px-3 py-4 text-foreground">{sale.cashierName}</td>
                    <td className="px-3 py-4 text-foreground">
                      {(sale.payments || [])
                        .map((payment) => paymentLabel(payment.method))
                        .filter((label, index, list) => list.indexOf(label) === index)
                        .join(' + ') || '-'}
                    </td>
                    <td className="px-3 py-4 text-right">
                      <p className="font-bold tabular-nums text-foreground">
                        {formatMoney(sale.totalAmount, sale.currency)}
                      </p>
                      {Number(sale.refundedAmount) > 0 && (
                        <p className="text-sm tabular-nums text-destructive">
                          -{formatMoney(sale.refundedAmount, sale.currency)}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-4">
                      <StatusPill status={sale.status} />
                    </td>
                    <td className="px-3 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => openDetail(sale._id)}
                        aria-label={`View sale ${sale.saleNumber}`}
                        className="h-10 rounded-full px-4 text-base font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-6 flex items-center justify-between gap-3">
          <p className="text-base text-muted-foreground">
            Page {page} of {pages}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="h-10 rounded-full border-gray-200 bg-white px-5 text-base font-semibold"
              onClick={() => setPage((current) => Math.max(current - 1, 1))}
              disabled={page <= 1}
            >
              <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" /> Previous
            </Button>
            <Button
              variant="outline"
              className="h-10 rounded-full border-gray-200 bg-white px-5 text-base font-semibold"
              onClick={() => setPage((current) => Math.min(current + 1, pages))}
              disabled={page >= pages}
            >
              Next <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </section>

      {/* Sale detail */}
      <Dialog open={Boolean(detail) || detailLoading} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className={cn(dialogClass, 'sm:max-w-3xl')}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>
              {detailSale?.saleNumber || 'Sale details'}
            </DialogTitle>
            <DialogDescription className="text-base">
              {detailSale
                ? `${new Date(detailSale.createdAt).toLocaleString('en-KE')} · ${detailSale.cashierName}`
                : 'Loading...'}
            </DialogDescription>
          </DialogHeader>

          {detailLoading && !detail ? (
            <div role="status" className="flex items-center justify-center py-12 text-base text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" /> Loading sale...
            </div>
          ) : detail ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={detailSale.status} />
                <span className="rounded-full border border-gray-200 bg-white px-3 py-1 font-mono text-sm text-foreground">
                  {detailSale.receiptNumber}
                </span>
                {detail.location?.name && (
                  <span className="rounded-full border border-gray-200 bg-white px-3 py-1 text-sm font-semibold text-foreground">
                    {detail.location.name}
                  </span>
                )}
              </div>

              <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white px-2">
                <table className="w-full min-w-[420px] text-left text-base">
                  <thead>
                    <tr className="border-b border-gray-200">
                      {['Item', 'Qty', 'Unit price', 'Total'].map((h, i) => (
                        <th
                          key={h}
                          scope="col"
                          className={cn(
                            'px-3 py-2.5 font-mono text-sm font-medium uppercase tracking-widest text-muted-foreground',
                            i > 0 && 'text-right'
                          )}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(detailSale.items || []).map((item, index) => (
                      <tr
                        key={`${item.productId}-${item.variationName || index}`}
                        className="border-b border-gray-200 last:border-0"
                      >
                        <td className="px-3 py-3">
                          <p className="font-semibold text-foreground">{item.name}</p>
                          {item.variationName && (
                            <p className="text-sm text-muted-foreground">{item.variationName}</p>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">{item.quantity}</td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {formatMoney(item.unitPrice, detailCurrency)}
                        </td>
                        <td className="px-3 py-3 text-right font-bold tabular-nums">
                          {formatMoney(item.lineTotal, detailCurrency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <dl className="space-y-2 rounded-2xl border border-gray-200 bg-white p-5 text-base">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Subtotal</dt>
                    <dd className="tabular-nums">{formatMoney(detailSale.subtotal, detailCurrency)}</dd>
                  </div>
                  {Number(detailSale.discountAmount) > 0 && (
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Discount</dt>
                      <dd className="tabular-nums">-{formatMoney(detailSale.discountAmount, detailCurrency)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">
                      {detail.receipt?.business?.taxLabel || 'VAT'} ({Number(detailSale.taxRate) || 0}%)
                    </dt>
                    <dd className="tabular-nums">{formatMoney(detailSale.taxAmount, detailCurrency)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-gray-200 pt-3 text-xl font-extrabold">
                    <dt>Total</dt>
                    <dd className="tabular-nums">{formatMoney(detailSale.totalAmount, detailCurrency)}</dd>
                  </div>
                  {Number(detailSale.refundedAmount) > 0 && (
                    <div className="flex justify-between font-semibold text-destructive">
                      <dt>Refunded</dt>
                      <dd className="tabular-nums">-{formatMoney(detailSale.refundedAmount, detailCurrency)}</dd>
                    </div>
                  )}
                  {Number(detailSale.changeAmount) > 0 && (
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Change given</dt>
                      <dd className="tabular-nums">{formatMoney(detailSale.changeAmount, detailCurrency)}</dd>
                    </div>
                  )}
                </dl>

                <div className="space-y-2 rounded-2xl border border-gray-200 bg-white p-5 text-base">
                  <p className="font-mono text-sm uppercase tracking-widest text-muted-foreground">
                    Customer and payments
                  </p>
                  <p className="font-semibold text-foreground">
                    {detail.customer?.name || detailSale.customerName || 'Walk-in customer'}
                    {detail.customer?.phone ? ` · ${detail.customer.phone}` : ''}
                  </p>
                  {(detailSale.payments || []).map((payment, index) => (
                    <div key={index} className="flex justify-between gap-3">
                      <span className="text-foreground">
                        {paymentLabel(payment.method)}
                        {payment.status !== 'completed' ? ` (${payment.status})` : ''}
                        {payment.reference ? ` · ${payment.reference}` : ''}
                      </span>
                      <span className="tabular-nums">{formatMoney(payment.amount, detailCurrency)}</span>
                    </div>
                  ))}
                  {(detailSale.refunds || []).length > 0 && (
                    <div className="border-t border-gray-200 pt-3">
                      <p className="font-mono text-sm uppercase tracking-widest text-muted-foreground">
                        Refunds
                      </p>
                      {detailSale.refunds.map((refund) => (
                        <div key={refund.refundId} className="mt-1 flex justify-between gap-3 text-destructive">
                          <span>{refund.reason || 'Refund'}</span>
                          <span className="tabular-nums">-{formatMoney(refund.amount, detailCurrency)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {detailSale.notes && (
                <p className="rounded-2xl border border-gray-200 bg-white p-4 text-base text-muted-foreground">
                  {detailSale.notes}
                </p>
              )}
            </div>
          ) : null}

          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            <Button variant="ghost" className={cancelBtn} onClick={() => setDetail(null)}>
              Close
            </Button>
            {detail && (
              <div className="flex flex-wrap gap-2">
                {canRefund && ['completed', 'partially_refunded'].includes(detailSale.status) && (
                  <Button
                    variant="outline"
                    className="h-11 rounded-full border-gray-200 bg-white px-5 text-base font-semibold"
                    onClick={openRefund}
                  >
                    <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" /> Refund
                  </Button>
                )}
                {canRefund && ['completed', 'awaiting_payment'].includes(detailSale.status) && (
                  <Button
                    variant="outline"
                    className="h-11 rounded-full border-gray-200 bg-white px-5 text-base font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => {
                      setVoidTarget(detail);
                      setVoidReason('');
                    }}
                  >
                    <Ban className="mr-2 h-4 w-4" aria-hidden="true" /> Void
                  </Button>
                )}
                <Button className={primaryBtn} onClick={openReceipt}>
                  <Printer className="mr-2 h-4 w-4" aria-hidden="true" /> Receipt
                </Button>
              </div>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Refund */}
      <Dialog open={Boolean(refundTarget)} onOpenChange={(open) => !open && setRefundTarget(null)}>
        <DialogContent className={cn(dialogClass, 'sm:max-w-2xl')}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Refund {refundTarget?.sale?.saleNumber}</DialogTitle>
            <DialogDescription className="text-base">
              You can refund up to {formatMoney(refundableBalance, refundTarget?.sale?.currency)}.
              Returned stock goes back on the shelf automatically.
            </DialogDescription>
          </DialogHeader>

          <ul className="space-y-3">
            {(refundTarget?.sale?.items || []).map((item) => {
              const key = `${item.productId}:${item.variationName || ''}`;
              const max = Math.max(Number(item.quantity) - refundedFor(item), 0);
              return (
                <li
                  key={key}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-4"
                >
                  <div className="min-w-0">
                    <p className="text-base font-bold text-foreground">{item.name}</p>
                    <p className="text-sm text-muted-foreground">
                      Sold {item.quantity} · already refunded {refundedFor(item)} ·{' '}
                      {formatMoney(item.unitPrice, refundTarget.sale.currency)} each
                    </p>
                  </div>
                  <Input
                    type="number"
                    min="0"
                    max={max}
                    value={refundQuantities[key] ?? ''}
                    onChange={(event) => {
                      const value = Math.min(Math.max(Number(event.target.value) || 0, 0), max);
                      setRefundQuantities((current) => ({ ...current, [key]: value }));
                    }}
                    placeholder="0"
                    className="h-11 w-24 rounded-xl border-2 border-gray-200 bg-white px-3 text-right text-base font-bold tabular-nums focus-visible:border-foreground focus-visible:ring-0"
                    disabled={max <= 0}
                    aria-label={`Refund quantity for ${item.name}`}
                  />
                </li>
              );
            })}
          </ul>

          <div className="grid gap-5 sm:grid-cols-2">
            <div className="grid content-start gap-2">
              <Label htmlFor="refund-amount" className={labelClass}>
                Refund amount (optional)
              </Label>
              <Input
                id="refund-amount"
                type="number"
                min="0"
                step="0.01"
                value={refundAmount}
                onChange={(event) => setRefundAmount(event.target.value)}
                placeholder={computedRefund ? computedRefund.toFixed(2) : '0.00'}
                className={inputClass}
              />
              <p className="text-sm text-muted-foreground">
                Leave blank to refund the items you chose (
                {formatMoney(computedRefund, refundTarget?.sale?.currency)}).
              </p>
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="refund-method" className={labelClass}>
                Refund method
              </Label>
              <select
                id="refund-method"
                value={refundMethod}
                onChange={(event) => setRefundMethod(event.target.value)}
                className="h-12 w-full rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground outline-none focus:border-foreground"
              >
                <option value="cash">Cash</option>
                <option value="mpesa">M-Pesa</option>
                <option value="card">Card</option>
                <option value="bank">Bank</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="refund-reason" className={labelClass}>
                Reason
              </Label>
              <Textarea
                id="refund-reason"
                value={refundReason}
                onChange={(event) => setRefundReason(event.target.value)}
                placeholder="Damaged item, customer return..."
                className="min-h-[76px] resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setRefundTarget(null)} disabled={refunding}>
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={submitRefund} disabled={refunding}>
              {refunding
                ? 'Recording...'
                : `Refund ${formatMoney(refundPreview, refundTarget?.sale?.currency)}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Void */}
      <Dialog open={Boolean(voidTarget)} onOpenChange={(open) => !open && setVoidTarget(null)}>
        <DialogContent className={cn(dialogClass, 'sm:max-w-md')}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Void {voidTarget?.sale?.saleNumber}?</DialogTitle>
            <DialogDescription className="text-base">
              This takes the sale out of revenue, puts all the stock back and is logged for audit.
              It can&rsquo;t be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="void-reason" className={labelClass}>
              Reason
            </Label>
            <Textarea
              id="void-reason"
              value={voidReason}
              onChange={(event) => setVoidReason(event.target.value)}
              placeholder="Wrong payment method, cancelled order..."
              className="min-h-[88px] resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setVoidTarget(null)} disabled={voiding}>
              Keep the sale
            </Button>
            <Button
              className="h-11 rounded-full bg-destructive px-6 text-base font-semibold text-white hover:bg-destructive/90"
              onClick={submitVoid}
              disabled={voiding}
            >
              {voiding ? 'Voiding...' : 'Void sale'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReceiptDialog
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        receipt={receipt}
        saleId={receiptSaleId}
      />
    </div>
  );
}