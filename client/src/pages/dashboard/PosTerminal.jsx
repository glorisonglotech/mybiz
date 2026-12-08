import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Barcode,
  Banknote,
  CheckCircle,
  CloudOff,
  CreditCard,
  Loader2,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Smartphone,
  Trash2,
  Unlock,
  UserPlus,
  WifiOff,
  X,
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
import { Textarea } from '@/components/ui/textarea';
import ReceiptDialog from '@/components/pos/ReceiptDialog';
import { useAuth } from '@/context/AuthContext';
import api from '@/lib/api';
import {
  cacheBootstrap,
  countQueuedSales,
  isOfflineError,
  listQueuedSales,
  queueSale,
  readBootstrapCache,
  syncQueuedSales,
} from '@/lib/posOffline';
import { cn } from '@/lib/utils';

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

const formatMoney = (value, currency = 'KES') =>
  `${currency} ${round2(value).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const PAYMENT_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'mpesa', label: 'M-Pesa' },
  { value: 'card', label: 'Card' },
  { value: 'bank', label: 'Bank transfer' },
  { value: 'other', label: 'Other' },
];

/**
 * Mirrors the server's tax maths so the cashier sees the right total before
 * the sale is sent. The server remains authoritative and may still reject.
 */
function computeTotals(cart, { taxRate = 0, taxEnabled = true, taxInclusive = true }, cartDiscount = 0) {
  const rate = taxEnabled === false ? 0 : Number(taxRate) || 0;
  const lines = cart.map((line) => {
    const gross = Math.max(
      Math.round((Number(line.unitPrice) || 0) * 100) * (Number(line.quantity) || 0) -
        Math.round((Number(line.discountAmount) || 0) * 100),
      0
    );
    return { gross, taxable: line.taxable !== false };
  });

  const grossTotal = lines.reduce((sum, line) => sum + line.gross, 0);
  const cartDiscountCents = Math.min(Math.max(Math.round((Number(cartDiscount) || 0) * 100), 0), grossTotal);

  let allocated = 0;
  let subtotal = 0;
  let tax = 0;
  lines.forEach((line, index) => {
    const share =
      index === lines.length - 1
        ? cartDiscountCents - allocated
        : grossTotal > 0
          ? Math.round((cartDiscountCents * line.gross) / grossTotal)
          : 0;
    allocated += share;
    const netGross = Math.max(line.gross - share, 0);
    if (line.taxable && rate > 0) {
      const lineTax =
        taxInclusive !== false
          ? Math.round((netGross * rate) / (100 + rate))
          : Math.round((netGross * rate) / 100);
      tax += lineTax;
      subtotal += taxInclusive !== false ? netGross - lineTax : netGross;
    } else {
      subtotal += netGross;
    }
  });

  return {
    subtotal: subtotal / 100,
    discountAmount: (cart.reduce((sum, line) => sum + Math.round((Number(line.discountAmount) || 0) * 100), 0) + cartDiscountCents) / 100,
    taxAmount: tax / 100,
    totalAmount: (subtotal + tax) / 100,
  };
}

function emptyPayment(amount = '') {
  return { method: 'cash', amount: String(amount), phone: '', reference: '' };
}

export default function PosTerminal() {
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const [business, setBusiness] = useState(null);
  const [settings, setSettings] = useState({});
  const [permissions, setPermissions] = useState({});
  const [mpesaConfigured, setMpesaConfigured] = useState(false);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [locations, setLocations] = useState([]);
  const [registers, setRegisters] = useState([]);
  const [openSessions, setOpenSessions] = useState([]);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [scanning, setScanning] = useState(false);
  const barcodeRef = useRef(null);

  const [cart, setCart] = useState([]);
  const [discount, setDiscount] = useState('');
  const [customer, setCustomer] = useState(null);
  const [registerId, setRegisterId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [notes, setNotes] = useState('');

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [payments, setPayments] = useState([emptyPayment()]);
  const [checkoutKey, setCheckoutKey] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [receipt, setReceipt] = useState(null);
  const [receiptSaleId, setReceiptSaleId] = useState(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [pendingSale, setPendingSale] = useState(null);
  const [checkingPayment, setCheckingPayment] = useState(false);

  const [customerOpen, setCustomerOpen] = useState(false);
  const [customerTerm, setCustomerTerm] = useState('');
  const [customers, setCustomers] = useState([]);
  const [customerLoading, setCustomerLoading] = useState(false);
  const [newCustomer, setNewCustomer] = useState({ name: '', phone: '', email: '' });
  const [creatingCustomer, setCreatingCustomer] = useState(false);

  const [variantProduct, setVariantProduct] = useState(null);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [openingFloat, setOpeningFloat] = useState('0');
  const [openingSession, setOpeningSession] = useState(false);

  const [barcodeOpen, setBarcodeOpen] = useState(false);
  const [barcodeProductId, setBarcodeProductId] = useState('');
  const [barcodeValue, setBarcodeValue] = useState('');
  const [savingBarcode, setSavingBarcode] = useState(false);

  const [queueCount, setQueueCount] = useState(0);
  const [queueOpen, setQueueOpen] = useState(false);
  const [queuedSales, setQueuedSales] = useState([]);
  const [syncing, setSyncing] = useState(false);

  const applyBootstrap = useCallback((data) => {
    setBusiness(data.business || null);
    setSettings(data.settings || {});
    setPermissions(data.permissions || {});
    setMpesaConfigured(Boolean(data.mpesaConfigured));
    setProducts(data.products || []);
    setCategories(data.categories || []);
    setLocations(data.locations || []);
    setRegisters(data.registers || []);
    setOpenSessions(data.openSessions || []);

    const preferredRegister =
      (data.registers || []).find((row) => String(row._id) === String(data.settings?.defaultRegisterId)) ||
      (data.registers || [])[0];
    setRegisterId((current) => current || (preferredRegister ? String(preferredRegister._id) : ''));
    setLocationId((current) => {
      if (current) return current;
      if (preferredRegister?.locationId) return String(preferredRegister.locationId);
      return data.locations?.[0] ? String(data.locations[0]._id) : '';
    });
  }, []);

  const refreshQueueCount = useCallback(async () => {
    setQueueCount(await countQueuedSales());
  }, []);

  const loadBootstrap = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const { data } = await api.get('/pos/bootstrap');
        applyBootstrap(data);
        setOffline(false);
        await cacheBootstrap(data, data.business?.id || user?.businessId);
      } catch (error) {
        const cached = await readBootstrapCache(user?.businessId);
        if (cached) {
          applyBootstrap(cached.data);
          setOffline(true);
          if (!silent) {
            toast.warning(`Offline — showing catalog cached ${new Date(cached.cachedAt).toLocaleString()}`);
          }
        } else if (!silent) {
          toast.error(error.response?.data?.message || 'Could not load the POS terminal');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
        refreshQueueCount();
      }
    },
    [applyBootstrap, refreshQueueCount, user?.businessId]
  );

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    const handleOnline = async () => {
      setOffline(false);
      loadBootstrap({ silent: true });
      try {
        const queued = await listQueuedSales();
        if (queued.length === 0) return;
        const result = await syncQueuedSales(api);
        await refreshQueueCount();
        if (result.synced + result.duplicates > 0) {
          toast.success(`Back online — ${result.synced} offline sale(s) synced`);
          loadBootstrap({ silent: true });
        }
        if (result.conflicts + result.failed > 0) {
          toast.warning(`${result.conflicts + result.failed} offline sale(s) need attention`);
        }
      } catch {
        // The queue stays on the device; the cashier can retry from the banner.
      }
    };
    const handleOffline = () => setOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [loadBootstrap, refreshQueueCount]);

  const canOverridePrice =
    permissions.canOverridePosPrice === true && settings.allowPriceOverride === true;

  const activeSession = useMemo(
    () => openSessions.find((session) => String(session.registerId) === String(registerId)) || null,
    [openSessions, registerId]
  );

  const selectedRegister = useMemo(
    () => registers.find((register) => String(register._id) === String(registerId)) || null,
    [registers, registerId]
  );

  const totals = useMemo(
    () =>
      computeTotals(
        cart,
        {
          taxRate: business?.taxRate || 0,
          taxEnabled: business?.taxEnabled !== false,
          taxInclusive: settings.taxInclusive !== false,
        },
        discount
      ),
    [cart, discount, business, settings.taxInclusive]
  );

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((product) => {
      const matchesCategory = category === 'all' || product.category === category;
      const matchesTerm =
        !term ||
        String(product.name || '').toLowerCase().includes(term) ||
        String(product.sku || '').toLowerCase().includes(term) ||
        String(product.barcode || '').toLowerCase().includes(term);
      return matchesCategory && matchesTerm;
    });
  }, [products, search, category]);

  const addItem = useCallback(
    (product, variation = null) => {
      const key = `${product._id}:${variation?._id || ''}`;
      const stock = product.trackInventory === false
        ? Infinity
        : Number(variation ? variation.stockQuantity : product.availableStock ?? product.stockQuantity) || 0;

      setCart((current) => {
        const existing = current.find((line) => line.key === key);
        if (existing) {
          if (existing.quantity + 1 > stock) {
            toast.error(`Only ${stock} of ${product.name} available`);
            return current;
          }
          return current.map((line) =>
            line.key === key ? { ...line, quantity: line.quantity + 1 } : line
          );
        }
        if (stock <= 0 && product.trackInventory !== false) {
          toast.error(`${product.name} is out of stock`);
          return current;
        }
        return [
          ...current,
          {
            key,
            productId: product._id,
            variationId: variation?._id || null,
            variationName: variation?.name || null,
            name: product.name,
            sku: variation?.sku || product.sku,
            basePrice: round2(variation?.price ?? product.price),
            unitPrice: round2(variation?.price ?? product.price),
            quantity: 1,
            stock,
            taxable: product.taxable !== false,
            trackInventory: product.trackInventory !== false,
          },
        ];
      });
      setVariantProduct(null);
    },
    []
  );

  const changeQuantity = (key, next) => {
    setCart((current) =>
      current
        .map((line) => {
          if (line.key !== key) return line;
          const quantity = Math.max(Number(next) || 0, 0);
          if (quantity > line.stock) {
            toast.error(`Only ${line.stock} of ${line.name} available`);
            return line;
          }
          return { ...line, quantity };
        })
        .filter((line) => line.quantity > 0)
    );
  };

  const handleBarcode = async (event) => {
    event.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;

    const upper = code.toUpperCase();
    const local = products.find(
      (product) =>
        String(product.barcode || '').toUpperCase() === upper ||
        String(product.sku || '').toUpperCase() === upper ||
        (product.variations || []).some(
          (variation) =>
            String(variation.barcode || '').toUpperCase() === upper ||
            String(variation.sku || '').toUpperCase() === upper
        )
    );

    if (local) {
      const variation = (local.variations || []).find(
        (row) =>
          String(row.barcode || '').toUpperCase() === upper ||
          String(row.sku || '').toUpperCase() === upper
      );
      addItem(local, variation || null);
      setBarcodeInput('');
      return;
    }

    if (offline) {
      toast.error('That barcode is not in the cached catalog');
      return;
    }

    setScanning(true);
    try {
      const { data } = await api.get(`/pos/products/barcode/${encodeURIComponent(code)}`);
      addItem(data.product, data.matchedVariation);
      setBarcodeInput('');
    } catch (error) {
      toast.error(error.response?.data?.message || 'No product matches that barcode');
    } finally {
      setScanning(false);
      barcodeRef.current?.focus();
    }
  };

  const openCustomerDialog = async () => {
    setCustomerOpen(true);
    setCustomerLoading(true);
    try {
      const { data } = await api.get('/pos/customers');
      setCustomers(data.customers || []);
    } catch {
      if (!offline) toast.error('Could not load customers');
    } finally {
      setCustomerLoading(false);
    }
  };

  const searchCustomers = async (event) => {
    event.preventDefault();
    setCustomerLoading(true);
    try {
      const { data } = await api.get('/pos/customers', { params: { q: customerTerm } });
      setCustomers(data.customers || []);
    } catch {
      toast.error('Could not search customers');
    } finally {
      setCustomerLoading(false);
    }
  };

  const createCustomer = async (event) => {
    event.preventDefault();
    if (!newCustomer.name.trim()) {
      toast.error('A customer name is required');
      return;
    }
    setCreatingCustomer(true);
    try {
      const { data } = await api.post('/pos/customers', newCustomer);
      setCustomer(data.customer);
      setCustomerOpen(false);
      setNewCustomer({ name: '', phone: '', email: '' });
      toast.success('Customer attached to the sale');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not add the customer');
    } finally {
      setCreatingCustomer(false);
    }
  };

  const openRegisterDialog = () => {
    setOpeningFloat(String(selectedRegister?.defaultFloat || 0));
    setRegisterOpen(true);
  };

  const openSession = async () => {
    if (!registerId) {
      toast.error('Create and choose a cash register first');
      return;
    }
    setOpeningSession(true);
    try {
      const { data } = await api.post('/pos/sessions/open', {
        registerId,
        openingFloat: Number(openingFloat) || 0,
      });
      setOpenSessions((current) => [...current, data.session]);
      setRegisterOpen(false);
      toast.success('Register session opened');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not open the register session');
    } finally {
      setOpeningSession(false);
    }
  };

  const openPayment = () => {
    if (cart.length === 0) {
      toast.error('Add at least one product');
      return;
    }
    if (settings.requireOpenSession && !activeSession) {
      toast.error('Open a register session before taking payments');
      openRegisterDialog();
      return;
    }
    setPayments([emptyPayment(totals.totalAmount.toFixed(2))]);
    setCheckoutKey(crypto.randomUUID());
    setPaymentOpen(true);
  };

  const updatePayment = (index, patch) => {
    setPayments((current) =>
      current.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row))
    );
  };

  const paymentSum = payments.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const changeDue = Math.max(round2(paymentSum - totals.totalAmount), 0);
  const remainingDue = Math.max(round2(totals.totalAmount - paymentSum), 0);
  const hasMpesa = payments.some((row) => row.method === 'mpesa');
  const mpesaPhoneMissing = payments.some(
    (row) => row.method === 'mpesa' && String(row.phone).replace(/\D/g, '').length < 9
  );
  const cannotSubmit =
    cart.length === 0 ||
    remainingDue > 0.005 ||
    (hasMpesa && !mpesaConfigured) ||
    (hasMpesa && mpesaPhoneMissing) ||
    (hasMpesa && changeDue > 0);

  const buildPayload = () => ({
    items: cart.map((line) => ({
      productId: line.productId,
      variationId: line.variationId || undefined,
      quantity: line.quantity,
      ...(canOverridePrice && round2(line.unitPrice) !== round2(line.basePrice)
        ? { unitPrice: round2(line.unitPrice) }
        : {}),
      ...(Number(line.discountAmount) > 0 ? { discountAmount: Number(line.discountAmount) } : {}),
    })),
    payments: payments.map((row) => ({
      method: row.method,
      amount: round2(row.amount),
      ...(row.method === 'mpesa' ? { phone: row.phone } : {}),
      ...(row.reference ? { reference: row.reference } : {}),
    })),
    discountAmount: Number(discount) > 0 ? round2(discount) : undefined,
    customerId: customer?._id,
    walkIn: !customer,
    registerId: registerId || undefined,
    locationId: locationId || undefined,
    notes: notes.trim() || undefined,
    idempotencyKey: checkoutKey,
    clientCreatedAt: new Date().toISOString(),
  });

  const finishSale = async (data) => {
    setPaymentOpen(false);
    setReceipt(data.receipt || null);
    setReceiptSaleId(data.sale?._id || null);
    setReceiptOpen(true);
    if (data.sale?.status === 'awaiting_payment') setPendingSale(data.sale);
    setCart([]);
    setDiscount('');
    setCustomer(null);
    setNotes('');
    setCheckoutKey('');
    refreshQueueCount();

    try {
      const { data: catalog } = await api.get('/pos/catalog');
      setProducts(catalog.products || []);
      setCategories(catalog.categories || []);
    } catch {
      // The sale succeeded; a stale catalog will refresh on the next load.
    }
  };

  const handleCheckout = async () => {
    if (cannotSubmit) return;
    setSubmitting(true);
    const payload = buildPayload();
    const cartSnapshot = [...cart];
    const totalsSnapshot = { ...totals };
    try {
      const response = await api.post('/pos/sales', payload, {
        headers: { 'Idempotency-Key': payload.idempotencyKey },
      });
      await finishSale(response.data);
    } catch (error) {
      if (isOfflineError(error)) {
        if (hasMpesa) {
          toast.error('M-Pesa needs a connection. Use cash, or reconnect to take this payment.');
          setSubmitting(false);
          return;
        }
        try {
          await queueSale(payload);
          const offlineReceipt = {
            business: {
              name: business?.name || 'MyBiz',
              currency: business?.currency || 'KES',
              taxLabel: business?.taxLabel || 'VAT',
              receiptHeader: settings.receiptHeader,
              receiptFooter: settings.receiptFooter,
            },
            location: locations.find((row) => String(row._id) === String(locationId)) || null,
            sale: {
              saleNumber: `OFFLINE-${payload.idempotencyKey.slice(-8).toUpperCase()}`,
              receiptNumber: 'PENDING SYNC',
              createdAt: new Date().toISOString(),
              cashierName: user?.name || 'Cashier',
              customerName: customer?.name || 'Walk-in customer',
              status: 'queued',
              currency: business?.currency || 'KES',
            },
            items: cartSnapshot.map((line) => ({
              name: line.name,
              variationName: line.variationName,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              discountAmount: 0,
              lineTotal: round2(line.unitPrice * line.quantity),
            })),
            totals: { ...totalsSnapshot, changeAmount: 0 },
            payments: payload.payments,
            refunds: [],
          };
          setPaymentOpen(false);
          setReceipt(offlineReceipt);
          setReceiptSaleId(null);
          setReceiptOpen(true);
          setCart([]);
          setDiscount('');
          setCustomer(null);
          setNotes('');
          setCheckoutKey('');
          setOffline(true);
          refreshQueueCount();
          toast.warning('Connection lost — sale queued offline. Sync before closing the shift.');
        } catch {
          toast.error('Could not save the sale offline. Do not clear the cart; try again.');
        }
      } else {
        const body = error.response?.data;
        if (body?.conflicts?.length) {
          toast.error(`${body.message} (${body.conflicts[0].available} available)`);
        } else {
          toast.error(body?.message || 'The sale could not be completed');
        }
        if (body?.code === 'SESSION_REQUIRED') openRegisterDialog();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const checkPendingPayment = async () => {
    if (!pendingSale?._id) return;
    setCheckingPayment(true);
    try {
      const { data } = await api.get(`/pos/sales/${pendingSale._id}`);
      setPendingSale(data.sale);
      if (data.receipt) setReceipt(data.receipt);
      if (data.sale.status === 'completed') {
        toast.success('Payment confirmed');
        setPendingSale(null);
      } else if (['voided', 'failed', 'refunded'].includes(data.sale.status)) {
        toast.info(`Sale is now ${data.sale.status}`);
        setPendingSale(null);
      } else {
        toast.info('Still waiting for the M-Pesa confirmation');
      }
    } catch {
      toast.error('Could not check the payment status');
    } finally {
      setCheckingPayment(false);
    }
  };

  useEffect(() => {
    if (!pendingSale?._id || pendingSale.status !== 'awaiting_payment') return undefined;
    const timer = setInterval(async () => {
      try {
        const { data } = await api.get(`/pos/sales/${pendingSale._id}`);
        if (data.receipt) setReceipt(data.receipt);
        if (data.sale.status !== pendingSale.status) {
          setPendingSale(data.sale.status === 'awaiting_payment' ? data.sale : null);
          if (data.sale.status === 'completed') toast.success('M-Pesa payment confirmed');
        }
      } catch {
        // Keep polling quietly; the cashier can also check manually.
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [pendingSale?._id, pendingSale?.status]);

  const openQueue = async () => {
    setQueuedSales(await listQueuedSales());
    setQueueOpen(true);
  };

  const syncNow = async () => {
    setSyncing(true);
    try {
      const result = await syncQueuedSales(api);
      await refreshQueueCount();
      setQueuedSales(await listQueuedSales());
      if (result.synced + result.duplicates > 0) {
        toast.success(`${result.synced} synced, ${result.duplicates} already recorded`);
        loadBootstrap({ silent: true });
      }
      if (result.conflicts + result.failed > 0) {
        toast.warning(`${result.conflicts + result.failed} sale(s) need attention — see the queue`);
      }
      if (result.synced + result.duplicates + result.conflicts + result.failed === 0) {
        toast.info('Nothing to sync');
      }
    } catch (error) {
      if (isOfflineError(error)) toast.error('Still offline — the queue is safe on this device');
      else toast.error(error.response?.data?.message || 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const assignBarcode = async (event) => {
    event.preventDefault();
    if (!barcodeProductId || !barcodeValue.trim()) {
      toast.error('Choose a product and enter a barcode');
      return;
    }
    setSavingBarcode(true);
    try {
      const { data } = await api.post('/pos/products/barcode', {
        productId: barcodeProductId,
        barcode: barcodeValue.trim(),
      });
      setProducts((current) =>
        current.map((product) =>
          String(product._id) === String(data.product._id) ? data.product : product
        )
      );
      setBarcodeOpen(false);
      setBarcodeValue('');
      toast.success('Barcode saved');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not save the barcode');
    } finally {
      setSavingBarcode(false);
    }
  };

  if (!loading && permissions.canUsePOS === false) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Lock className="h-5 w-5" /> POS access is not enabled
          </CardTitle>
          <CardDescription>
            Ask a business administrator to give your role the “Use POS” permission.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading the till…
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
            Point of sale
          </h1>
          <p className="mt-1 text-muted-foreground">
            {business?.name} · {selectedRegister?.name || 'No register selected'}
            {activeSession ? ' · session open' : ' · no open session'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={offline ? 'destructive' : 'secondary'} className="gap-1">
            {offline ? <WifiOff className="h-3 w-3" /> : <CheckCircle className="h-3 w-3" />}
            {offline ? 'Offline' : 'Online'}
          </Badge>
          {queueCount > 0 && (
            <Button variant="outline" onClick={openQueue}>
              <CloudOff className="mr-2 h-4 w-4" /> {queueCount} queued
            </Button>
          )}
          {permissions.canManagePOSRegisters && (
            <Button variant="outline" onClick={() => setBarcodeOpen(true)}>
              <Barcode className="mr-2 h-4 w-4" /> Assign barcode
            </Button>
          )}
          <Button variant="outline" onClick={() => loadBootstrap({ silent: true })} disabled={refreshing}>
            <RefreshCw className={cn('mr-2 h-4 w-4', refreshing && 'animate-spin')} />
            Refresh
          </Button>
        </div>
      </div>

      {offline && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <CloudOff className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">
            <p className="font-semibold">Working offline</p>
            <p>Cash and card sales are saved on this device and sync automatically when the connection returns. M-Pesa needs a connection.</p>
          </div>
          {queueCount > 0 && (
            <Button size="sm" variant="outline" onClick={syncNow} disabled={syncing}>
              {syncing ? 'Syncing…' : 'Try sync'}
            </Button>
          )}
        </div>
      )}

      {pendingSale && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-blue-300 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          <Smartphone className="h-4 w-4" />
          <div className="flex-1">
            <p className="font-semibold">Waiting for M-Pesa · {pendingSale.saleNumber}</p>
            <p>{formatMoney(pendingSale.totalAmount, pendingSale.currency || business?.currency)} · {pendingSale.customerPhone || 'customer phone'}</p>
          </div>
          <Button size="sm" variant="outline" onClick={checkPendingPayment} disabled={checkingPayment}>
            {checkingPayment ? 'Checking…' : 'Check now'}
          </Button>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-4">
          <Card>
            <CardContent className="space-y-4 pt-6">
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search products by name, SKU or barcode"
                    className="pl-9"
                  />
                  {search && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearch('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <form onSubmit={handleBarcode} className="flex gap-2 sm:w-[280px]">
                  <Input
                    ref={barcodeRef}
                    value={barcodeInput}
                    onChange={(event) => setBarcodeInput(event.target.value)}
                    placeholder="Scan barcode"
                    autoComplete="off"
                  />
                  <Button type="submit" variant="secondary" disabled={scanning}>
                    <Barcode className="h-4 w-4" />
                  </Button>
                </form>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setCategory('all')}
                  className={cn(
                    'rounded-full px-3 py-1.5 text-sm font-medium transition-colors',
                    category === 'all'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary text-muted-foreground hover:text-foreground'
                  )}
                >
                  All products
                </button>
                {categories.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setCategory(name)}
                    className={cn(
                      'rounded-full px-3 py-1.5 text-sm font-medium transition-colors',
                      category === name
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-secondary text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          {filteredProducts.length === 0 ? (
            <Card>
              <CardContent className="py-14 text-center">
                <ShoppingCart className="mx-auto h-10 w-10 text-muted-foreground" />
                <p className="mt-3 font-semibold">
                  {products.length === 0 ? 'No products yet' : 'No products match this filter'}
                </p>
                <p className="text-sm text-muted-foreground">
                  {products.length === 0
                    ? 'Add products in Inventory or Products, then refresh the till.'
                    : 'Try another search term or category.'}
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {filteredProducts.map((product) => {
                const stock = product.trackInventory === false
                  ? null
                  : Number(product.availableStock ?? product.stockQuantity) || 0;
                const out = stock !== null && stock <= 0;
                return (
                  <button
                    key={product._id}
                    type="button"
                    disabled={out}
                    onClick={() => (product.hasVariations ? setVariantProduct(product) : addItem(product))}
                    className={cn(
                      'group flex min-h-[132px] flex-col justify-between rounded-xl border bg-card p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-md',
                      out && 'cursor-not-allowed opacity-50'
                    )}
                  >
                    <div>
                      <p className="line-clamp-2 font-semibold leading-snug text-foreground">{product.name}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{product.category || 'Uncategorised'}</p>
                    </div>
                    <div className="mt-3 flex items-end justify-between gap-2">
                      <span className="text-base font-bold text-foreground">
                        {formatMoney(product.price, business?.currency)}
                      </span>
                      {product.hasVariations ? (
                        <Badge variant="outline">Variants</Badge>
                      ) : (
                        <span
                          className={cn(
                            'text-xs font-medium',
                            out ? 'text-destructive' : 'text-muted-foreground'
                          )}
                        >
                          {product.trackInventory === false ? 'Service' : out ? 'Out' : `${stock} left`}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="xl:sticky xl:top-6 xl:self-start">
          <Card className="overflow-hidden">
            <CardHeader className="border-b">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <ShoppingCart className="h-5 w-5" /> Current sale
                  </CardTitle>
                  <CardDescription>
                    {cart.reduce((sum, line) => sum + line.quantity, 0)} item(s)
                  </CardDescription>
                </div>
                {cart.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setCart([]);
                      setDiscount('');
                    }}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={openCustomerDialog}>
                  <UserPlus className="mr-2 h-4 w-4" />
                  {customer ? customer.name : 'Walk-in customer'}
                </Button>
                {customer && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setCustomer(null)}
                    aria-label="Remove customer from sale"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>

              {cart.length === 0 ? (
                <div className="rounded-xl border border-dashed py-10 text-center">
                  <ShoppingCart className="mx-auto h-8 w-8 text-muted-foreground" />
                  <p className="mt-2 text-sm text-muted-foreground">Tap a product to start a sale.</p>
                </div>
              ) : (
                <div className="max-h-[42vh] space-y-3 overflow-y-auto pr-1">
                  {cart.map((line) => (
                    <div key={line.key} className="rounded-xl border bg-secondary/40 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">{line.name}</p>
                          {line.variationName && (
                            <p className="text-xs text-muted-foreground">{line.variationName}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${line.name}`}
                          onClick={() => setCart((current) => current.filter((row) => row.key !== line.key))}
                          className="text-muted-foreground transition-colors hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            className="h-7 w-7"
                            onClick={() => changeQuantity(line.key, line.quantity - 1)}
                            aria-label={`Reduce ${line.name}`}
                          >
                            <Minus className="h-3 w-3" />
                          </Button>
                          <Input
                            type="number"
                            min="1"
                            max={line.stock === Infinity ? undefined : line.stock}
                            value={line.quantity}
                            onChange={(event) => changeQuantity(line.key, event.target.value)}
                            className="h-7 w-14 text-center text-sm"
                          />
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            className="h-7 w-7"
                            onClick={() => changeQuantity(line.key, line.quantity + 1)}
                            aria-label={`Add ${line.name}`}
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>

                        <div className="text-right">
                          {canOverridePrice ? (
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={line.unitPrice}
                              onChange={(event) => {
                                const value = Math.max(Number(event.target.value) || 0, 0);
                                setCart((current) =>
                                  current.map((row) =>
                                    row.key === line.key ? { ...row, unitPrice: value } : row
                                  )
                                );
                              }}
                              className="h-7 w-24 text-right text-sm"
                              aria-label={`Unit price for ${line.name}`}
                            />
                          ) : (
                            <p className="text-xs text-muted-foreground">{formatMoney(line.unitPrice, business?.currency)}</p>
                          )}
                          <p className="text-sm font-bold">
                            {formatMoney(line.unitPrice * line.quantity, business?.currency)}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid gap-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span>{formatMoney(totals.subtotal, business?.currency)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <Label htmlFor="cart-discount" className="text-muted-foreground">Discount</Label>
                  <Input
                    id="cart-discount"
                    type="number"
                    min="0"
                    step="0.01"
                    value={discount}
                    onChange={(event) => setDiscount(event.target.value)}
                    className="h-8 w-28 text-right"
                    placeholder="0.00"
                  />
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">
                    {business?.taxLabel || 'VAT'} ({Number(business?.taxRate) || 0}%
                    {settings.taxInclusive !== false ? ', incl.' : ''})
                  </span>
                  <span>{formatMoney(totals.taxAmount, business?.currency)}</span>
                </div>
                <div className="flex items-center justify-between border-t pt-2 text-lg font-bold">
                  <span>Total</span>
                  <span>{formatMoney(totals.totalAmount, business?.currency)}</span>
                </div>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="sale-notes" className="text-muted-foreground">Note (optional)</Label>
                <Textarea
                  id="sale-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Delivery note, customer request…"
                  className="min-h-[60px] resize-none"
                />
              </div>

              <div className="grid gap-2">
                <div className="grid grid-cols-2 gap-2">
                  <div className="grid gap-1">
                    <Label className="text-xs text-muted-foreground">Register</Label>
                    <Select
                      value={registerId || 'none'}
                      onValueChange={(value) => {
                        if (value === 'none') {
                          setRegisterId('');
                          return;
                        }
                        setRegisterId(value);
                        const register = registers.find((row) => String(row._id) === String(value));
                        if (register?.locationId) setLocationId(String(register.locationId));
                      }}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="No register" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No register</SelectItem>
                        {registers.map((register) => (
                          <SelectItem key={register._id} value={String(register._id)}>
                            {register.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid gap-1">
                    <Label className="text-xs text-muted-foreground">Branch</Label>
                    <Select
                      value={locationId || 'none'}
                      onValueChange={(value) => setLocationId(value === 'none' ? '' : value)}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="No branch" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No branch</SelectItem>
                        {locations.map((location) => (
                          <SelectItem key={location._id} value={String(location._id)}>
                            {location.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-lg bg-secondary px-3 py-2 text-sm">
                  <span className="flex items-center gap-2">
                    {activeSession ? <Unlock className="h-4 w-4 text-green-600" /> : <Lock className="h-4 w-4 text-muted-foreground" />}
                    {activeSession ? `Open · ${formatMoney(activeSession.openingFloat, business?.currency)} float` : 'Register closed'}
                  </span>
                  {!activeSession && registerId && (
                    <Button size="sm" variant="outline" onClick={openRegisterDialog}>
                      Open
                    </Button>
                  )}
                  {!registerId && (
                    <Link to="/dashboard/pos/registers" className="text-xs font-semibold text-primary">
                      Set up a register
                    </Link>
                  )}
                </div>
              </div>

              <Button
                className="h-12 w-full text-base font-bold"
                onClick={openPayment}
                disabled={cart.length === 0}
              >
                <CreditCard className="mr-2 h-5 w-5" />
                Take payment · {formatMoney(totals.totalAmount, business?.currency)}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Variant picker */}
      <Dialog open={Boolean(variantProduct)} onOpenChange={(open) => !open && setVariantProduct(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{variantProduct?.name}</DialogTitle>
            <DialogDescription>Choose a variant to add to the sale.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            {(variantProduct?.variations || [])
              .filter((variation) => variation.isActive !== false)
              .map((variation) => {
                const stock = Number(variation.stockQuantity) || 0;
                return (
                  <button
                    key={variation._id}
                    type="button"
                    disabled={stock <= 0}
                    onClick={() => addItem(variantProduct, variation)}
                    className="flex items-center justify-between rounded-lg border px-4 py-3 text-left transition-colors hover:border-primary disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span>
                      <span className="block font-semibold">{variation.name}</span>
                      <span className="text-xs text-muted-foreground">{variation.sku} · {stock} in stock</span>
                    </span>
                    <span className="font-bold">
                      {formatMoney(variation.price ?? variantProduct.price, business?.currency)}
                    </span>
                  </button>
                );
              })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVariantProduct(null)}>Cancel</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Customer picker */}
      <Dialog open={customerOpen} onOpenChange={setCustomerOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Customer</DialogTitle>
            <DialogDescription>Attach a customer for history and loyalty, or keep the sale as a walk-in.</DialogDescription>
          </DialogHeader>

          <form onSubmit={searchCustomers} className="flex gap-2">
            <Input
              value={customerTerm}
              onChange={(event) => setCustomerTerm(event.target.value)}
              placeholder="Search by name, phone or email"
            />
            <Button type="submit" variant="secondary">Search</Button>
          </form>

          <div className="max-h-64 space-y-2 overflow-y-auto">
            {customerLoading ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Loading customers…</p>
            ) : customers.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No customers found. Add one below.</p>
            ) : (
              customers.map((row) => (
                <button
                  key={row._id}
                  type="button"
                  onClick={() => {
                    setCustomer(row);
                    setCustomerOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg border px-4 py-3 text-left hover:border-primary"
                >
                  <span>
                    <span className="block font-semibold">{row.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {[row.phone, row.email].filter(Boolean).join(' · ') || 'No contact details'}
                    </span>
                  </span>
                  <span className="text-right text-xs text-muted-foreground">
                    {formatMoney(row.totalSpent, business?.currency)}
                    <span className="block">{row.totalOrders || 0} orders</span>
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="rounded-xl border bg-secondary/40 p-4">
            <p className="mb-3 text-sm font-semibold">Quick add customer</p>
            <form onSubmit={createCustomer} className="grid gap-3 sm:grid-cols-3">
              <Input
                value={newCustomer.name}
                onChange={(event) => setNewCustomer({ ...newCustomer, name: event.target.value })}
                placeholder="Name *"
              />
              <Input
                value={newCustomer.phone}
                onChange={(event) => setNewCustomer({ ...newCustomer, phone: event.target.value })}
                placeholder="Phone"
              />
              <Input
                type="email"
                value={newCustomer.email}
                onChange={(event) => setNewCustomer({ ...newCustomer, email: event.target.value })}
                placeholder="Email"
              />
              <div className="sm:col-span-3 flex justify-between gap-2">
                <Button type="button" variant="ghost" onClick={() => setCustomer(null)}>
                  Use walk-in
                </Button>
                <Button type="submit" disabled={creatingCustomer}>
                  {creatingCustomer ? 'Saving…' : 'Add customer'}
                </Button>
              </div>
            </form>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCustomerOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Payment */}
      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Take payment</DialogTitle>
            <DialogDescription>
              Split a payment across methods. Cash accepts overpayment and shows change.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-xl bg-secondary p-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Amount due</span>
              <span className="text-2xl font-extrabold">{formatMoney(totals.totalAmount, business?.currency)}</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Tendered</span>
              <span>{formatMoney(paymentSum, business?.currency)}</span>
            </div>
            <div className="mt-1 flex items-center justify-between text-sm font-semibold">
              <span>{remainingDue > 0 ? 'Remaining' : 'Change'}</span>
              <span className={remainingDue > 0 ? 'text-destructive' : 'text-green-700'}>
                {formatMoney(remainingDue > 0 ? remainingDue : changeDue, business?.currency)}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            {payments.map((row, index) => (
              <div key={index} className="rounded-xl border p-3">
                <div className="flex items-center gap-2">
                  <Select
                    value={row.method}
                    onValueChange={(value) => updatePayment(index, { method: value })}
                  >
                    <SelectTrigger className="w-[150px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHODS.map((method) => (
                        <SelectItem key={method.value} value={method.value}>
                          {method.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.amount}
                    onChange={(event) => updatePayment(index, { amount: event.target.value })}
                    className="flex-1 text-right"
                    aria-label={`Amount for payment ${index + 1}`}
                  />
                  {payments.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setPayments((current) => current.filter((_, i) => i !== index))}
                      aria-label="Remove payment line"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>

                {row.method === 'mpesa' && (
                  <div className="mt-3 grid gap-2">
                    <Label htmlFor={`mpesa-phone-${index}`}>M-Pesa phone</Label>
                    <Input
                      id={`mpesa-phone-${index}`}
                      value={row.phone}
                      onChange={(event) => updatePayment(index, { phone: event.target.value })}
                      placeholder="07XX XXX XXX"
                      inputMode="tel"
                    />
                    {!mpesaConfigured && (
                      <p className="text-xs text-destructive">
                        M-Pesa is not configured for this deployment. Use cash, card or bank.
                      </p>
                    )}
                  </div>
                )}

                {(row.method === 'card' || row.method === 'bank' || row.method === 'other') && (
                  <div className="mt-3 grid gap-2">
                    <Label htmlFor={`payment-ref-${index}`}>Reference (optional)</Label>
                    <Input
                      id={`payment-ref-${index}`}
                      value={row.reference}
                      onChange={(event) => updatePayment(index, { reference: event.target.value })}
                      placeholder="Terminal slip / transaction reference"
                    />
                  </div>
                )}
              </div>
            ))}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPayments((current) => [...current, emptyPayment('')])}
                disabled={payments.length >= 5}
              >
                <Plus className="mr-2 h-4 w-4" /> Split payment
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setPayments([emptyPayment(totals.totalAmount.toFixed(2))])
                }
              >
                <Banknote className="mr-2 h-4 w-4" /> Exact cash
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPayments([emptyPayment('')])}
              >
                Clear
              </Button>
            </div>

            {hasMpesa && changeDue > 0 && (
              <p className="text-sm text-destructive">
                Change cannot be given from an M-Pesa payment. Lower the M-Pesa amount or add cash.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setPaymentOpen(false)} disabled={submitting}>
              Back to sale
            </Button>
            <Button onClick={handleCheckout} disabled={cannotSubmit || submitting}>
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Processing…
                </>
              ) : (
                <>
                  <CreditCard className="mr-2 h-4 w-4" />
                  Complete · {formatMoney(totals.totalAmount, business?.currency)}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Open register session */}
      <Dialog open={registerOpen} onOpenChange={setRegisterOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Open register</DialogTitle>
            <DialogDescription>
              Count the starting cash for {selectedRegister?.name || 'this register'}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="opening-float">Opening float</Label>
            <Input
              id="opening-float"
              type="number"
              min="0"
              step="0.01"
              value={openingFloat}
              onChange={(event) => setOpeningFloat(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRegisterOpen(false)}>Cancel</Button>
            <Button onClick={openSession} disabled={openingSession}>
              {openingSession ? 'Opening…' : 'Open session'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Barcode assignment */}
      <Dialog open={barcodeOpen} onOpenChange={setBarcodeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign a barcode</DialogTitle>
            <DialogDescription>
              Scan or type the barcode for an existing product. Scanned codes resolve instantly at the till.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={assignBarcode} className="grid gap-3">
            <div className="grid gap-2">
              <Label>Product</Label>
              <Select value={barcodeProductId} onValueChange={setBarcodeProductId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Choose a product" />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  {products.map((product) => (
                    <SelectItem key={product._id} value={String(product._id)}>
                      {product.name}{product.barcode ? ` · ${product.barcode}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="barcode-value">Barcode</Label>
              <Input
                id="barcode-value"
                value={barcodeValue}
                onChange={(event) => setBarcodeValue(event.target.value)}
                placeholder="Scan or type the code"
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setBarcodeOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={savingBarcode}>
                {savingBarcode ? 'Saving…' : 'Save barcode'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Offline queue */}
      <Dialog open={queueOpen} onOpenChange={setQueueOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Offline sales queue</DialogTitle>
            <DialogDescription>
              These sales were taken without a connection. Sync re-validates stock and records them once.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {queuedSales.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Nothing is waiting to sync.</p>
            ) : (
              queuedSales.map((row) => (
                <div key={row.id} className="rounded-xl border p-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-semibold">
                      {row.payload?.idempotencyKey?.slice(-8).toUpperCase() || row.id.slice(-8).toUpperCase()}
                    </span>
                    <span>{formatMoney(
                      (row.payload?.items || []).reduce(
                        (sum, item) => sum + (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0),
                        0
                      ),
                      business?.currency
                    )}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Queued {new Date(row.queuedAt).toLocaleString()} · {row.payload?.items?.length || 0} line(s)
                  </p>
                  {row.lastError && (
                    <p className="mt-1 text-xs text-destructive">
                      {row.lastStatus === 'conflict' ? 'Stock conflict: ' : 'Not synced: '}
                      {row.lastError}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={openQueue} disabled={syncing}>Refresh</Button>
            <Button onClick={syncNow} disabled={syncing || queuedSales.length === 0}>
              {syncing ? 'Syncing…' : 'Sync now'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReceiptDialog
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        receipt={receipt}
        saleId={receiptSaleId}
        onNewSale={() => {
          setReceiptOpen(false);
          barcodeRef.current?.focus();
        }}
      />
    </div>
  );
}
