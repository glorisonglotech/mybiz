import { useMemo, useState } from 'react';
import { Download, Printer, ReceiptText } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import api from '@/lib/api';
import { cn } from '@/lib/utils';

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const money = (value, currency = 'KES') =>
  `${currency} ${Number(value || 0).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const paymentLabel = (method) =>
  ({ cash: 'Cash', mpesa: 'M-Pesa', card: 'Card', bank: 'Bank transfer', other: 'Other' }[method] || method);

function receiptHtml(receipt) {
  if (!receipt) return '';
  const currency = receipt.business?.currency || receipt.sale?.currency || 'KES';
  const rows = (receipt.items || [])
    .map(
      (item) => `
        <tr>
          <td>${escapeHtml(item.name)}${item.variationName ? ` (${escapeHtml(item.variationName)})` : ''}</td>
          <td class="num">${item.quantity}</td>
          <td class="num">${escapeHtml(money(item.unitPrice, currency))}</td>
          <td class="num">${escapeHtml(money(item.lineTotal, currency))}</td>
        </tr>`
    )
    .join('');

  const payments = (receipt.payments || [])
    .map(
      (payment) => `
        <div class="row"><span>${escapeHtml(paymentLabel(payment.method))}${payment.reference ? ` · ${escapeHtml(payment.reference)}` : ''}</span><span>${escapeHtml(money(payment.amount, currency))}</span></div>`
    )
    .join('');

  const refunds = (receipt.refunds || [])
    .map(
      (refund) => `
        <div class="row"><span>Refund · ${escapeHtml(refund.reason || refund.refundId)}</span><span>-${escapeHtml(money(refund.amount, currency))}</span></div>`
    )
    .join('');

  return `<!doctype html>
