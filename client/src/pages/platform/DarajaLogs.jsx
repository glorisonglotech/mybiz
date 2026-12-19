import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import platformApi from '@/lib/platformApi';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const statusBadge = (log) => {
  const s = (log.status || '').toLowerCase();
  if (s === 'success' || log.resultCode === 0) return 'default';
  if (s === 'failed' || (log.resultCode !== undefined && log.resultCode !== 0)) return 'destructive';
  return 'secondary';
};

export default function PlatformDarajaLogs() {
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [status, setStatus] = useState('all');
  const [loading, setLoading] = useState(true);
  const [requerying, setRequerying] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: 25 };
      if (status !== 'all') params.status = status;
      const { data } = await platformApi.get('/platform/payments/daraja-logs', { params });
      setLogs(data.logs);
      setTotal(data.total);
      setPages(data.pages);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load Daraja logs');
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    load();
  }, [load]);

  const requery = async (log) => {
    setRequerying(log._id);
    try {
      const { data } = await platformApi.post(`/platform/payments/daraja-logs/${log._id}/requery`);
      toast.success(`Re-query result: ${data.log.status} (${data.log.resultDesc || data.log.resultCode})`);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Re-query failed');
    } finally {
      setRequerying(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">M-Pesa Daraja Monitor</h1>
          <p className="text-sm text-slate-500">{total} transactions across all tenants</p>
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <SelectTrigger className="w-44"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
            <SelectItem value="failed">Failed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Tenant</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Checkout ID</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Result</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-500">Loading…</td></tr>
                ) : logs.length === 0 ? (
                  <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-500">No transactions found.</td></tr>
                ) : (
                  logs.map((log) => (
                    <tr key={log._id} className="border-b last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-3 whitespace-nowrap">
                        {log.createdAt ? new Date(log.createdAt).toLocaleString() : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium">{log.businessId?.name || '—'}</p>
                        <p className="text-xs text-slate-500">{log.businessId?.subdomain || ''}</p>
                      </td>
                      <td className="px-4 py-3">{log.phone || '—'}</td>
                      <td className="px-4 py-3">{log.amount?.toLocaleString() ?? '—'}</td>
                      <td className="px-4 py-3 font-mono text-xs">{log.checkoutRequestID || '—'}</td>
                      <td className="px-4 py-3"><Badge variant={statusBadge(log)}>{log.status || 'Unknown'}</Badge></td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {log.resultDesc || (log.resultCode ?? '—')}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="outline" size="sm"
                          disabled={!log.checkoutRequestID || requerying === log._id}
                          onClick={() => requery(log)}
                        >
                          {requerying === log._id
                            ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                            : <RefreshCw className="mr-1 h-3.5 w-3.5" />}
                          Re-query STK
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {pages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-slate-500">Page {page} of {pages}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        </div>
      )}
    </div>
  );
}
