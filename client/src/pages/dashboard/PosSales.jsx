import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Ban,
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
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
  completed: 'bg-green-100 text-green-800',
  awaiting_payment: 'bg-amber-100 text-amber-900',
  partially_refunded: 'bg-blue-100 text-blue-800',
  refunded: 'bg-purple-100 text-purple-800',
  voided: 'bg-red-100 text-red-800',
  failed: 'bg-red-100 text-red-800',
  processing: 'bg-slate-100 text-slate-700',
};

const statusLabel = (status) =>
  String(status || '')
    .replace(/_/g, ' ')
    .replace(/^\w/, (char) => char.toUpperCase());

const paymentLabel = (method) =>
  ({ cash: 'Cash', mpesa: 'M-Pesa', card: 'Card', bank: 'Bank', other: 'Other' }[method] || method);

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

  const summary = useMemo(() => {
    const completed = sales.filter((sale) => ['completed', 'partially_refunded'].includes(sale.status));
    const revenue = completed.reduce((sum, sale) => sum + (Number(sale.totalAmount) || 0), 0);
    return { count: completed.length, revenue };
  }, [sales]);

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">POS sales</h1>
          <p className="mt-1 text-muted-foreground">
            Every till transaction, receipt and refund — scoped to your business.
          </p>
        </div>
        <Button variant="outline" onClick={() => fetchSales({ silent: true })} disabled={refreshing}>
          <RefreshCw className={cn('mr-2 h-4 w-4', refreshing && 'animate-spin')} />
          Refresh
        </Button>
      </div>

      <Card>
        <CardContent className="grid gap-3 pt-6 md:grid-cols-2 xl:grid-cols-6">
          <div className="relative xl:col-span-2">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={filters.q}
              onChange={(event) => changeFilter('q', event.target.value)}
              placeholder="Sale number, receipt, customer or phone"
              className="pl-9"
            />
          </div>
          <Input
            type="date"
            value={filters.from}
            onChange={(event) => changeFilter('from', event.target.value)}
            aria-label="From date"
          />
          <Input
            type="date"
            value={filters.to}
            onChange={(event) => changeFilter('to', event.target.value)}
            aria-label="To date"
          />
          <Select value={filters.status} onValueChange={(value) => changeFilter('status', value)}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="awaiting_payment">Awaiting payment</SelectItem>
              <SelectItem value="partially_refunded">Partially refunded</SelectItem>
              <SelectItem value="refunded">Refunded</SelectItem>
              <SelectItem value="voided">Voided</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filters.method} onValueChange={(value) => changeFilter('method', value)}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Payment" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All methods</SelectItem>
              <SelectItem value="cash">Cash</SelectItem>
              <SelectItem value="mpesa">M-Pesa</SelectItem>
              <SelectItem value="card">Card</SelectItem>
              <SelectItem value="bank">Bank</SelectItem>
              <SelectItem value="other">Other</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={filters.locationId}
            onValueChange={(value) => changeFilter('locationId', value)}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Branch" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All branches</SelectItem>
              {locations.map((location) => (
                <SelectItem key={location._id} value={String(location._id)}>
                  {location.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Matching sales</CardDescription>
            <CardTitle className="text-2xl">{total.toLocaleString()}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Completed on this page</CardDescription>
            <CardTitle className="text-2xl">{summary.count}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Revenue on this page</CardDescription>
            <CardTitle className="text-2xl">{formatMoney(summary.revenue)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Transactions</CardTitle>
          <CardDescription>
            {filters.from || '—'} to {filters.to || 'now'} · newest first
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading sales…
            </div>
          ) : sales.length === 0 ? (
            <div className="py-12 text-center">
              <p className="font-semibold">No sales in this range</p>
              <p className="text-sm text-muted-foreground">Change the dates or filters, or take a sale at the terminal.</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Sale</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Cashier</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {sales.map((sale) => (
                  <TableRow key={sale._id}>
                    <TableCell>
                      <div className="font-semibold">{sale.saleNumber}</div>
                      <div className="text-xs text-muted-foreground">{sale.receiptNumber}</div>
                    </TableCell>
                    <TableCell className="text-sm">
                      {new Date(sale.createdAt).toLocaleString('en-KE')}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{sale.customerName || 'Walk-in'}</div>
                      {sale.customerPhone && (
                        <div className="text-xs text-muted-foreground">{sale.customerPhone}</div>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">{sale.cashierName}</TableCell>
                    <TableCell className="text-sm">
                      {(sale.payments || [])
                        .map((payment) => paymentLabel(payment.method))
                        .filter((label, index, list) => list.indexOf(label) === index)
                        .join(' + ') || '—'}
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      {formatMoney(sale.totalAmount, sale.currency)}
                      {Number(sale.refundedAmount) > 0 && (
                        <div className="text-xs font-normal text-red-600">
                          -{formatMoney(sale.refundedAmount, sale.currency)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge className={STATUS_STYLES[sale.status] || 'bg-secondary'}>
                        {statusLabel(sale.status)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Button variant="ghost" size="sm" onClick={() => openDetail(sale._id)}>
                        <Eye className="mr-1 h-4 w-4" /> View
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          <div className="mt-4 flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Page {page} of {pages}
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((current) => Math.max(current - 1, 1))}
                disabled={page <= 1}
              >
                <ChevronLeft className="mr-1 h-4 w-4" /> Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((current) => Math.min(current + 1, pages))}
                disabled={page >= pages}
              >
                Next <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Sale detail */}
      <Dialog open={Boolean(detail) || detailLoading} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{detail?.sale?.saleNumber || 'Sale details'}</DialogTitle>
            <DialogDescription>
              {detail?.sale
                ? `${new Date(detail.sale.createdAt).toLocaleString('en-KE')} · ${detail.sale.cashierName}`
                : 'Loading…'}
            </DialogDescription>
          </DialogHeader>

          {detailLoading && !detail ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading sale…
            </div>
          ) : detail ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={STATUS_STYLES[detail.sale.status] || 'bg-secondary'}>
                  {statusLabel(detail.sale.status)}
                </Badge>
                <Badge variant="outline">{detail.sale.receiptNumber}</Badge>
                {detail.location?.name && <Badge variant="outline">{detail.location.name}</Badge>}
              </div>

              <div className="overflow-hidden rounded-xl border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Unit price</TableHead>
                      <TableHead className="text-right">Line total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(detail.sale.items || []).map((item, index) => (
                      <TableRow key={`${item.productId}-${item.variationName || index}`}>
                        <TableCell>
                          <div className="font-medium">{item.name}</div>
                          {item.variationName && (
                            <div className="text-xs text-muted-foreground">{item.variationName}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-right">{item.quantity}</TableCell>
                        <TableCell className="text-right">
                          {formatMoney(item.unitPrice, detail.sale.currency)}
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          {formatMoney(item.lineTotal, detail.sale.currency)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1 rounded-xl bg-secondary p-4 text-sm">
                  <div className="flex justify-between"><span>Subtotal</span><span>{formatMoney(detail.sale.subtotal, detail.sale.currency)}</span></div>
                  {Number(detail.sale.discountAmount) > 0 && (
                    <div className="flex justify-between"><span>Discount</span><span>-{formatMoney(detail.sale.discountAmount, detail.sale.currency)}</span></div>
                  )}
                  <div className="flex justify-between">
                    <span>{detail.receipt?.business?.taxLabel || 'VAT'} ({Number(detail.sale.taxRate) || 0}%)</span>
                    <span>{formatMoney(detail.sale.taxAmount, detail.sale.currency)}</span>
                  </div>
                  <div className="flex justify-between border-t pt-2 text-base font-bold">
                    <span>Total</span><span>{formatMoney(detail.sale.totalAmount, detail.sale.currency)}</span>
                  </div>
                  {Number(detail.sale.refundedAmount) > 0 && (
                    <div className="flex justify-between text-red-700">
                      <span>Refunded</span><span>-{formatMoney(detail.sale.refundedAmount, detail.sale.currency)}</span>
                    </div>
                  )}
                  {Number(detail.sale.changeAmount) > 0 && (
                    <div className="flex justify-between"><span>Change given</span><span>{formatMoney(detail.sale.changeAmount, detail.sale.currency)}</span></div>
                  )}
                </div>

                <div className="space-y-2 rounded-xl border p-4 text-sm">
                  <p className="font-semibold">Customer & payments</p>
                  <p className="text-muted-foreground">
                    {detail.customer?.name || detail.sale.customerName || 'Walk-in customer'}
                    {detail.customer?.phone ? ` · ${detail.customer.phone}` : ''}
                  </p>
                  {(detail.sale.payments || []).map((payment, index) => (
                    <div key={index} className="flex justify-between gap-2">
                      <span>
                        {paymentLabel(payment.method)}
                        {payment.status !== 'completed' ? ` (${payment.status})` : ''}
                        {payment.reference ? ` · ${payment.reference}` : ''}
                      </span>
                      <span>{formatMoney(payment.amount, detail.sale.currency)}</span>
                    </div>
                  ))}
                  {(detail.sale.refunds || []).length > 0 && (
                    <div className="border-t pt-2">
                      <p className="font-semibold">Refunds</p>
                      {detail.sale.refunds.map((refund) => (
                        <div key={refund.refundId} className="flex justify-between text-red-700">
                          <span>{refund.reason || 'Refund'}</span>
                          <span>-{formatMoney(refund.amount, detail.sale.currency)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {detail.sale.notes && (
                <p className="rounded-lg bg-secondary p-3 text-sm text-muted-foreground">
                  {detail.sale.notes}
                </p>
              )}
            </div>
          ) : null}

          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            <Button variant="outline" onClick={() => setDetail(null)}>Close</Button>
            {detail && (
              <div className="flex flex-wrap gap-2">
                {canRefund && ['completed', 'partially_refunded'].includes(detail.sale.status) && (
                  <Button variant="outline" onClick={openRefund}>
                    <RotateCcw className="mr-2 h-4 w-4" /> Refund
                  </Button>
                )}
                {canRefund && ['completed', 'awaiting_payment'].includes(detail.sale.status) && (
                  <Button
                    variant="outline"
                    className="text-destructive"
                    onClick={() => {
                      setVoidTarget(detail);
                      setVoidReason('');
                    }}
                  >
                    <Ban className="mr-2 h-4 w-4" /> Void
                  </Button>
                )}
                <Button onClick={openReceipt}>
                  <Printer className="mr-2 h-4 w-4" /> Receipt
                </Button>
              </div>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Refund */}
      <Dialog open={Boolean(refundTarget)} onOpenChange={(open) => !open && setRefundTarget(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Refund {refundTarget?.sale?.saleNumber}</DialogTitle>
            <DialogDescription>
              Refundable balance: {formatMoney(refundableBalance, refundTarget?.sale?.currency)}. Returned stock is added back automatically.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {(refundTarget?.sale?.items || []).map((item) => {
              const key = `${item.productId}:${item.variationName || ''}`;
              const max = Math.max(Number(item.quantity) - refundedFor(item), 0);
              return (
                <div key={key} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
                  <div>
                    <p className="font-medium">{item.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Sold {item.quantity} · already refunded {refundedFor(item)} · {formatMoney(item.unitPrice, refundTarget.sale.currency)} each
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
                    className="w-24 text-right"
                    disabled={max <= 0}
                    aria-label={`Refund quantity for ${item.name}`}
                  />
                </div>
              );
            })}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="refund-amount">Refund amount (optional)</Label>
              <Input
                id="refund-amount"
                type="number"
                min="0"
                step="0.01"
                value={refundAmount}
                onChange={(event) => setRefundAmount(event.target.value)}
                placeholder={computedRefund ? computedRefund.toFixed(2) : '0.00'}
              />
              <p className="text-xs text-muted-foreground">
                Leave blank to refund the selected items ({formatMoney(computedRefund, refundTarget?.sale?.currency)}).
              </p>
            </div>
            <div className="grid gap-2">
              <Label>Refund method</Label>
              <Select value={refundMethod} onValueChange={setRefundMethod}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="mpesa">M-Pesa</SelectItem>
                  <SelectItem value="card">Card</SelectItem>
                  <SelectItem value="bank">Bank</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="refund-reason">Reason</Label>
              <Textarea
                id="refund-reason"
                value={refundReason}
                onChange={(event) => setRefundReason(event.target.value)}
                placeholder="Damaged item, customer return…"
                className="min-h-[70px]"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setRefundTarget(null)} disabled={refunding}>
              Cancel
            </Button>
            <Button onClick={submitRefund} disabled={refunding}>
              {refunding ? 'Recording…' : `Refund ${formatMoney(refundPreview, refundTarget?.sale?.currency)}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Void */}
      <Dialog open={Boolean(voidTarget)} onOpenChange={(open) => !open && setVoidTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Void {voidTarget?.sale?.saleNumber}</DialogTitle>
            <DialogDescription>
              This reverses the revenue, returns all stock and records a high-risk audit entry. It cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="void-reason">Reason</Label>
            <Textarea
              id="void-reason"
              value={voidReason}
              onChange={(event) => setVoidReason(event.target.value)}
              placeholder="Wrong payment method, cancelled order…"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVoidTarget(null)} disabled={voiding}>
              Keep sale
            </Button>
            <Button variant="destructive" onClick={submitVoid} disabled={voiding}>
              {voiding ? 'Voiding…' : 'Void sale'}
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
