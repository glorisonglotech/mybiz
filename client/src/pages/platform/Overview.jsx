import React, { useEffect, useState } from 'react';
import { Building2, CreditCard, TrendingUp, AlertTriangle, Users } from 'lucide-react';
import platformApi from '@/lib/platformApi';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

const fmtKES = (n) =>
  new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(n || 0);

export default function PlatformOverview() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    platformApi
      .get('/platform/overview')
      .then((res) => setData(res.data))
      .catch((err) => setError(err.response?.data?.message || 'Failed to load overview'));
  }, []);

  if (error) return <p className="text-red-600">{error}</p>;
  if (!data) return <p className="text-slate-500">Loading…</p>;

  const kpis = [
    { label: 'Total Tenants', value: data.totalTenants, icon: Building2, tone: 'text-blue-600' },
    {
      label: 'Active / Suspended',
      value: `${data.tenantsByStatus?.active || 0} / ${data.tenantsByStatus?.suspended || 0}`,
      icon: Users,
      tone: 'text-emerald-600',
    },
    { label: 'Active Subscriptions', value: data.activeSubscriptions, icon: CreditCard, tone: 'text-violet-600' },
    { label: 'Platform GMV', value: fmtKES(data.platformGmv), icon: TrendingUp, tone: 'text-amber-600' },
    {
      label: 'Failed Daraja (24h)',
      value: data.failedDarajaCallbacks24h,
      icon: AlertTriangle,
      tone: data.failedDarajaCallbacks24h > 0 ? 'text-red-600' : 'text-slate-500',
    },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900">Platform Overview</h1>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpis.map(({ label, value, icon: Icon, tone }) => (
          <Card key={label}>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-slate-500">{label}</CardTitle>
              <Icon className={`h-4 w-4 ${tone}`} />
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold text-slate-900">{value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Tenant Signups</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {(data.recentSignups || []).map((t) => (
              <div key={t._id} className="flex items-center justify-between text-sm">
                <div>
                  <p className="font-medium text-slate-900">{t.name}</p>
                  <p className="text-slate-500">{t.subdomain ? `${t.subdomain}.mybiz.com` : '—'}</p>
                </div>
                <Badge variant={t.status === 'suspended' ? 'destructive' : 'secondary'}>{t.status}</Badge>
              </div>
            ))}
            {!data.recentSignups?.length && <p className="text-sm text-slate-500">No tenants yet.</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Platform Actions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {(data.recentAudit || []).map((a) => (
              <div key={a._id} className="text-sm">
                <p className="font-medium text-slate-900">{a.action}</p>
                <p className="text-slate-500">
                  {a.actorEmail || 'system'} · {new Date(a.createdAt).toLocaleString()}
                </p>
              </div>
            ))}
            {!data.recentAudit?.length && <p className="text-sm text-slate-500">No audit entries yet.</p>}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