<html><head><meta charset="utf-8" /><title>${escapeHtml(receipt.sale?.receiptNumber || receipt.sale?.saleNumber || 'Receipt')}</title>
<style>
  @page { size: 80mm auto; margin: 3mm; }
  * { box-sizing: border-box; }
  body { font-family: "Courier New", monospace; font-size: 11px; color: #000; width: 74mm; margin: 0 auto; }
  h1 { font-size: 16px; text-align: center; margin: 0 0 2px; letter-spacing: .5px; }
  .center { text-align: center; }
  .muted { color: #333; }
  .rule { border-top: 1px dashed #000; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 2px 0; vertical-align: top; font-size: 10px; }
  th { text-align: left; border-bottom: 1px solid #000; }
  .num { text-align: right; white-space: nowrap; }
  .row { display: flex; justify-content: space-between; gap: 8px; padding: 1px 0; }
  .total { font-size: 14px; font-weight: bold; }
  .foot { text-align: center; margin-top: 8px; font-size: 10px; }
</style></head>
<body>
  <h1>${escapeHtml(receipt.business?.name || 'MyBiz')}</h1>
  ${receipt.business?.address ? `<div class="center muted">${escapeHtml(receipt.business.address)}</div>` : ''}
  ${receipt.business?.phone ? `<div class="center muted">${escapeHtml(receipt.business.phone)}</div>` : ''}
  ${receipt.business?.kraPin ? `<div class="center muted">PIN: ${escapeHtml(receipt.business.kraPin)}</div>` : ''}
  ${receipt.business?.receiptHeader ? `<div class="center" style="margin-top:4px">${escapeHtml(receipt.business.receiptHeader)}</div>` : ''}
  <div class="rule"></div>
  <div class="row"><span>Receipt</span><span>${escapeHtml(receipt.sale?.receiptNumber || '')}</span></div>
  <div class="row"><span>Sale</span><span>${escapeHtml(receipt.sale?.saleNumber || '')}</span></div>
  <div class="row"><span>Date</span><span>${escapeHtml(new Date(receipt.sale?.createdAt || Date.now()).toLocaleString('en-KE'))}</span></div>
  <div class="row"><span>Cashier</span><span>${escapeHtml(receipt.sale?.cashierName || '')}</span></div>
  <div class="row"><span>Customer</span><span>${escapeHtml(receipt.sale?.customerName || 'Walk-in')}</span></div>
  <div class="row"><span>Status</span><span>${escapeHtml(receipt.sale?.status === 'awaiting_payment' ? 'PAYMENT PENDING' : receipt.sale?.status === 'queued' ? 'QUEUED (OFFLINE)' : 'PAID')}</span></div>
  ${receipt.location?.name ? `<div class="row"><span>Branch</span><span>${escapeHtml(receipt.location.name)}</span></div>` : ''}
  <div class="rule"></div>
  <table>
    <thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Total</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="rule"></div>
  <div class="row"><span>Subtotal</span><span>${escapeHtml(money(receipt.totals?.subtotal, currency))}</span></div>
  ${Number(receipt.totals?.discountAmount) > 0 ? `<div class="row"><span>Discount</span><span>-${escapeHtml(money(receipt.totals.discountAmount, currency))}</span></div>` : ''}
  <div class="row"><span>${escapeHtml(receipt.business?.taxLabel || 'VAT')} (${Number(receipt.totals?.taxRate) || 0}%)</span><span>${escapeHtml(money(receipt.totals?.taxAmount, currency))}</span></div>
  <div class="row total"><span>TOTAL</span><span>${escapeHtml(money(receipt.totals?.totalAmount, currency))}</span></div>
  <div class="rule"></div>
  ${payments}
  ${refunds ? `<div class="rule"></div>${refunds}` : ''}
  ${Number(receipt.totals?.changeAmount) > 0 ? `<div class="row"><span>Change</span><span>${escapeHtml(money(receipt.totals.changeAmount, currency))}</span></div>` : ''}
  <div class="rule"></div>
  <div class="foot">${escapeHtml(receipt.business?.receiptFooter || 'Thank you for shopping with us.')}</div>
  <div class="foot">Powered by MyBiz</div>
</body></html>`;
}

export default function ReceiptDialog({ open, onOpenChange, receipt, saleId, onNewSale }) {
  const [downloading, setDownloading] = useState(false);
  const currency = receipt?.business?.currency || receipt?.sale?.currency || 'KES';
  const html = useMemo(() => receiptHtml(receipt), [receipt]);

  const handlePrint = () => {
    if (!receipt) return;
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.position = 'fixed';
    frame.style.right = '0';
    frame.style.bottom = '0';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    frame.srcdoc = html;
    frame.onload = () => {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch {
        toast.error('The browser blocked printing. Use Download PDF instead.');
      } finally {
        setTimeout(() => frame.remove(), 60000);
      }
    };
    document.body.appendChild(frame);
  };

  const handleDownload = async () => {
    if (!saleId) {
      toast.error('This offline receipt has no server copy yet. Sync the sale first.');
      return;
    }
    setDownloading(true);
    try {
      const response = await api.get(`/pos/sales/${saleId}/receipt.pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${receipt?.sale?.receiptNumber || receipt?.sale?.saleNumber || 'receipt'}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not download the receipt PDF');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ReceiptText className="h-5 w-5 text-primary" />
            Receipt
          </DialogTitle>
          <DialogDescription>
            {receipt?.sale?.status === 'awaiting_payment'
              ? 'Payment is still pending. The receipt updates once it is confirmed.'
              : 'Print for the customer or download a PDF copy.'}
          </DialogDescription>
        </DialogHeader>

        {receipt ? (
          <div className="mx-auto w-full max-w-[340px] overflow-hidden rounded-2xl bg-white shadow-lg ring-1 ring-slate-200">
            {/* Brand header */}
            <div className="bg-primary px-5 pb-5 pt-6 text-center text-primary-foreground">
              <p className="text-lg font-bold tracking-tight">{receipt.business?.name || 'MyBiz'}</p>
              {receipt.business?.address && (
                <p className="mt-1 text-xs opacity-80">{receipt.business.address}</p>
              )}
              <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[11px] opacity-80">
                {receipt.business?.phone && <span>{receipt.business.phone}</span>}
                {receipt.business?.kraPin && <span>PIN: {receipt.business.kraPin}</span>}
              </div>
              {receipt.business?.receiptHeader && (
                <p className="mt-2 text-[11px] italic opacity-90">{receipt.business.receiptHeader}</p>
              )}
            </div>

            {/* Status + meta */}
            <div className="px-5 pt-4">
              <div className="flex items-center justify-between">
                <span
                  className={cn(
                    'inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider',
                    receipt.sale?.status === 'awaiting_payment'
                      ? 'bg-amber-100 text-amber-800'
                      : receipt.sale?.status === 'queued'
                        ? 'bg-slate-200 text-slate-700'
                        : 'bg-emerald-100 text-emerald-800'
                  )}
                >
                  {receipt.sale?.status === 'awaiting_payment'
                    ? 'Payment pending'
                    : receipt.sale?.status === 'queued'
                      ? 'Offline · pending sync'
                      : 'Paid'}
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {receipt.sale?.receiptNumber || receipt.sale?.saleNumber}
                </span>
              </div>

              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Date</dt>
                  <dd className="text-right font-medium text-slate-700">
                    {new Date(receipt.sale?.createdAt || Date.now()).toLocaleString('en-KE', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Cashier</dt>
                  <dd className="truncate text-right font-medium text-slate-700">{receipt.sale?.cashierName}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Customer</dt>
                  <dd className="truncate text-right font-medium text-slate-700">{receipt.sale?.customerName || 'Walk-in'}</dd>
                </div>
                {receipt.location?.name && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Branch</dt>
                    <dd className="truncate text-right font-medium text-slate-700">{receipt.location.name}</dd>
                  </div>
                )}
              </dl>
            </div>

            <div className="mx-5 my-4 border-t border-dashed border-slate-200" />

            {/* Items */}
            <div className="space-y-2.5 px-5">
              {(receipt.items || []).map((item, index) => (
                <div key={`${item.name}-${index}`} className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-slate-900">
                      {item.name}
                      {item.variationName && (
                        <span className="text-slate-400"> · {item.variationName}</span>
                      )}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {item.quantity} × {money(item.unitPrice, currency)}
                      {Number(item.discountAmount) > 0 &&
                        ` · -${money(item.discountAmount, currency)} off`}
                    </p>
                  </div>
                  <span className="shrink-0 text-[13px] font-semibold tabular-nums text-slate-900">
                    {money(item.lineTotal, currency)}
                  </span>
                </div>
              ))}
            </div>

            <div className="mx-5 my-4 border-t border-dashed border-slate-200" />

            {/* Totals */}
            <div className="space-y-1.5 px-5 text-[12px]">
              <div className="flex justify-between text-slate-500">
                <span>Subtotal</span>
                <span className="tabular-nums">{money(receipt.totals?.subtotal, currency)}</span>
              </div>
              {Number(receipt.totals?.discountAmount) > 0 && (
                <div className="flex justify-between text-emerald-600">
                  <span>Discount</span>
                  <span className="tabular-nums">-{money(receipt.totals.discountAmount, currency)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-500">
                <span>
                  {receipt.business?.taxLabel || 'VAT'} ({Number(receipt.totals?.taxRate) || 0}%)
                </span>
                <span className="tabular-nums">{money(receipt.totals?.taxAmount, currency)}</span>
              </div>
              <div className="mt-2 flex items-baseline justify-between rounded-xl bg-primary/10 px-3 py-2.5">
                <span className="text-sm font-bold text-primary">TOTAL</span>
                <span className="text-lg font-extrabold tabular-nums text-primary">
                  {money(receipt.totals?.totalAmount, currency)}
                </span>
              </div>
            </div>

            {/* Payments */}
            <div className="mt-4 space-y-1.5 border-t border-slate-100 bg-slate-50/60 px-5 py-3 text-[12px]">
              {(receipt.payments || []).map((payment, index) => (
                <div key={`${payment.method}-${index}`} className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-slate-600">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-white text-[10px] font-bold uppercase text-slate-500 ring-1 ring-slate-200">
                      {paymentLabel(payment.method).slice(0, 1)}
                    </span>
                    {paymentLabel(payment.method)}
                    {payment.reference && (
                      <span className="text-[10px] text-slate-400">· {payment.reference}</span>
                    )}
                  </span>
                  <span className="font-semibold tabular-nums text-slate-800">
                    {money(payment.amount, currency)}
                  </span>
                </div>
              ))}
              {(receipt.refunds || []).map((refund) => (
                <div key={refund.refundId} className="flex justify-between text-red-600">
                  <span>Refund</span>
                  <span className="tabular-nums">-{money(refund.amount, currency)}</span>
                </div>
              ))}
              {Number(receipt.totals?.changeAmount) > 0 && (
                <div className="flex justify-between border-t border-dashed border-slate-200 pt-1.5 font-semibold text-slate-800">
                  <span>Change</span>
                  <span className="tabular-nums">{money(receipt.totals.changeAmount, currency)}</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 pb-5 pt-4 text-center">
              <p className="text-[12px] font-medium text-slate-600">
                {receipt.business?.receiptFooter || 'Thank you for shopping with us.'}
              </p>
              <p className="mt-1 text-[10px] uppercase tracking-widest text-slate-300">Powered by MyBiz</p>
            </div>
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">No receipt data available.</p>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="outline" onClick={() => onOpenChange?.(false)}>
            Close
          </Button>
          <div className="flex gap-2">
            {onNewSale && (
              <Button variant="secondary" onClick={onNewSale}>
                New sale
              </Button>
            )}
            <Button variant="outline" onClick={handleDownload} disabled={!saleId || downloading}>
              <Download className="mr-2 h-4 w-4" />
              {downloading ? 'Preparing…' : 'PDF'}
            </Button>
            <Button onClick={handlePrint} disabled={!receipt}>
              <Printer className="mr-2 h-4 w-4" />
              Print
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
