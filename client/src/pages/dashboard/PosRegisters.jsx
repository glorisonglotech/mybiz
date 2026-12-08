import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  Boxes,
  Lock,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Store,
  Unlock,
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
import { useAuth } from '@/context/AuthContext';
import api from '@/lib/api';
import { cn } from '@/lib/utils';

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

const formatMoney = (value, currency = 'KES') =>
  `${currency} ${round2(value).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const MOVEMENT_TYPES = [
  { value: 'deposit', label: 'Cash in', direction: 'in', needsReason: false },
  { value: 'withdrawal', label: 'Cash out', direction: 'out', needsReason: true },
  { value: 'expense', label: 'Expense paid from till', direction: 'out', needsReason: true },
  { value: 'adjustment', label: 'Adjustment', direction: null, needsReason: true },
];

export default function PosRegisters() {
  const { user } = useAuth();
  const canManage =
    user?.permissions?.canManagePOSRegisters ??
    ['super_admin', 'admin', 'manager'].includes(user?.role);

  const [registers, setRegisters] = useState([]);
  const [locations, setLocations] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [recentSessions, setRecentSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newRegister, setNewRegister] = useState({ name: '', locationId: '', defaultFloat: '0', code: '' });
  const [creating, setCreating] = useState(false);

  const [editTarget, setEditTarget] = useState(null);
  const [editValues, setEditValues] = useState({ name: '', defaultFloat: '0', status: 'active' });
  const [savingEdit, setSavingEdit] = useState(false);

  const [openTarget, setOpenTarget] = useState(null);
  const [openingFloat, setOpeningFloat] = useState('0');
  const [opening, setOpening] = useState(false);

  const [closeTarget, setCloseTarget] = useState(null);
  const [countedCash, setCountedCash] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [closing, setClosing] = useState(false);

  const [movementTarget, setMovementTarget] = useState(null);
  const [movement, setMovement] = useState({ type: 'deposit', direction: 'in', amount: '', reason: '' });
  const [savingMovement, setSavingMovement] = useState(false);

  const [stockOpen, setStockOpen] = useState(false);
  const [stockLocationId, setStockLocationId] = useState('');
  const [stockLevels, setStockLevels] = useState([]);
  const [stockProducts, setStockProducts] = useState([]);
  const [stockDrafts, setStockDrafts] = useState({});
  const [stockLoading, setStockLoading] = useState(false);
  const [savingStockId, setSavingStockId] = useState(null);
  const [newStock, setNewStock] = useState({ productId: '', quantity: '' });

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const [registerResponse, sessionResponse, recentResponse, locationResponse] = await Promise.all([
        api.get('/pos/registers'),
        api.get('/pos/sessions/current'),
        api.get('/pos/sessions', { params: { status: 'closed' } }),
        api.get('/locations'),
      ]);
      setRegisters(registerResponse.data.registers || []);
      setSessions(sessionResponse.data.sessions || []);
      setRecentSessions(recentResponse.data.sessions || []);
      setLocations(Array.isArray(locationResponse.data) ? locationResponse.data : []);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not load registers');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const totals = useMemo(() => {
    const expectedCash = sessions.reduce(
      (sum, session) => sum + (Number(session.summary?.expectedCash) || 0),
      0
    );
    const awaiting = sessions.reduce(
      (sum, session) => sum + (Number(session.summary?.awaitingPayment) || 0),
      0
    );
    return { expectedCash, awaiting };
  }, [sessions]);

  const createRegister = async (event) => {
    event.preventDefault();
    if (!newRegister.name.trim() || !newRegister.locationId) {
      toast.error('Give the register a name and choose a branch');
      return;
    }
    setCreating(true);
    try {
      const { data } = await api.post('/pos/registers', {
        name: newRegister.name.trim(),
        locationId: newRegister.locationId,
        defaultFloat: Number(newRegister.defaultFloat) || 0,
        ...(newRegister.code.trim() ? { code: newRegister.code.trim() } : {}),
      });
      toast.success(`Register ${data.register.name} created`);
      setCreateOpen(false);
      setNewRegister({ name: '', locationId: '', defaultFloat: '0', code: '' });
      await load({ silent: true });
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not create the register');
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (register) => {
    setEditTarget(register);
    setEditValues({
      name: register.name,
      defaultFloat: String(register.defaultFloat ?? 0),
      status: register.status || 'active',
    });
  };

  const saveEdit = async () => {
    if (!editTarget) return;
    if (!editValues.name.trim()) {
      toast.error('The register needs a name');
      return;
    }
    setSavingEdit(true);
    try {
      await api.put(`/pos/registers/${editTarget._id}`, {
        name: editValues.name.trim(),
        defaultFloat: Number(editValues.defaultFloat) || 0,
        status: editValues.status,
      });
      toast.success('Register updated');
      setEditTarget(null);
      await load({ silent: true });
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not update the register');
    } finally {
      setSavingEdit(false);
    }
  };

  const openRegisterSession = (register) => {
    setOpenTarget(register);
    setOpeningFloat(String(register.defaultFloat || 0));
  };

  const openSession = async () => {
    if (!openTarget) return;
    setOpening(true);
    try {
      const { data } = await api.post('/pos/sessions/open', {
        registerId: openTarget._id,
        openingFloat: Number(openingFloat) || 0,
      });
      toast.success(`Session opened on ${openTarget.name}`);
      setOpenTarget(null);
      await load({ silent: true });
      return data;
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not open the session');
    } finally {
      setOpening(false);
    }
  };

  const closeSession = async () => {
    if (!closeTarget) return;
    const counted = Number(countedCash);
    if (!Number.isFinite(counted) || counted < 0) {
      toast.error('Enter the cash counted in the drawer');
      return;
    }
    setClosing(true);
    try {
      const { data } = await api.post(`/pos/sessions/${closeTarget._id}/close`, {
        countedCash: counted,
        notes: closeNotes.trim() || undefined,
      });
      const difference = Number(data.session.discrepancy) || 0;
      if (difference === 0) toast.success('Session closed and cash matches');
      else toast.warning(`Session closed with a ${difference > 0 ? 'surplus' : 'shortfall'} of ${formatMoney(Math.abs(difference))}`);
      setCloseTarget(null);
      setCountedCash('');
      setCloseNotes('');
      await load({ silent: true });
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not close the session');
    } finally {
      setClosing(false);
    }
  };

  const openMovement = (session) => {
    setMovementTarget(session);
    setMovement({ type: 'deposit', direction: 'in', amount: '', reason: '' });
  };

  const saveMovement = async () => {
    if (!movementTarget) return;
    const amount = Number(movement.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Enter an amount greater than zero');
      return;
    }
    const type = MOVEMENT_TYPES.find((row) => row.value === movement.type);
    if (type?.needsReason && !movement.reason.trim()) {
      toast.error('A reason is required for this movement');
      return;
    }
    setSavingMovement(true);
    try {
      await api.post(`/pos/sessions/${movementTarget._id}/movements`, {
        type: movement.type,
        direction: movement.direction,
        amount,
        reason: movement.reason.trim() || undefined,
      });
      toast.success('Cash movement recorded');
      setMovementTarget(null);
      await load({ silent: true });
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not record the movement');
    } finally {
      setSavingMovement(false);
    }
  };

  const loadStock = useCallback(async (branchId) => {
    if (!branchId) return;
    setStockLoading(true);
    try {
      const [levelResponse, catalogResponse] = await Promise.all([
        api.get('/pos/inventory/levels', { params: { locationId: branchId } }),
        api.get('/pos/catalog'),
      ]);
      const levels = levelResponse.data.levels || [];
      setStockLevels(levels);
      setStockProducts(catalogResponse.data.products || []);
      setStockDrafts(
        levels.reduce((acc, level) => {
          acc[String(level.productId)] = String(Number(level.quantity) || 0);
          return acc;
        }, {})
      );
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not load branch stock');
    } finally {
      setStockLoading(false);
    }
  }, []);

  const openStockManager = () => {
    const first = locations[0] ? String(locations[0]._id) : '';
    setStockOpen(true);
    setStockLocationId(first);
    setNewStock({ productId: '', quantity: '' });
    if (first) loadStock(first);
  };

  const changeStockBranch = (branchId) => {
    setStockLocationId(branchId);
    setNewStock({ productId: '', quantity: '' });
    loadStock(branchId);
  };

  const saveStockLevel = async (level) => {
    const quantity = Number(stockDrafts[String(level.productId)]);
    if (!Number.isFinite(quantity) || quantity < 0) {
      toast.error('Branch stock cannot be negative');
      return;
    }
    setSavingStockId(String(level.productId));
    try {
      await api.put('/pos/inventory/levels', {
        locationId: stockLocationId,
        productId: level.productId,
        quantity,
        note: 'Branch stock adjusted',
      });
      toast.success('Branch stock saved');
      await loadStock(stockLocationId);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not save branch stock');
    } finally {
      setSavingStockId(null);
    }
  };

  const addStockLevel = async () => {
    if (!newStock.productId) {
      toast.error('Choose a product to stock at this branch');
      return;
    }
    const quantity = Number(newStock.quantity);
    if (!Number.isFinite(quantity) || quantity < 0) {
      toast.error('Enter a quantity of zero or more');
      return;
    }
    setSavingStockId(newStock.productId);
    try {
      await api.put('/pos/inventory/levels', {
        locationId: stockLocationId,
        productId: newStock.productId,
        quantity,
        note: 'Opening branch allocation',
      });
      toast.success('Product stocked at this branch');
      setNewStock({ productId: '', quantity: '' });
      await loadStock(stockLocationId);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not stock the product');
    } finally {
      setSavingStockId(null);
    }
  };

  const changeMovementType = (value) => {
    const type = MOVEMENT_TYPES.find((row) => row.value === value);
    setMovement((current) => ({
      ...current,
      type: value,
      direction: type?.direction || current.direction,
    }));
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading registers…
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
            Registers & shifts
          </h1>
          <p className="mt-1 text-muted-foreground">
            Tills, opening floats, cash movements and shift reconciliation.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => load({ silent: true })} disabled={refreshing}>
            <RefreshCw className={cn('mr-2 h-4 w-4', refreshing && 'animate-spin')} />
            Refresh
          </Button>
          {canManage && (
            <>
              <Button variant="outline" onClick={openStockManager}>
                <Boxes className="mr-2 h-4 w-4" /> Branch stock
              </Button>
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="mr-2 h-4 w-4" /> New register
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Registers</CardDescription>
            <CardTitle className="text-2xl">{registers.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Open shifts</CardDescription>
            <CardTitle className="text-2xl">{sessions.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Expected cash in tills</CardDescription>
            <CardTitle className="text-2xl">{formatMoney(totals.expectedCash)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Awaiting payment</CardDescription>
            <CardTitle className="text-2xl">{formatMoney(totals.awaiting)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {registers.length === 0 ? (
          <Card className="lg:col-span-2 xl:col-span-3">
            <CardContent className="py-12 text-center">
              <Store className="mx-auto h-10 w-10 text-muted-foreground" />
              <p className="mt-3 font-semibold">No registers yet</p>
              <p className="text-sm text-muted-foreground">
                Create a till for each branch, then open a session to start selling.
              </p>
              {canManage && (
                <Button className="mt-4" onClick={() => setCreateOpen(true)}>
                  <Plus className="mr-2 h-4 w-4" /> Create the first register
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          registers.map((register) => {
            const session = register.openSession
              ? sessions.find((row) => String(row._id) === String(register.openSession._id)) || register.openSession
              : null;
            const summary = session?.summary;
            return (
              <Card key={register._id} className="flex flex-col">
                <CardHeader className="flex-row items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Store className="h-4 w-4 text-primary" /> {register.name}
                    </CardTitle>
                    <CardDescription>
                      {register.code} · {register.location?.name || 'Branch'}
                    </CardDescription>
                  </div>
                  <Badge variant={register.status === 'active' ? 'default' : 'secondary'}>
                    {register.status}
                  </Badge>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col justify-between gap-4">
                  {session ? (
                    <div className="space-y-1 rounded-xl bg-secondary p-3 text-sm">
                      <p className="flex items-center gap-2 font-semibold text-green-700">
                        <Unlock className="h-4 w-4" /> Open since {new Date(session.openedAt).toLocaleString('en-KE')}
                      </p>
                      <p className="text-muted-foreground">By {session.openedByName}</p>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <div>
                          <p className="text-xs text-muted-foreground">Float</p>
                          <p className="font-semibold">{formatMoney(summary?.openingFloat ?? session.openingFloat)}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Expected cash</p>
                          <p className="font-semibold">{formatMoney(summary?.expectedCash ?? session.openingFloat)}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Sales</p>
                          <p className="font-semibold">{summary?.salesCount ?? 0}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Gross</p>
                          <p className="font-semibold">{formatMoney(summary?.grossSales ?? 0)}</p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1 rounded-xl border border-dashed p-3 text-sm text-muted-foreground">
                      <p className="flex items-center gap-2 font-medium">
                        <Lock className="h-4 w-4" /> No open session
                      </p>
                      <p>Opening float: {formatMoney(register.defaultFloat)}</p>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {session ? (
                      <>
                        <Button size="sm" onClick={() => { setCloseTarget(session); setCountedCash(''); setCloseNotes(''); }}>
                          <Banknote className="mr-1 h-4 w-4" /> Close shift
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => openMovement(session)}>
                          Cash movement
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => openRegisterSession(register)}
                        disabled={register.status !== 'active'}
                      >
                        <Unlock className="mr-1 h-4 w-4" /> Open shift
                      </Button>
                    )}
                    {canManage && (
                      <Button size="sm" variant="ghost" onClick={() => openEdit(register)}>
                        <Pencil className="mr-1 h-4 w-4" /> Edit
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent closed shifts</CardTitle>
          <CardDescription>Expected cash, counted cash and the difference, for accountability.</CardDescription>
        </CardHeader>
        <CardContent>
          {recentSessions.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No closed shifts yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Opened</TableHead>
                  <TableHead>Closed</TableHead>
                  <TableHead>Cashier</TableHead>
                  <TableHead className="text-right">Sales</TableHead>
                  <TableHead className="text-right">Expected</TableHead>
                  <TableHead className="text-right">Counted</TableHead>
                  <TableHead className="text-right">Difference</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentSessions.map((session) => {
                  const difference = Number(session.discrepancy) || 0;
                  const register = registers.find((row) => String(row._id) === String(session.registerId));
                  return (
                    <TableRow key={session._id}>
                      <TableCell>
                        <div className="font-medium">{new Date(session.openedAt).toLocaleString('en-KE')}</div>
                        <div className="text-xs text-muted-foreground">{register?.name || 'Register'}</div>
                      </TableCell>
                      <TableCell className="text-sm">
                        {session.closedAt ? new Date(session.closedAt).toLocaleString('en-KE') : '—'}
                      </TableCell>
                      <TableCell className="text-sm">{session.openedByName}</TableCell>
                      <TableCell className="text-right">{session.salesCount || 0}</TableCell>
                      <TableCell className="text-right">{formatMoney(session.expectedCash)}</TableCell>
                      <TableCell className="text-right">{formatMoney(session.countedCash)}</TableCell>
                      <TableCell
                        className={cn(
                          'text-right font-semibold',
                          difference === 0 ? 'text-green-700' : difference > 0 ? 'text-amber-700' : 'text-red-700'
                        )}
                      >
                        {difference > 0 ? '+' : ''}{formatMoney(difference)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Create register */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New register</DialogTitle>
            <DialogDescription>Each till belongs to one branch and keeps its own shift history.</DialogDescription>
          </DialogHeader>
          <form onSubmit={createRegister} className="grid gap-3">
            <div className="grid gap-2">
              <Label htmlFor="register-name">Name</Label>
              <Input
                id="register-name"
                value={newRegister.name}
                onChange={(event) => setNewRegister({ ...newRegister, name: event.target.value })}
                placeholder="Main till"
              />
            </div>
            <div className="grid gap-2">
              <Label>Branch</Label>
              <Select
                value={newRegister.locationId}
                onValueChange={(value) => setNewRegister({ ...newRegister, locationId: value })}
              >
                <SelectTrigger className="w-full"><SelectValue placeholder="Choose a branch" /></SelectTrigger>
                <SelectContent>
                  {locations.map((location) => (
                    <SelectItem key={location._id} value={String(location._id)}>
                      {location.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {locations.length === 0 && (
                <p className="text-xs text-destructive">Create a branch under Locations before adding a register.</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label htmlFor="register-code">Code (optional)</Label>
                <Input
                  id="register-code"
                  value={newRegister.code}
                  onChange={(event) => setNewRegister({ ...newRegister, code: event.target.value })}
                  placeholder="MAIN-1"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="register-float">Default float</Label>
                <Input
                  id="register-float"
                  type="number"
                  min="0"
                  step="0.01"
                  value={newRegister.defaultFloat}
                  onChange={(event) => setNewRegister({ ...newRegister, defaultFloat: event.target.value })}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={creating}>
                {creating ? 'Creating…' : 'Create register'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit register */}
      <Dialog open={Boolean(editTarget)} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit {editTarget?.name}</DialogTitle>
            <DialogDescription>Changes apply to future shifts. An open shift must be closed before deactivating.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-2">
              <Label htmlFor="edit-register-name">Name</Label>
              <Input
                id="edit-register-name"
                value={editValues.name}
                onChange={(event) => setEditValues({ ...editValues, name: event.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label htmlFor="edit-register-float">Default float</Label>
                <Input
                  id="edit-register-float"
                  type="number"
                  min="0"
                  step="0.01"
                  value={editValues.defaultFloat}
                  onChange={(event) => setEditValues({ ...editValues, defaultFloat: event.target.value })}
                />
              </div>
              <div className="grid gap-2">
                <Label>Status</Label>
                <Select
                  value={editValues.status}
                  onValueChange={(value) => setEditValues({ ...editValues, status: value })}
                >
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)} disabled={savingEdit}>Cancel</Button>
            <Button onClick={saveEdit} disabled={savingEdit}>
              {savingEdit ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Open session */}
      <Dialog open={Boolean(openTarget)} onOpenChange={(open) => !open && setOpenTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Open {openTarget?.name}</DialogTitle>
            <DialogDescription>Count the cash in the drawer before the first sale.</DialogDescription>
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
            <Button variant="outline" onClick={() => setOpenTarget(null)} disabled={opening}>Cancel</Button>
            <Button onClick={openSession} disabled={opening}>
              {opening ? 'Opening…' : 'Open shift'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Close session */}
      <Dialog open={Boolean(closeTarget)} onOpenChange={(open) => !open && setCloseTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Close shift</DialogTitle>
            <DialogDescription>
              Expected cash: {formatMoney(closeTarget?.summary?.expectedCash ?? closeTarget?.openingFloat)}.
              Count the drawer and enter the total.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-2">
              <Label htmlFor="counted-cash">Counted cash</Label>
              <Input
                id="counted-cash"
                type="number"
                min="0"
                step="0.01"
                value={countedCash}
                onChange={(event) => setCountedCash(event.target.value)}
                autoFocus
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="close-notes">Notes (optional)</Label>
              <Textarea
                id="close-notes"
                value={closeNotes}
                onChange={(event) => setCloseNotes(event.target.value)}
                placeholder="Explain any difference"
              />
            </div>
            {countedCash !== '' && (
              <p
                className={cn(
                  'rounded-lg px-3 py-2 text-sm font-medium',
                  round2(Number(countedCash) - Number(closeTarget?.summary?.expectedCash ?? closeTarget?.openingFloat)) === 0
                    ? 'bg-green-50 text-green-800'
                    : 'bg-amber-50 text-amber-900'
                )}
              >
                Difference: {formatMoney(
                  round2(Number(countedCash) - Number(closeTarget?.summary?.expectedCash ?? closeTarget?.openingFloat))
                )}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCloseTarget(null)} disabled={closing}>Cancel</Button>
            <Button onClick={closeSession} disabled={closing}>
              {closing ? 'Closing…' : 'Close shift'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cash movement */}
      <Dialog open={Boolean(movementTarget)} onOpenChange={(open) => !open && setMovementTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cash movement</DialogTitle>
            <DialogDescription>
              Cash in increases the expected drawer total; cash out and expenses reduce it.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-2">
              <Label>Type</Label>
              <Select value={movement.type} onValueChange={changeMovementType}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MOVEMENT_TYPES.map((type) => (
                    <SelectItem key={type.value} value={type.value}>{type.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {movement.type === 'adjustment' && (
              <div className="grid gap-2">
                <Label>Direction</Label>
                <Select
                  value={movement.direction}
                  onValueChange={(value) => setMovement({ ...movement, direction: value })}
                >
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="in">Increase drawer</SelectItem>
                    <SelectItem value="out">Reduce drawer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid gap-2">
              <Label htmlFor="movement-amount">Amount</Label>
              <Input
                id="movement-amount"
                type="number"
                min="0"
                step="0.01"
                value={movement.amount}
                onChange={(event) => setMovement({ ...movement, amount: event.target.value })}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="movement-reason">Reason</Label>
              <Textarea
                id="movement-reason"
                value={movement.reason}
                onChange={(event) => setMovement({ ...movement, reason: event.target.value })}
                placeholder="Change float top-up, supplier paid in cash…"
              />
            </div>
            <div className="flex gap-2 text-xs text-muted-foreground">
              {movement.direction === 'in' ? (
                <ArrowUpCircle className="h-4 w-4 text-green-600" />
              ) : (
                <ArrowDownCircle className="h-4 w-4 text-red-600" />
              )}
              This will {movement.direction === 'in' ? 'increase' : 'reduce'} the expected cash for the shift.
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMovementTarget(null)} disabled={savingMovement}>Cancel</Button>
            <Button onClick={saveMovement} disabled={savingMovement}>
              {savingMovement ? 'Saving…' : 'Record movement'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Branch stock */}
      <Dialog open={stockOpen} onOpenChange={setStockOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Boxes className="h-5 w-5" /> Branch stock
            </DialogTitle>
            <DialogDescription>
              Control how much of each product is available at a branch. POS sales decrement the branch and product totals together.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2">
            <Label>Branch</Label>
            <Select value={stockLocationId} onValueChange={changeStockBranch}>
              <SelectTrigger className="w-full sm:max-w-sm">
                <SelectValue placeholder="Choose a branch" />
              </SelectTrigger>
              <SelectContent>
                {locations.map((location) => (
                  <SelectItem key={location._id} value={String(location._id)}>
                    {location.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <p className="rounded-lg bg-secondary px-3 py-2 text-xs text-muted-foreground">
            Changing a branch quantity adjusts the product&apos;s total stock by the same difference, so a sale can never take stock the branch does not have.
          </p>

          {stockLoading ? (
            <div className="flex items-center justify-center py-10 text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading branch stock…
            </div>
          ) : stockLevels.length === 0 ? (
            <div className="rounded-xl border border-dashed py-8 text-center text-sm text-muted-foreground">
              No products are stocked at this branch yet. Add the first allocation below.
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead className="text-right">Total stock</TableHead>
                    <TableHead className="text-right">At this branch</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stockLevels.map((level) => {
                    const key = String(level.productId);
                    const product = stockProducts.find((row) => String(row._id) === key);
                    return (
                      <TableRow key={level._id || key}>
                        <TableCell>
                          <div className="font-medium">{product?.name || level.product?.name || 'Product'}</div>
                          <div className="text-xs text-muted-foreground">{product?.sku || level.product?.sku || ''}</div>
                        </TableCell>
                        <TableCell className="text-right">
                          {product ? Number(product.availableStock ?? product.stockQuantity) || 0 : '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          <Input
                            type="number"
                            min="0"
                            step="1"
                            value={stockDrafts[key] ?? String(level.quantity)}
                            onChange={(event) =>
                              setStockDrafts((current) => ({ ...current, [key]: event.target.value }))
                            }
                            className="ml-auto w-24 text-right"
                            aria-label={`Branch stock for ${product?.name || 'product'}`}
                          />
                        </TableCell>
                        <TableCell>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => saveStockLevel(level)}
                            disabled={savingStockId === key}
                          >
                            {savingStockId === key ? 'Saving…' : 'Save'}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          <div className="rounded-xl border bg-secondary/40 p-4">
            <p className="mb-3 text-sm font-semibold">Stock another product at this branch</p>
            <div className="grid gap-3 sm:grid-cols-[1fr_140px_auto]">
              <Select
                value={newStock.productId}
                onValueChange={(value) => setNewStock((current) => ({ ...current, productId: value }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Choose a product" />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  {stockProducts
                    .filter(
                      (product) =>
                        !stockLevels.some((level) => String(level.productId) === String(product._id))
                    )
                    .map((product) => (
                      <SelectItem key={product._id} value={String(product._id)}>
                        {product.name} · {Number(product.availableStock ?? product.stockQuantity) || 0} total
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <Input
                type="number"
                min="0"
                step="1"
                value={newStock.quantity}
                onChange={(event) => setNewStock((current) => ({ ...current, quantity: event.target.value }))}
                placeholder="Quantity"
              />
              <Button onClick={addStockLevel} disabled={Boolean(savingStockId)}>
                <Plus className="mr-2 h-4 w-4" /> Add
              </Button>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setStockOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
