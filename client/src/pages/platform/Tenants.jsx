import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Ban, CheckCircle2, Settings2, UserCog, ExternalLink, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import platformApi from '@/lib/platformApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

const PLANS = ['free', 'trial', 'starter', 'pro', 'professional', 'business', 'enterprise'];
const STATUSES = ['active', 'suspended', 'trial', 'closed'];
const FEATURES = [
  ['pos', 'Point of Sale'],
  ['storefront', 'Storefront'],
  ['appointments', 'Appointments'],
  ['multiLocation', 'Multi-Location'],
  ['aiInsights', 'AI Insights'],
];

const statusBadge = (s) =>
  s === 'active' ? 'default' : s === 'suspended' ? 'destructive' : 'secondary';

export default function PlatformTenants() {
  const navigate = useNavigate();
  const [tenants, setTenants] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  const [statusTarget, setStatusTarget] = useState(null); // {tenant, next}
  const [statusReason, setStatusReason] = useState('');
  const [statusSaving, setStatusSaving] = useState(false);

  const [planTarget, setPlanTarget] = useState(null);
  const [planForm, setPlanForm] = useState({ plan: 'free', subscriptionExpiresAt: '', features: {} });
  const [planReason, setPlanReason] = useState('');
  const [planSaving, setPlanSaving] = useState(false);

  const [impersonateTarget, setImpersonateTarget] = useState(null);
  const [impersonateReadOnly, setImpersonateReadOnly] = useState(true);
  const [impersonateReason, setImpersonateReason] = useState('');
  const [impersonating, setImpersonating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: 20 };
      if (search) params.search = search;
      if (statusFilter !== 'all') params.status = statusFilter;
      if (planFilter !== 'all') params.plan = planFilter;
      const { data } = await platformApi.get('/platform/tenants', { params });
      setTenants(data.tenants);
      setTotal(data.total);
      setPages(data.pages);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load tenants');
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, planFilter]);

  useEffect(() => {
    const t = setTimeout(load, search ? 350 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  const openStatusDialog = (tenant, next) => {
    setStatusTarget({ tenant, next });
    setStatusReason('');
  };

  const confirmStatus = async () => {
    if (!statusReason.trim()) {
      toast.error('A reason is required');
      return;
    }
    setStatusSaving(true);
    try {
      await platformApi.patch(`/platform/tenants/${statusTarget.tenant.id}/status`, {
        status: statusTarget.next,
        reason: statusReason.trim(),
      });
      toast.success(`Tenant ${statusTarget.next === 'suspended' ? 'suspended' : 'updated'}`);
      setStatusTarget(null);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Update failed');
    } finally {
      setStatusSaving(false);
    }
  };

  const openPlanSheet = (tenant) => {
    setPlanTarget(tenant);
    setPlanForm({
      plan: tenant.plan || 'free',
      subscriptionExpiresAt: tenant.subscriptionExpiresAt
        ? new Date(tenant.subscriptionExpiresAt).toISOString().slice(0, 10)
        : '',
      features: { ...(tenant.features || {}) },
    });
    setPlanReason('');
  };

  const savePlan = async () => {
    setPlanSaving(true);
    try {
      await platformApi.patch(`/platform/tenants/${planTarget.id}/subscription`, {
        plan: planForm.plan,
        subscriptionExpiresAt: planForm.subscriptionExpiresAt || null,
        features: planForm.features,
        reason: planReason.trim() || undefined,
      });
      toast.success('Subscription updated');
      setPlanTarget(null);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Update failed');
    } finally {
      setPlanSaving(false);
    }
  };

  const startImpersonation = async () => {
    setImpersonating(true);
    try {
      const { data } = await platformApi.post(`/platform/tenants/${impersonateTarget.id}/impersonate`, {
        readOnly: impersonateReadOnly,
        reason: impersonateReason.trim() || undefined,
      });
      // Hand the short-lived tenant token to the tenant dashboard session.
      // The platform session stays in its own storage key so the admin can
      // return to /platform-admin after exiting impersonation.
      localStorage.setItem('token', data.token);
      toast.success(`Impersonating ${data.tenant.name} for 15 minutes`);
      window.location.href = data.dashboardUrl || '/dashboard';
    } catch (err) {
      toast.error(err.response?.data?.message || 'Impersonation failed');
      setImpersonating(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tenants</h1>
          <p className="text-sm text-slate-500">{total} businesses on the platform</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search name, subdomain, owner email…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="pl-8 w-72"
            />
          </div>
          <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
            <SelectTrigger className="w-36"><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={planFilter} onValueChange={(v) => { setPlanFilter(v); setPage(1); }}>
            <SelectTrigger className="w-36"><SelectValue placeholder="Plan" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All plans</SelectItem>
              {PLANS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Tenant</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Orders</th>
                  <th className="px-4 py-3">Staff</th>
                  <th className="px-4 py-3">Last activity</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">Loading…</td></tr>
                ) : tenants.length === 0 ? (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">No tenants found.</td></tr>
                ) : (
                  tenants.map((t) => (
                    <tr key={t.id} className="border-b last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{t.name}</p>
                        <p className="text-xs text-slate-500">
                          {t.subdomain ? `${t.subdomain}.mybiz.com` : 'no subdomain'}
                          {t.owner?.email ? ` · ${t.owner.email}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="outline">{t.plan}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={statusBadge(t.status)}>{t.status}</Badge>
                      </td>
                      <td className="px-4 py-3">{t.orderCount}</td>
                      <td className="px-4 py-3">{t.staffCount}</td>
                      <td className="px-4 py-3 text-slate-500">
                        {t.lastActivity ? new Date(t.lastActivity).toLocaleDateString() : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          {t.subdomain && (
                            <Button
                              variant="ghost" size="icon" title="Open storefront"
                              onClick={() => window.open(`http://${t.subdomain}.localhost:5173`, '_blank')}
                            >
                              <ExternalLink className="h-4 w-4" />
                            </Button>
                          )}
                          <Button variant="ghost" size="icon" title="Plan & features" onClick={() => openPlanSheet(t)}>
                            <Settings2 className="h-4 w-4" />
                          </Button>
                          {t.status === 'suspended' ? (
                            <Button variant="ghost" size="icon" title="Activate" onClick={() => openStatusDialog(t, 'active')}>
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            </Button>
                          ) : (
                            <Button variant="ghost" size="icon" title="Suspend" onClick={() => openStatusDialog(t, 'suspended')}>
                              <Ban className="h-4 w-4 text-red-600" />
                            </Button>
                          )}
                          <Button variant="ghost" size="icon" title="Impersonate (15m)" onClick={() => setImpersonateTarget(t)}>
                            <UserCog className="h-4 w-4 text-amber-600" />
                          </Button>
                        </div>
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

      {/* Suspend / Activate */}
      <Dialog open={Boolean(statusTarget)} onOpenChange={(o) => !o && setStatusTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{statusTarget?.next === 'suspended' ? 'Suspend' : 'Activate'} tenant</DialogTitle>
            <DialogDescription>
              {statusTarget?.tenant.name} — {statusTarget?.next === 'suspended'
                ? 'suspension takes effect immediately on the API and storefront.'
                : 'the tenant will regain full access.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="status-reason">Reason (required, audited)</Label>
            <Textarea
              id="status-reason"
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="e.g. Non-payment, abuse report, verification pending…"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStatusTarget(null)}>Cancel</Button>
            <Button
              variant={statusTarget?.next === 'suspended' ? 'destructive' : 'default'}
              onClick={confirmStatus}
              disabled={statusSaving}
            >
              {statusSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Plan & features */}
      <Sheet open={Boolean(planTarget)} onOpenChange={(o) => !o && setPlanTarget(null)}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Plan & Feature Flags</SheetTitle>
            <SheetDescription>{planTarget?.name}</SheetDescription>
          </SheetHeader>
          <div className="mt-6 space-y-5">
            <div className="space-y-2">
              <Label>Plan tier</Label>
              <Select value={planForm.plan} onValueChange={(v) => setPlanForm({ ...planForm, plan: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PLANS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="expires">Subscription expires at</Label>
              <Input
                id="expires"
                type="date"
                value={planForm.subscriptionExpiresAt}
                onChange={(e) => setPlanForm({ ...planForm, subscriptionExpiresAt: e.target.value })}
              />
            </div>
            <div className="space-y-3">
              <Label>Feature entitlements</Label>
              {FEATURES.map(([key, label]) => (
                <div key={key} className="flex items-center justify-between">
                  <span className="text-sm">{label}</span>
                  <Switch
                    checked={Boolean(planForm.features[key])}
                    onCheckedChange={(v) => setPlanForm({ ...planForm, features: { ...planForm.features, [key]: v } })}
                  />
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <Label htmlFor="plan-reason">Reason (optional, audited)</Label>
              <Textarea id="plan-reason" value={planReason} onChange={(e) => setPlanReason(e.target.value)} />
            </div>
            <Button className="w-full" onClick={savePlan} disabled={planSaving}>
              {planSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save changes
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Impersonate */}
      <Dialog open={Boolean(impersonateTarget)} onOpenChange={(o) => !o && setImpersonateTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Impersonate tenant</DialogTitle>
            <DialogDescription>
              Start a 15-minute support session inside {impersonateTarget?.name}. The action is written to the
              platform audit log.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <Label htmlFor="ro">Read-only mode</Label>
              <Switch id="ro" checked={impersonateReadOnly} onCheckedChange={setImpersonateReadOnly} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="imp-reason">Reason (optional, audited)</Label>
              <Textarea
                id="imp-reason"
                value={impersonateReason}
                onChange={(e) => setImpersonateReason(e.target.value)}
                placeholder="e.g. Support ticket #42 — investigating POS receipt issue"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImpersonateTarget(null)}>Cancel</Button>
            <Button onClick={startImpersonation} disabled={impersonating}>
              {impersonating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Start session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
