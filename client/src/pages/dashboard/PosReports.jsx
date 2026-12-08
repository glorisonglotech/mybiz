import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  BarChart3,
  Clock,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
  Users,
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

const paymentLabel = (method) =>
  ({ cash: 'Cash', mpesa: 'M-Pesa', card: 'Card', bank: 'Bank', other: 'Other' }[method] || method);

const riskStyle = {
  low: 'bg-secondary text-secondary-foreground',
  medium: 'bg-amber-100 text-amber-900',
  high: 'bg-red-100 text-red-800',
  critical: 'bg-red-600 text-white',
};

export default function PosReports() {
  const { user } = useAuth();
  const canView =
    user?.permissions?.canViewPOSReports ??
    ['super_admin', 'admin', 'manager'].includes(user?.role);

  const [from, setFrom] = useState(() => localDate(new Date(Date.now() - 6 * 86400000)));
  const [to, setTo] = useState(() => localDate(new Date()));
  const [locationId, setLocationId] = useState('all');
  const [locations, setLocations] = useState([]);

  const [summary, setSummary] = useState(null);
  const [audit, setAudit] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!canView) {
        setLoading(false);
        return;
      }
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const params = {
          from,
          to,
          ...(locationId !== 'all' ? { locationId } : {}),
        };
        const [summaryResponse, auditResponse] = await Promise.all([
          api.get('/pos/reports/summary', { params }),
          api.get('/pos/audit', { params: { from, to, limit: 25 } }),
        ]);
        setSummary(summaryResponse.data);
        setAudit(auditResponse.data.logs || []);
      } catch (error) {
        toast.error(error.response?.data?.message || 'Could not load the POS report');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canView, from, to, locationId]
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    api
      .get('/locations')
      .then(({ data }) => setLocations(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  const totals = summary?.totals || {};
  const maxDay = useMemo(
    () => Math.max(...(summary?.byDay || []).map((row) => Number(row.sales) || 0), 1),
    [summary]
  );
  const maxHour = useMemo(
    () => Math.max(...(summary?.byHour || []).map((row) => Number(row.sales) || 0), 1),
    [summary]
  );
  const methodTotal = useMemo(
    () => (summary?.methods || []).reduce((sum, row) => sum + (Number(row.amount) || 0), 0),
    [summary]
  );

  if (!canView) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Lock className="h-5 w-5" /> POS reports are restricted
          </CardTitle>
          <CardDescription>
            Your role does not include “View POS reports”. Ask an administrator to grant it.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
            POS reports
          </h1>
          <p className="mt-1 text-muted-foreground">
            Sales, tender mix, product performance and a complete till audit trail.
          </p>
        </div>
        <Button variant="outline" onClick={() => load({ silent: true })} disabled={refreshing}>
          <RefreshCw className={cn('mr-2 h-4 w-4', refreshing && 'animate-spin')} />
          Refresh
        </Button>
      </div>

      <Card>
        <CardContent className="grid gap-3 pt-6 sm:grid-cols-3">
          <div className="grid gap-2">
            <Label htmlFor="report-from">From</Label>
            <Input id="report-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="report-to">To</Label>
            <Input id="report-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label>Branch</Label>
            <Select value={locationId} onValueChange={setLocationId}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All branches</SelectItem>
                {locations.map((location) => (
                  <SelectItem key={location._id} value={String(location._id)}>
                    {location.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Building the report…
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: 'Gross sales', value: formatMoney(totals.grossSales) },
              { label: 'Net sales', value: formatMoney(totals.netSales) },
              { label: 'Transactions', value: (totals.transactions || 0).toLocaleString() },
              { label: 'Average sale', value: formatMoney(totals.averageSale) },
              { label: 'Tax collected', value: formatMoney(totals.tax) },
              { label: 'Discounts', value: formatMoney(totals.discounts) },
              { label: 'Refunds', value: formatMoney(totals.refunds) },
              { label: 'Units sold', value: Number(totals.units || 0).toLocaleString() },
            ].map((item) => (
              <Card key={item.label}>
                <CardHeader className="pb-2">
                  <CardDescription>{item.label}</CardDescription>
                  <CardTitle className="text-2xl">{item.value}</CardTitle>
                </CardHeader>
              </Card>
            ))}
          </div>

          {Number(totals.awaitingPayment) > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {formatMoney(totals.awaitingPayment)} is still awaiting payment and is not counted as revenue.
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <BarChart3 className="h-5 w-5" /> Daily sales
                </CardTitle>
                <CardDescription>Gross sales per day in the selected range.</CardDescription>
              </CardHeader>
              <CardContent>
                {(summary?.byDay || []).length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">No sales in this range.</p>
                ) : (
                  <div className="flex h-44 items-end gap-2">
                    {(summary.byDay || []).map((row) => (
                      <div key={row.date} className="flex min-w-0 flex-1 flex-col items-center gap-2">
                        <div className="flex w-full flex-1 items-end">
                          <div
                            className="w-full rounded-t-md bg-primary/80 transition-all hover:bg-primary"
                            style={{ height: `${Math.max((Number(row.sales) / maxDay) * 100, 2)}%` }}
                            title={`${row.date}: ${formatMoney(row.sales)} · ${row.count} sales`}
                          />
                        </div>
                        <span className="w-full truncate text-center text-[10px] text-muted-foreground">
                          {String(row.date).slice(5)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <RotateCcw className="h-5 w-5" /> Payment methods
                </CardTitle>
                <CardDescription>How customers paid, including split tenders.</CardDescription>
              </CardHeader>
              <CardContent>
                {(summary?.methods || []).length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">No settled payments yet.</p>
                ) : (
                  <div className="space-y-4">
                    {(summary.methods || []).map((row) => {
                      const share = methodTotal > 0 ? (Number(row.amount) / methodTotal) * 100 : 0;
                      return (
                        <div key={row.method}>
                          <div className="mb-1 flex items-center justify-between text-sm">
                            <span className="font-medium">{paymentLabel(row.method)}</span>
                            <span>{formatMoney(row.amount)}</span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-secondary">
                            <div className="h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {row.count} payment(s) · {share.toFixed(1)}% of tendered
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Top products</CardTitle>
                <CardDescription>Ranked by revenue in the selected range.</CardDescription>
              </CardHeader>
              <CardContent>
                {(summary?.topProducts || []).length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">No product sales yet.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Product</TableHead>
                        <TableHead className="text-right">Qty</TableHead>
                        <TableHead className="text-right">Revenue</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(summary.topProducts || []).map((row) => (
                        <TableRow key={String(row.productId)}>
                          <TableCell className="font-medium">{row.name}</TableCell>
                          <TableCell className="text-right">{row.quantity}</TableCell>
                          <TableCell className="text-right">{formatMoney(row.revenue)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Clock className="h-5 w-5" /> Sales by hour
                </CardTitle>
                <CardDescription>Nairobi time — useful for staffing the till.</CardDescription>
              </CardHeader>
              <CardContent>
                {(summary?.byHour || []).length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">No sales yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {(summary.byHour || []).map((row) => (
                      <div key={row.hour} className="flex items-center gap-3 text-xs">
                        <span className="w-12 shrink-0 text-muted-foreground">
                          {String(row.hour).padStart(2, '0')}:00
                        </span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${Math.max((Number(row.sales) / maxHour) * 100, 1)}%` }}
                          />
                        </div>
                        <span className="w-24 text-right">{formatMoney(row.sales)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-5 w-5" /> By cashier
                </CardTitle>
                <CardDescription>Who sold what, for coaching and accountability.</CardDescription>
              </CardHeader>
              <CardContent>
                {(summary?.byCashier || []).length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">No cashier activity.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Cashier</TableHead>
                        <TableHead className="text-right">Sales</TableHead>
                        <TableHead className="text-right">Revenue</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(summary.byCashier || []).map((row) => (
                        <TableRow key={String(row.cashierId)}>
                          <TableCell className="font-medium">{row.name || 'Unknown'}</TableCell>
                          <TableCell className="text-right">{row.count}</TableCell>
                          <TableCell className="text-right">{formatMoney(row.sales)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp className="h-5 w-5" /> By branch
                </CardTitle>
                <CardDescription>Multi-location performance at a glance.</CardDescription>
              </CardHeader>
              <CardContent>
                {(summary?.byLocation || []).length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">No branch activity.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Branch</TableHead>
                        <TableHead className="text-right">Sales</TableHead>
                        <TableHead className="text-right">Revenue</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(summary.byLocation || []).map((row) => (
                        <TableRow key={String(row.locationId)}>
                          <TableCell className="font-medium">{row.name}</TableCell>
                          <TableCell className="text-right">{row.count}</TableCell>
                          <TableCell className="text-right">{formatMoney(row.sales)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5" /> POS audit trail
              </CardTitle>
              <CardDescription>
                Every sale, refund, void, register event and settings change, newest first.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {audit.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">No POS activity in this range.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Time</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead>Risk</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {audit.map((log) => (
                      <TableRow key={log._id}>
                        <TableCell className="text-sm">
                          {new Date(log.timestamp).toLocaleString('en-KE')}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{log.action}</TableCell>
                        <TableCell className="max-w-md whitespace-normal text-sm">{log.description}</TableCell>
                        <TableCell>
                          <Badge className={riskStyle[log.riskLevel] || riskStyle.low}>
                            {log.riskLevel || 'low'}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
