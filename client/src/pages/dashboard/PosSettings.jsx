import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertCircle,
  CheckCircle,
  Copy,
  Loader2,
  Percent,
  Receipt,
  Save,
  Settings2,
  Smartphone,
  Store,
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
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/context/AuthContext';
import api from '@/lib/api';

const DEFAULT_SETTINGS = {
  enabled: true,
  requireOpenSession: false,
  taxInclusive: true,
  allowPriceOverride: false,
  receiptHeader: '',
  receiptFooter: 'Thank you for shopping with us.',
  showLogoOnReceipt: true,
  lowStockAlerts: true,
  autoCreateOrder: true,
  defaultRegisterId: '',
};

function SettingRow({ title, description, checked, onCheckedChange, disabled }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b py-4 last:border-b-0">
      <div>
        <p className="font-medium text-foreground">{title}</p>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Switch
        checked={Boolean(checked)}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        aria-label={title}
      />
    </div>
  );
}

export default function PosSettings() {
  const { user } = useAuth();
  const canManage =
    user?.permissions?.canManagePOSSettings ??
    ['super_admin', 'admin'].includes(user?.role);

  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [business, setBusiness] = useState(null);
  const [registers, setRegisters] = useState([]);
  const [mpesaConfigured, setMpesaConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [settingsResponse, registerResponse] = await Promise.all([
        api.get('/pos/settings'),
        api.get('/pos/registers'),
      ]);
      setSettings({ ...DEFAULT_SETTINGS, ...(settingsResponse.data.settings || {}) });
      setBusiness(settingsResponse.data.business || null);
      setMpesaConfigured(Boolean(settingsResponse.data.mpesaConfigured));
      setRegisters(registerResponse.data.registers || []);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not load POS settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const update = (field, value) => {
    setSettings((current) => ({ ...current, [field]: value }));
  };

  const save = async () => {
    if (!canManage) return;
    setSaving(true);
    try {
      const { data } = await api.put('/pos/settings', {
        enabled: settings.enabled,
        requireOpenSession: settings.requireOpenSession,
        taxInclusive: settings.taxInclusive,
        allowPriceOverride: settings.allowPriceOverride,
        receiptHeader: settings.receiptHeader,
        receiptFooter: settings.receiptFooter,
        showLogoOnReceipt: settings.showLogoOnReceipt,
        lowStockAlerts: settings.lowStockAlerts,
        autoCreateOrder: settings.autoCreateOrder,
        defaultRegisterId: settings.defaultRegisterId || '',
      });
      setSettings({ ...DEFAULT_SETTINGS, ...(data.settings || {}) });
      toast.success('POS settings saved');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not save POS settings');
    } finally {
      setSaving(false);
    }
  };

  const storefrontUrl = business?.subdomain ? `https://${business.subdomain}.mybiz.com` : '';

  const copyUrl = async () => {
    if (!storefrontUrl) return;
    try {
      await navigator.clipboard.writeText(storefrontUrl);
      toast.success('Storefront link copied');
    } catch {
      toast.error('Could not copy the link');
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading POS settings…
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
            POS settings
          </h1>
          <p className="mt-1 text-muted-foreground">
            Control how the till behaves, what receipts say, and where your business lives online.
          </p>
        </div>
        {canManage && (
          <Button onClick={save} disabled={saving}>
            <Save className="mr-2 h-4 w-4" />
            {saving ? 'Saving…' : 'Save settings'}
          </Button>
        )}
      </div>

      {!canManage && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>Your role can view these settings but not change them. Ask an administrator for “Manage POS settings”.</p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Settings2 className="h-5 w-5" /> Till behaviour
            </CardTitle>
            <CardDescription>How cashiers interact with the POS terminal.</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <SettingRow
              title="Enable the POS"
              description="Turn the terminal off without deleting any sales or registers."
              checked={settings.enabled}
              onCheckedChange={(value) => update('enabled', value)}
              disabled={!canManage}
            />
            <SettingRow
              title="Require an open register session"
              description="Cashiers must open a shift with a float before taking payments."
              checked={settings.requireOpenSession}
              onCheckedChange={(value) => update('requireOpenSession', value)}
              disabled={!canManage}
            />
            <SettingRow
              title="Prices include tax"
              description="Shelf prices already contain VAT; tax is extracted from each line."
              checked={settings.taxInclusive}
              onCheckedChange={(value) => update('taxInclusive', value)}
              disabled={!canManage}
            />
            <SettingRow
              title="Allow price override"
              description="When on, staff who also hold the override permission can change a line price at the till."
              checked={settings.allowPriceOverride}
              onCheckedChange={(value) => update('allowPriceOverride', value)}
              disabled={!canManage}
            />
            <SettingRow
              title="Low-stock alerts"
              description="Warn the till when a sale drops a product to its reorder level."
              checked={settings.lowStockAlerts}
              onCheckedChange={(value) => update('lowStockAlerts', value)}
              disabled={!canManage}
            />
            <SettingRow
              title="Create an order for every sale"
              description="Keep the Orders module in step with POS revenue and fulfilment."
              checked={settings.autoCreateOrder}
              onCheckedChange={(value) => update('autoCreateOrder', value)}
              disabled={!canManage}
            />
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Receipt className="h-5 w-5" /> Receipt branding
              </CardTitle>
              <CardDescription>Printed on the 80&nbsp;mm thermal receipt and PDF.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="receipt-header">Header line</Label>
                <Input
                  id="receipt-header"
                  value={settings.receiptHeader || ''}
                  onChange={(event) => update('receiptHeader', event.target.value)}
                  placeholder="e.g. Mombasa Road Branch · 07XX XXX XXX"
                  maxLength={200}
                  disabled={!canManage}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="receipt-footer">Footer message</Label>
                <Textarea
                  id="receipt-footer"
                  value={settings.receiptFooter || ''}
                  onChange={(event) => update('receiptFooter', event.target.value)}
                  placeholder="Thank you for shopping with us."
                  maxLength={300}
                  disabled={!canManage}
                />
              </div>
              <SettingRow
                title="Show the business logo"
                description="Print the logo when one is set on the business profile."
                checked={settings.showLogoOnReceipt}
                onCheckedChange={(value) => update('showLogoOnReceipt', value)}
                disabled={!canManage}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Percent className="h-5 w-5" /> Tax & currency
              </CardTitle>
              <CardDescription>Managed on the business profile and applied to every sale.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Tax</p>
                <p className="text-lg font-semibold">
                  {business?.taxLabel || 'VAT'} {Number(business?.taxRate) || 0}%
                </p>
                <p className="text-xs text-muted-foreground">
                  {business?.taxEnabled === false ? 'Tax is currently disabled' : 'Applied to taxable products'}
                </p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Currency</p>
                <p className="text-lg font-semibold">{business?.currency || 'KES'}</p>
                <p className="text-xs text-muted-foreground">Used on receipts and reports</p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Store className="h-5 w-5" /> Your MyBiz address
            </CardTitle>
            <CardDescription>
              Created from your business name at registration. It is isolated from every other tenant.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {storefrontUrl ? (
              <>
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-secondary px-4 py-3 font-mono text-sm">
                  <span className="min-w-0 flex-1 truncate">{storefrontUrl}</span>
                  <Button size="sm" variant="outline" onClick={copyUrl} aria-label="Copy storefront link">
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">
                  Sign in at this address to work inside this business only. Custom domains can be attached by the platform administrator.
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No subdomain is assigned to this business yet.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Smartphone className="h-5 w-5" /> M-Pesa
            </CardTitle>
            <CardDescription>Daraja STK Push for till payments.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Badge variant={mpesaConfigured ? 'default' : 'secondary'} className="gap-1">
              {mpesaConfigured ? <CheckCircle className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
              {mpesaConfigured ? 'Configured' : 'Not configured'}
            </Badge>
            <p className="text-sm text-muted-foreground">
              {mpesaConfigured
                ? 'Cashiers can request payment to the customer’s phone. The sale stays “awaiting payment” until Safaricom confirms it, and the callback is verified before revenue is recognised.'
                : 'Add your Safaricom Daraja credentials and callback URL on the server to enable M-Pesa. The till will only offer cash, card and bank until then.'}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Default register</CardTitle>
          <CardDescription>
            Sales without an explicit register fall back to this one (when it is active).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Select
            value={settings.defaultRegisterId ? String(settings.defaultRegisterId) : 'none'}
            onValueChange={(value) => update('defaultRegisterId', value === 'none' ? '' : value)}
            disabled={!canManage}
          >
            <SelectTrigger className="w-full sm:max-w-sm">
              <SelectValue placeholder="No default register" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No default register</SelectItem>
              {registers
                .filter((register) => register.status === 'active')
                .map((register) => (
                  <SelectItem key={register._id} value={String(register._id)}>
                    {register.name} · {register.location?.name || 'Branch'}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {canManage && (
        <div className="flex justify-end">
          <Button onClick={save} disabled={saving}>
            <Save className="mr-2 h-4 w-4" />
            {saving ? 'Saving…' : 'Save settings'}
          </Button>
        </div>
      )}
    </div>
  );
}
