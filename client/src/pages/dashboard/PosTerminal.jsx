import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Barcode,
  CloudOff,
  CreditCard,
  Loader2,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
  Unlock,
  UserPlus,
  X,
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

const inputClass =
  'h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0';
const selectClass =
  'h-12 w-full rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground outline-none focus:border-foreground';
const labelClass = 'text-base font-semibold text-foreground';
const dialogClass = 'max-h-[92vh] overflow-y-auto rounded-3xl border-0 p-7 sm:p-8';
const dialogTitleClass = 'text-2xl font-extrabold tracking-tight';
const cancelBtn = 'h-11 rounded-full px-6 text-base font-semibold';
const primaryBtn = 'h-11 rounded-full px-6 text-base font-semibold text-white';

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
    discountAmount:
      (cart.reduce((sum, line) => sum + Math.round((Number(line.discountAmount) || 0) * 100), 0) +
        cartDiscountCents) /
      100,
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
            toast.warning(`Offline. Showing the catalog saved ${new Date(cached.cachedAt).toLocaleString()}`);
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
          toast.success(`Back online. ${result.synced} offline sale(s) synced`);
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

  const addItem = useCallback((product, variation = null) => {
    const key = `${product._id}:${variation?._id || ''}`;
    const stock =
      product.trackInventory === false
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
  }, []);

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
      toast.error('That barcode is not in the saved catalog');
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
          toast.warning('Connection lost. The sale is saved on this device. Sync before closing the shift.');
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
        toast.warning(`${result.conflicts + result.failed} sale(s) need attention. See the queue.`);
      }
      if (result.synced + result.duplicates + result.conflicts + result.failed === 0) {
        toast.info('Nothing to sync');
      }
    } catch (error) {
      if (isOfflineError(error)) toast.error('Still offline. The queue is safe on this device.');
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
      <div className="mx-auto max-w-lg rounded-3xl border border-gray-200 bg-white p-8 text-center">
        <Lock className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-foreground">
          POS access is not turned on for you.
        </h1>
        <p className="mt-2 text-base text-muted-foreground">
          Ask a business administrator to give your role the &ldquo;Use POS&rdquo; permission.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div
        role="status"
        className="flex min-h-[60vh] items-center justify-center text-base text-muted-foreground"
      >
        <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" /> Loading the till...
      </div>
    );
  }

  const currency = business?.currency;
  const itemCount = cart.reduce((sum, line) => sum + line.quantity, 0);

  return (
    <div className="space-y-8 pb-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground">
            Point of sale
          </h1>
          <p className="mt-2 text-lg text-muted-foreground">
            {business?.name} · {selectedRegister?.name || 'No register selected'}
            {activeSession ? ' · session open' : ' · no open session'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            role="status"
            className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2.5 text-base font-semibold text-foreground"
          >
            <span
              aria-hidden="true"
              className={cn('h-2.5 w-2.5 rounded-full', offline ? 'bg-destructive' : 'bg-primary')}
            />
            {offline ? 'Offline' : 'Online'}
          </span>
          {queueCount > 0 && (
            <Button
              variant="outline"
              className="h-11 rounded-full border-gray-200 bg-white px-5 text-base font-semibold"
              onClick={openQueue}
            >
              <CloudOff className="mr-2 h-4 w-4" aria-hidden="true" /> {queueCount} waiting to sync
            </Button>
          )}
          {permissions.canManagePOSRegisters && (
            <Button
              variant="outline"
              className="h-11 rounded-full border-gray-200 bg-white px-5 text-base font-semibold"
              onClick={() => setBarcodeOpen(true)}
            >
              <Barcode className="mr-2 h-4 w-4" aria-hidden="true" /> Assign barcode
            </Button>
          )}
          <Button
            variant="ghost"
            className="h-11 rounded-full px-5 text-base"
            onClick={() => loadBootstrap({ silent: true })}
            disabled={refreshing}
          >
            <RefreshCw className={cn('mr-2 h-4 w-4', refreshing && 'animate-spin')} aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      {offline && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-100 px-5 py-4 text-amber-900"
        >
          <CloudOff className="h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-base font-bold">You&rsquo;re working offline</p>
            <p className="text-base">
              Cash and card sales are saved on this device and sync when the connection returns.
              M-Pesa needs a connection.
            </p>
          </div>
          {queueCount > 0 && (
            <Button
              variant="outline"
              className="h-10 rounded-full border-amber-900/30 bg-transparent px-5 text-base font-semibold text-amber-900 hover:bg-amber-200"
              onClick={syncNow}
              disabled={syncing}
            >
              {syncing ? 'Syncing...' : 'Try sync'}
            </Button>
          )}
        </div>
      )}

      {pendingSale && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-white px-5 py-4 text-foreground"
        >
          <Smartphone className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-base font-bold">Waiting for M-Pesa · {pendingSale.saleNumber}</p>
            <p className="text-base text-muted-foreground">
              {formatMoney(pendingSale.totalAmount, pendingSale.currency || currency)} ·{' '}
              {pendingSale.customerPhone || 'customer phone'}
            </p>
          </div>
          <Button
            variant="outline"
            className="h-10 rounded-full border-gray-200 bg-white px-5 text-base font-semibold"
            onClick={checkPendingPayment}
            disabled={checkingPayment}
          >
            {checkingPayment ? 'Checking...' : 'Check now'}
          </Button>
        </div>
      )}

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* Products */}
        <section aria-label="Products" className="space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Search products"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by name, SKU or barcode"
                className="h-12 rounded-full border-2 border-gray-200 bg-white pl-11 pr-11 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch('')}
                  className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <form onSubmit={handleBarcode} className="flex gap-2 sm:w-[300px]">
              <label htmlFor="barcode-scan" className="sr-only">
                Scan a barcode
              </label>
              <Input
                id="barcode-scan"
                ref={barcodeRef}
                value={barcodeInput}
                onChange={(event) => setBarcodeInput(event.target.value)}
                placeholder="Scan barcode"
                autoComplete="off"
                className="h-12 rounded-full border-2 border-gray-200 bg-white px-5 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
              />
              <Button
                type="submit"
                disabled={scanning}
                aria-label="Add by barcode"
                className="h-12 w-12 shrink-0 rounded-full p-0 text-white"
              >
                {scanning ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Barcode className="h-4 w-4" aria-hidden="true" />
                )}
              </Button>
            </form>
          </div>

          <div role="group" aria-label="Categories" className="flex flex-wrap gap-2">
            {['all', ...categories].map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={category === name}
                onClick={() => setCategory(name)}
                className={cn(
                  'rounded-full border px-4 py-2 text-base font-semibold transition-colors',
                  category === name
                    ? 'border-foreground bg-foreground text-white'
                    : 'border-gray-200 bg-white text-foreground hover:border-primary hover:bg-gray-50'
                )}
              >
                {name === 'all' ? 'Everything' : name}
              </button>
            ))}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="flex flex-col items-center rounded-3xl border border-gray-200 bg-white px-6 py-16 text-center">
              <p className="text-2xl font-bold tracking-tight text-foreground">
                {products.length === 0 ? 'No products yet.' : 'Nothing matches.'}
              </p>
              <p className="mt-2 max-w-sm text-base text-muted-foreground">
                {products.length === 0
                  ? 'Add products in Inventory or Products, then refresh the till.'
                  : 'Try another search or category.'}
              </p>
            </div>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {filteredProducts.map((product) => {
                const stock =
                  product.trackInventory === false
                    ? null
                    : Number(product.availableStock ?? product.stockQuantity) || 0;
                const out = stock !== null && stock <= 0;
                return (
                  <li key={product._id}>
                    <button
                      type="button"
                      disabled={out}
                      onClick={() =>
                        product.hasVariations ? setVariantProduct(product) : addItem(product)
                      }
                      className={cn(
                        'flex min-h-[140px] w-full flex-col justify-between rounded-3xl border border-gray-200 bg-white p-5 text-left transition-all hover:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98]',
                        out && 'cursor-not-allowed opacity-50 hover:border-gray-200 active:scale-100'
                      )}
                    >
                      <span>
                        <span className="line-clamp-2 block text-base font-bold leading-snug text-foreground">
                          {product.name}
                        </span>
                        <span className="mt-1 block font-mono text-xs uppercase tracking-widest text-muted-foreground">
                          {product.category || 'Uncategorised'}
                        </span>
                      </span>
                      <span className="mt-4 flex items-end justify-between gap-2">
                        <span className="text-lg font-extrabold tabular-nums text-foreground">
                          {formatMoney(product.price, currency)}
                        </span>
                        {product.hasVariations ? (
                          <span className="rounded-full border border-gray-200 bg-white px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide text-foreground">
                            Options
                          </span>
                        ) : (
                          <span
                            className={cn(
                              'text-sm font-semibold',
                              out ? 'text-destructive' : 'text-muted-foreground'
                            )}
                          >
                            {product.trackInventory === false
                              ? 'Service'
                              : out
                                ? 'Sold out'
                                : `${stock} left`}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Current sale */}
        <aside aria-label="Current sale" className="xl:sticky xl:top-6 xl:self-start">
          <div className="rounded-3xl border border-gray-200 bg-white p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-2xl font-extrabold tracking-tight text-foreground">
                  Current sale
                </h2>
                <p className="text-base text-muted-foreground">
                  {itemCount} {itemCount === 1 ? 'item' : 'items'}
                </p>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCart([]);
                    setDiscount('');
                  }}
                  className="text-base font-semibold text-muted-foreground underline underline-offset-4 transition-colors hover:text-destructive"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                className="h-10 rounded-full border-gray-200 bg-white px-4 text-base font-semibold"
                onClick={openCustomerDialog}
              >
                <UserPlus className="mr-2 h-4 w-4" aria-hidden="true" />
                {customer ? customer.name : 'Walk-in customer'}
              </Button>
              {customer && (
                <button
                  type="button"
                  onClick={() => setCustomer(null)}
                  aria-label="Remove customer from sale"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-gray-100 hover:text-foreground"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <div className="mt-5 rounded-2xl border-2 border-dashed border-gray-200 py-12 text-center">
                <p className="text-base text-muted-foreground">Tap a product to start a sale.</p>
              </div>
            ) : (
              <ul className="mt-5 max-h-[40vh] space-y-3 overflow-y-auto pr-1">
                {cart.map((line) => (
                  <li key={line.key} className="rounded-2xl border border-gray-200 bg-white p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-base font-bold text-foreground">{line.name}</p>
                        {line.variationName && (
                          <p className="text-sm text-muted-foreground">{line.variationName}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${line.name}`}
                        onClick={() =>
                          setCart((current) => current.filter((row) => row.key !== line.key))
                        }
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => changeQuantity(line.key, line.quantity - 1)}
                          aria-label={`Reduce ${line.name}`}
                          className="flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white transition-colors hover:bg-gray-50"
                        >
                          <Minus className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <Input
                          type="number"
                          min="1"
                          max={line.stock === Infinity ? undefined : line.stock}
                          value={line.quantity}
                          onChange={(event) => {
                            // An empty box while typing shouldn't delete the line
                            if (event.target.value === '') return;
                            changeQuantity(line.key, event.target.value);
                          }}
                          aria-label={`Quantity of ${line.name}`}
                          className="h-10 w-14 rounded-xl border-2 border-gray-200 bg-white px-1 text-center text-base font-bold tabular-nums focus-visible:border-foreground focus-visible:ring-0"
                        />
                        <button
                          type="button"
                          onClick={() => changeQuantity(line.key, line.quantity + 1)}
                          aria-label={`Add one more ${line.name}`}
                          className="flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white transition-colors hover:bg-gray-50"
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        </button>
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
                            className="h-9 w-24 rounded-xl border-2 border-gray-200 bg-white px-2 text-right text-base focus-visible:border-foreground focus-visible:ring-0"
                            aria-label={`Unit price for ${line.name}`}
                          />
                        ) : (
                          <p className="text-sm tabular-nums text-muted-foreground">
                            {formatMoney(line.unitPrice, currency)}
                          </p>
                        )}
                        <p className="text-base font-extrabold tabular-nums text-foreground">
                          {formatMoney(line.unitPrice * line.quantity, currency)}
                        </p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <dl className="mt-5 space-y-2.5 text-base">
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd className="tabular-nums text-foreground">{formatMoney(totals.subtotal, currency)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt>
                  <Label htmlFor="cart-discount" className="text-base font-normal text-muted-foreground">
                    Discount
                  </Label>
                </dt>
                <dd>
                  <Input
                    id="cart-discount"
                    type="number"
                    min="0"
                    step="0.01"
                    value={discount}
                    onChange={(event) => setDiscount(event.target.value)}
                    className="h-10 w-32 rounded-xl border-2 border-gray-200 bg-white px-3 text-right text-base tabular-nums focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
                    placeholder="0.00"
                  />
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">
                  {business?.taxLabel || 'VAT'} ({Number(business?.taxRate) || 0}%
                  {settings.taxInclusive !== false ? ', included' : ''})
                </dt>
                <dd className="tabular-nums text-foreground">{formatMoney(totals.taxAmount, currency)}</dd>
              </div>
            </dl>

            <div className="mt-4 rounded-2xl bg-stone-950 p-5 text-white">
              <p className="text-base text-white/70">Total to pay</p>
              <p className="mt-1 break-words text-4xl font-extrabold leading-none tracking-tight tabular-nums text-white">
                {formatMoney(totals.totalAmount, currency)}
              </p>
            </div>

            <Button
              className="mt-4 h-14 w-full rounded-full text-lg font-bold text-white shadow-[0_6px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:shadow-[0_4px_0_0_rgb(0_0_0/0.18)] disabled:shadow-none"
              onClick={openPayment}
              disabled={cart.length === 0}
            >
              <CreditCard className="mr-2 h-5 w-5" aria-hidden="true" />
              Take payment
            </Button>

            <div className="mt-6 space-y-4 border-t border-gray-200 pt-5">
              <div className="grid gap-2">
                <Label htmlFor="sale-notes" className="text-base font-semibold">
                  Note (optional)
                </Label>
                <Textarea
                  id="sale-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Delivery note, customer request..."
                  className="min-h-[64px] resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="pos-register" className="text-sm font-semibold text-muted-foreground">
                    Register
                  </Label>
                  <select
                    id="pos-register"
                    value={registerId}
                    onChange={(event) => {
                      const value = event.target.value;
                      setRegisterId(value);
                      const register = registers.find((row) => String(row._id) === String(value));
                      if (register?.locationId) setLocationId(String(register.locationId));
                    }}
                    className={cn(selectClass, 'h-11 text-base')}
                  >
                    <option value="">No register</option>
                    {registers.map((register) => (
                      <option key={register._id} value={String(register._id)}>
                        {register.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="pos-branch" className="text-sm font-semibold text-muted-foreground">
                    Branch
                  </Label>
                  <select
                    id="pos-branch"
                    value={locationId}
                    onChange={(event) => setLocationId(event.target.value)}
                    className={cn(selectClass, 'h-11 text-base')}
                  >
                    <option value="">No branch</option>
                    {locations.map((location) => (
                      <option key={location._id} value={String(location._id)}>
                        {location.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white px-4 py-3">
                <span className="flex items-center gap-2 text-base font-semibold text-foreground">
                  {activeSession ? (
                    <Unlock className="h-4 w-4 text-primary" aria-hidden="true" />
                  ) : (
                    <Lock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  )}
                  {activeSession
                    ? `Open · ${formatMoney(activeSession.openingFloat, currency)} float`
                    : 'Register closed'}
                </span>
                {!activeSession && registerId && (
                  <Button
                    variant="outline"
                    className="h-9 rounded-full border-gray-200 bg-white px-4 text-base font-semibold"
                    onClick={openRegisterDialog}
                  >
                    Open
                  </Button>
                )}
                {!registerId && (
                  <Link
                    to="/dashboard/pos/registers"
                    className="text-base font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
                  >
                    Set one up
                  </Link>
                )}
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Variant picker */}
      <Dialog open={Boolean(variantProduct)} onOpenChange={(open) => !open && setVariantProduct(null)}>
        <DialogContent className={cn(dialogClass, 'sm:max-w-md')}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>{variantProduct?.name}</DialogTitle>
            <DialogDescription className="text-base">Choose an option to add to the sale.</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-2">
            {(variantProduct?.variations || [])
              .filter((variation) => variation.isActive !== false)
              .map((variation) => {
                const stock = Number(variation.stockQuantity) || 0;
                return (
                  <li key={variation._id}>
                    <button
                      type="button"
                      disabled={stock <= 0}
                      onClick={() => addItem(variantProduct, variation)}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white px-5 py-4 text-left transition-colors hover:border-foreground disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span>
                        <span className="block text-base font-bold text-foreground">{variation.name}</span>
                        <span className="text-sm text-muted-foreground">
                          {variation.sku} · {stock} in stock
                        </span>
                      </span>
                      <span className="text-base font-extrabold tabular-nums text-foreground">
                        {formatMoney(variation.price ?? variantProduct.price, currency)}
                      </span>
                    </button>
                  </li>
                );
              })}
          </ul>
          <DialogFooter>
            <Button variant="ghost" className={cancelBtn} onClick={() => setVariantProduct(null)}>
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Customer picker */}
      <Dialog open={customerOpen} onOpenChange={setCustomerOpen}>
        <DialogContent className={cn(dialogClass, 'sm:max-w-2xl')}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Customer</DialogTitle>
            <DialogDescription className="text-base">
              Attach a customer for history and loyalty, or keep the sale as a walk-in.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={searchCustomers} className="flex gap-2">
            <label htmlFor="customer-search" className="sr-only">
              Search customers
            </label>
            <Input
              id="customer-search"
              value={customerTerm}
              onChange={(event) => setCustomerTerm(event.target.value)}
              placeholder="Search by name, phone or email"
              className={cn(inputClass, 'flex-1')}
            />
            <Button type="submit" className={primaryBtn}>
              Search
            </Button>
          </form>

          <div className="max-h-64 overflow-y-auto">
            {customerLoading ? (
              <p className="py-8 text-center text-base text-muted-foreground">Loading customers...</p>
            ) : customers.length === 0 ? (
              <p className="py-8 text-center text-base text-muted-foreground">
                No customers found. Add one below.
              </p>
            ) : (
              <ul className="space-y-2">
                {customers.map((row) => (
                  <li key={row._id}>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomer(row);
                        setCustomerOpen(false);
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white px-5 py-3.5 text-left transition-colors hover:border-foreground"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-base font-bold text-foreground">{row.name}</span>
                        <span className="block truncate text-sm text-muted-foreground">
                          {[row.phone, row.email].filter(Boolean).join(' · ') || 'No contact details'}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-sm text-muted-foreground">
                        <span className="block font-semibold tabular-nums text-foreground">
                          {formatMoney(row.totalSpent, currency)}
                        </span>
                        {row.totalOrders || 0} orders
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-5">
            <p className="mb-3 text-base font-bold text-foreground">Add a new customer</p>
            <form onSubmit={createCustomer} className="grid gap-3 sm:grid-cols-3">
              <Input
                value={newCustomer.name}
                onChange={(event) => setNewCustomer({ ...newCustomer, name: event.target.value })}
                placeholder="Name *"
                aria-label="Customer name"
                className="h-11 rounded-xl border-2 border-gray-200 bg-white px-4 text-base focus-visible:border-foreground focus-visible:ring-0"
              />
              <Input
                value={newCustomer.phone}
                onChange={(event) => setNewCustomer({ ...newCustomer, phone: event.target.value })}
                placeholder="Phone"
                aria-label="Customer phone"
                className="h-11 rounded-xl border-2 border-gray-200 bg-white px-4 text-base focus-visible:border-foreground focus-visible:ring-0"
              />
              <Input
                type="email"
                value={newCustomer.email}
                onChange={(event) => setNewCustomer({ ...newCustomer, email: event.target.value })}
                placeholder="Email"
                aria-label="Customer email"
                className="h-11 rounded-xl border-2 border-gray-200 bg-white px-4 text-base focus-visible:border-foreground focus-visible:ring-0"
              />
              <div className="flex justify-between gap-2 sm:col-span-3">
                <Button type="button" variant="ghost" className={cancelBtn} onClick={() => setCustomer(null)}>
                  Use walk-in
                </Button>
                <Button type="submit" className={primaryBtn} disabled={creatingCustomer}>
                  {creatingCustomer ? 'Saving...' : 'Add customer'}
                </Button>
              </div>
            </form>
          </div>
          <DialogFooter>
            <Button variant="ghost" className={cancelBtn} onClick={() => setCustomerOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Payment */}
      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogContent className={cn(dialogClass, 'sm:max-w-xl')}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Take payment</DialogTitle>
            <DialogDescription className="text-base">
              Split the payment across methods if you need to. Cash accepts overpayment and shows
              the change.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-2xl bg-stone-950 p-5 text-white">
            <p className="text-base text-white/70">Amount due</p>
            <p className="mt-1 text-4xl font-extrabold leading-none tracking-tight tabular-nums text-white">
              {formatMoney(totals.totalAmount, currency)}
            </p>
            <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-white/15 pt-4">
              <div>
                <dt className="text-sm text-white/70">Received</dt>
                <dd className="text-lg font-bold tabular-nums text-white">
                  {formatMoney(paymentSum, currency)}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-white/70">{remainingDue > 0 ? 'Still to pay' : 'Change to give'}</dt>
                <dd
                  className={cn(
                    'text-lg font-bold tabular-nums',
                    remainingDue > 0 ? 'text-red-300' : 'text-white'
                  )}
                >
                  {formatMoney(remainingDue > 0 ? remainingDue : changeDue, currency)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="space-y-3">
            {payments.map((row, index) => (
              <div key={index} className="rounded-2xl border border-gray-200 bg-white p-4">
                <div className="flex items-center gap-2">
                  <label htmlFor={`payment-method-${index}`} className="sr-only">
                    Payment method {index + 1}
                  </label>
                  <select
                    id={`payment-method-${index}`}
                    value={row.method}
                    onChange={(event) => updatePayment(index, { method: event.target.value })}
                    className="h-12 w-40 shrink-0 rounded-xl border-2 border-gray-200 bg-white px-3 text-base font-semibold text-foreground outline-none focus:border-foreground"
                  >
                    {PAYMENT_METHODS.map((method) => (
                      <option key={method.value} value={method.value}>
                        {method.label}
                      </option>
                    ))}
                  </select>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.amount}
                    onChange={(event) => updatePayment(index, { amount: event.target.value })}
                    className="h-12 flex-1 rounded-xl border-2 border-gray-200 bg-white px-4 text-right text-lg font-bold tabular-nums focus-visible:border-foreground focus-visible:ring-0"
                    aria-label={`Amount for payment ${index + 1}`}
                  />
                  {payments.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPayments((current) => current.filter((_, i) => i !== index))}
                      aria-label="Remove payment line"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {row.method === 'mpesa' && (
                  <div className="mt-3 grid gap-2">
                    <Label htmlFor={`mpesa-phone-${index}`} className="text-base font-semibold">
                      M-Pesa phone number
                    </Label>
                    <Input
                      id={`mpesa-phone-${index}`}
                      value={row.phone}
                      onChange={(event) => updatePayment(index, { phone: event.target.value })}
                      placeholder="07XX XXX XXX"
                      inputMode="tel"
                      className="h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base focus-visible:border-foreground focus-visible:ring-0"
                    />
                    {!mpesaConfigured && (
                      <p className="text-sm font-medium text-destructive">
                        M-Pesa isn&rsquo;t set up here. Use cash, card or bank.
                      </p>
                    )}
                  </div>
                )}

                {(row.method === 'card' || row.method === 'bank' || row.method === 'other') && (
                  <div className="mt-3 grid gap-2">
                    <Label htmlFor={`payment-ref-${index}`} className="text-base font-semibold">
                      Reference (optional)
                    </Label>
                    <Input
                      id={`payment-ref-${index}`}
                      value={row.reference}
                      onChange={(event) => updatePayment(index, { reference: event.target.value })}
                      placeholder="Terminal slip or transaction reference"
                      className="h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base focus-visible:border-foreground focus-visible:ring-0"
                    />
                  </div>
                )}
              </div>
            ))}

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <button
                type="button"
                onClick={() => setPayments((current) => [...current, emptyPayment('')])}
                disabled={payments.length >= 5}
                className="text-base font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary disabled:opacity-50"
              >
                Split payment
              </button>
              <button
                type="button"
                onClick={() => setPayments([emptyPayment(totals.totalAmount.toFixed(2))])}
                className="text-base font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
              >
                Exact cash
              </button>
              <button
                type="button"
                onClick={() => setPayments([emptyPayment('')])}
                className="text-base font-semibold text-muted-foreground transition-colors hover:text-foreground"
              >
                Clear
              </button>
            </div>

            {hasMpesa && changeDue > 0 && (
              <p className="text-base font-medium text-destructive">
                You can&rsquo;t give change from an M-Pesa payment. Lower the M-Pesa amount or add cash.
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="ghost"
              className={cancelBtn}
              onClick={() => setPaymentOpen(false)}
              disabled={submitting}
            >
              Back to sale
            </Button>
            <Button
              className="h-12 rounded-full px-7 text-base font-bold text-white"
              onClick={handleCheckout}
              disabled={cannotSubmit || submitting}
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> Processing...
                </>
              ) : (
                <>
                  <CreditCard className="mr-2 h-4 w-4" aria-hidden="true" />
                  Complete sale
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Open register session */}
      <Dialog open={registerOpen} onOpenChange={setRegisterOpen}>
        <DialogContent className={cn(dialogClass, 'sm:max-w-md')}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Open the register</DialogTitle>
            <DialogDescription className="text-base">
              Count the starting cash for {selectedRegister?.name || 'this register'}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="opening-float" className={labelClass}>
              Opening float
            </Label>
            <Input
              id="opening-float"
              type="number"
              min="0"
              step="0.01"
              value={openingFloat}
              onChange={(event) => setOpeningFloat(event.target.value)}
              className={inputClass}
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setRegisterOpen(false)}>
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={openSession} disabled={openingSession}>
              {openingSession ? 'Opening...' : 'Open session'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Barcode assignment */}
      <Dialog open={barcodeOpen} onOpenChange={setBarcodeOpen}>
        <DialogContent className={cn(dialogClass, 'sm:max-w-md')}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Assign a barcode</DialogTitle>
            <DialogDescription className="text-base">
              Scan or type the barcode for an existing product. After that, scanning it at the till
              adds the product straight away.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={assignBarcode} className="grid gap-5">
            <div className="grid gap-2">
              <Label htmlFor="barcode-product" className={labelClass}>
                Product
              </Label>
              <select
                id="barcode-product"
                value={barcodeProductId}
                onChange={(event) => setBarcodeProductId(event.target.value)}
                className={selectClass}
              >
                <option value="">Choose a product</option>
                {products.map((product) => (
                  <option key={product._id} value={String(product._id)}>
                    {product.name}
                    {product.barcode ? ` · ${product.barcode}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="barcode-value" className={labelClass}>
                Barcode
              </Label>
              <Input
                id="barcode-value"
                value={barcodeValue}
                onChange={(event) => setBarcodeValue(event.target.value)}
                placeholder="Scan or type the code"
                autoFocus
                className={inputClass}
              />
            </div>
            <DialogFooter className="gap-2 sm:gap-2">
              <Button type="button" variant="ghost" className={cancelBtn} onClick={() => setBarcodeOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" className={primaryBtn} disabled={savingBarcode}>
                {savingBarcode ? 'Saving...' : 'Save barcode'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Offline queue */}
      <Dialog open={queueOpen} onOpenChange={setQueueOpen}>
        <DialogContent className={cn(dialogClass, 'sm:max-w-2xl')}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Sales waiting to sync</DialogTitle>
            <DialogDescription className="text-base">
              These sales were taken without a connection. Syncing checks the stock again and
              records each one once.
            </DialogDescription>
          </DialogHeader>
          <div>
            {queuedSales.length === 0 ? (
              <p className="py-8 text-center text-base text-muted-foreground">
                Nothing is waiting to sync.
              </p>
            ) : (
              <ul className="space-y-2">
                {queuedSales.map((row) => (
                  <li key={row.id} className="rounded-2xl border border-gray-200 bg-white p-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-base font-bold text-foreground">
                        {row.payload?.idempotencyKey?.slice(-8).toUpperCase() ||
                          row.id.slice(-8).toUpperCase()}
                      </span>
                      <span className="text-base font-extrabold tabular-nums text-foreground">
                        {formatMoney(
                          (row.payload?.items || []).reduce(
                            (sum, item) =>
                              sum + (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0),
                            0
                          ),
                          currency
                        )}
                      </span>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Saved {new Date(row.queuedAt).toLocaleString()} · {row.payload?.items?.length || 0}{' '}
                      {(row.payload?.items?.length || 0) === 1 ? 'line' : 'lines'}
                    </p>
                    {row.lastError && (
                      <p className="mt-1.5 text-sm font-medium text-destructive">
                        {row.lastStatus === 'conflict' ? 'Stock conflict: ' : 'Not synced: '}
                        {row.lastError}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={openQueue} disabled={syncing}>
              Refresh list
            </Button>
            <Button className={primaryBtn} onClick={syncNow} disabled={syncing || queuedSales.length === 0}>
              {syncing ? 'Syncing...' : 'Sync now'}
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