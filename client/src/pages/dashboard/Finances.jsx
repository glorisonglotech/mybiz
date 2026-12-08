import { useState, useEffect, useMemo } from "react";
import { toast } from "sonner";
import { TrendingUp, TrendingDown, Plus, Download, Search } from "lucide-react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ComprehensiveGraphs from "@/components/ComprehensiveGraphs";
import WalletDashboard from "@/components/wallet/WalletDashboard";
import EmployeePayment from "@/components/payments/EmployeePayment";
import { useSocket } from "@/context/SocketContext";
import { useAuth } from "@/context/AuthContext";
import { useFinancial } from "@/context/FinancialContext";

const REFRESH_MS = 120000;

const expenseCategories = [
  { value: "office", label: "Office supplies" },
  { value: "marketing", label: "Marketing" },
  { value: "transport", label: "Transport" },
  { value: "utilities", label: "Utilities" },
  { value: "other", label: "Other" },
];

const emptyInvoice = { clientName: "", clientEmail: "", amount: "", dueDate: "", description: "" };
const emptyExpense = { description: "", amount: "", category: "office", notes: "" };

/* -------------------- Helpers -------------------- */

const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}` });

const formatMoney = (n) => `KES ${Math.round(Number(n) || 0).toLocaleString("en-KE")}`;

const pad = (n) => String(n).padStart(2, "0");
const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const dayKey = (d) => `${monthKey(d)}-${pad(d.getDate())}`;

const dateOf = (item) => {
  const d = new Date(item.createdAt || item.date);
  return Number.isNaN(d.getTime()) ? null : d;
};

const pctChange = (current, previous) =>
  previous > 0 ? ((current - previous) / previous) * 100 : null;

const extractInvoices = (payload) => {
  if (Array.isArray(payload)) return payload;
  return payload?.invoices || payload?.items || payload?.data || [];
};

const normalizeInvoice = (inv) => ({
  id: inv._id || inv.id,
  number: inv.invoiceNumber || "",
  customerName: inv.customerName ?? inv.clientName ?? inv.customer?.name ?? "",
  totalAmount: Number(inv.totalAmount ?? inv.amount ?? 0),
  paymentStatus: inv.paymentStatus ?? inv.status ?? "pending",
  dueDate: inv.dueDate || null,
});

// Unpaid and past its due date counts as overdue, even if the server hasn't flagged it
const effectiveStatus = (inv) => {
  const s = String(inv.paymentStatus || "pending").toLowerCase();
  if (s === "paid" || s === "completed") return "paid";
  if (s === "overdue") return "overdue";
  if (inv.dueDate) {
    const due = new Date(inv.dueDate);
    if (!Number.isNaN(due.getTime()) && due < new Date(new Date().setHours(0, 0, 0, 0))) {
      return "overdue";
    }
  }
  return "pending";
};

const toCsv = (rows) =>
  rows
    .map((row) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\n");

const downloadCsv = (filename, rows) => {
  const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const inputClass =
  "h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0";
const labelClass = "text-base font-semibold text-foreground";
const dialogClass = "max-h-[90vh] overflow-y-auto rounded-3xl border-0 p-7 sm:max-w-lg sm:p-8";
const dialogTitleClass = "text-2xl font-extrabold tracking-tight";
const cancelBtn = "h-11 rounded-full px-6 text-base font-semibold";
const primaryBtn = "h-11 rounded-full px-6 text-base font-semibold text-white";

/* -------------------- Small components -------------------- */

function Field({ id, label, children }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id} className={labelClass}>
        {label}
      </Label>
      {children}
    </div>
  );
}

function SectionTitle({ title, note, action }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">{title}</h2>
        {note && <p className="mt-1 text-base text-muted-foreground">{note}</p>}
      </div>
      {action}
    </div>
  );
}

// `goodWhen` says which direction is good news: more revenue is good, more expenses is not
function ChangePill({ pct, goodWhen = "up", onDark = false }) {
  if (pct === null || pct === undefined) return null;

  const rising = pct >= 0;
  const good = goodWhen === "up" ? rising : !rising;
  const Icon = rising ? TrendingUp : TrendingDown;
  const text = `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold",
        onDark
          ? good
            ? "bg-primary text-white"
            : "bg-destructive text-white"
          : good
            ? "bg-accent text-accent-foreground"
            : "bg-destructive/10 text-destructive"
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {text}
    </span>
  );
}

function StatusPill({ status }) {
  const styles = {
    paid: "bg-accent text-accent-foreground",
    pending: "bg-amber-100 text-amber-900",
    overdue: "bg-destructive/10 text-destructive",
    completed: "bg-accent text-accent-foreground",
    failed: "bg-destructive/10 text-destructive",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold capitalize",
        styles[String(status).toLowerCase()] || "border border-gray-200 bg-white text-foreground"
      )}
    >
      {status}
    </span>
  );
}

function EmptyChart({ title, message, height = 300 }) {
  return (
    <div
      className="flex flex-col items-center justify-center rounded-3xl border border-gray-200 bg-white px-6 text-center"
      style={{ minHeight: height }}
    >
      <p className="text-lg font-semibold text-foreground">{title}</p>
      <p className="mt-1 max-w-xs text-base text-muted-foreground">{message}</p>
    </div>
  );
}

/* -------------------- Page -------------------- */

const Finances = () => {
  const { isAuthenticated, loading } = useAuth();
  const {
    summary: financialSummaryData,
    transactions: recentTransactions,
    loading: financialLoading,
    refreshFinancialData,
  } = useFinancial();
  const { socket, connected } = useSocket();

  const financialSummary = financialSummaryData || {
    totalRevenue: "KES 0",
    totalExpenses: "KES 0",
    netProfit: "KES 0",
    pendingInvoices: "KES 0",
  };
  const transactions = Array.isArray(recentTransactions) ? recentTransactions : [];

  const [invoices, setInvoices] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [orders, setOrders] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [saving, setSaving] = useState(false);

  const [isInvoiceOpen, setIsInvoiceOpen] = useState(false);
  const [newInvoice, setNewInvoice] = useState(emptyInvoice);
  const [isExpenseOpen, setIsExpenseOpen] = useState(false);
  const [newExpense, setNewExpense] = useState(emptyExpense);

  /* ---- Data ---- */

  useEffect(() => {
    if (!isAuthenticated) return undefined;

    let cancelled = false;

    const load = async () => {
      try {
        const headers = authHeaders();
        const [invoicesRes, expensesRes, ordersRes] = await Promise.all([
          api.get("/invoices", { headers }).catch(() => ({ data: [] })),
          api.get("/expenses", { headers }).catch(() => ({ data: [] })),
          api.get("/orders", { headers }).catch(() => ({ data: [] })),
        ]);

        if (cancelled) return;
        setInvoices(extractInvoices(invoicesRes.data).map(normalizeInvoice));
        setExpenses(Array.isArray(expensesRes.data) ? expensesRes.data : []);
        setOrders(Array.isArray(ordersRes.data) ? ordersRes.data : []);
      } catch (error) {
        toast.error("Error fetching financial data.");
        console.error("Error fetching financial data:", error);
      }
    };

    load();
    const id = setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [isAuthenticated]);

  // Live updates
  useEffect(() => {
    if (!socket || !connected) return undefined;

    const add = (setter, item) =>
      setter((prev) =>
        prev.some((x) => (x._id || x.id) === (item._id || item.id)) ? prev : [item, ...prev]
      );
    const replace = (setter, item) =>
      setter((prev) => prev.map((x) => ((x._id || x.id) === (item._id || item.id) ? item : x)));

    const handlers = {
      new_order: (order) => {
        add(setOrders, order);
        toast.success("New order received.");
        refreshFinancialData();
      },
      order_updated: (order) => {
        replace(setOrders, order);
        refreshFinancialData();
      },
      new_invoice: (invoice) => {
        setInvoices((prev) => {
          const n = normalizeInvoice(invoice);
          return prev.some((x) => x.id === n.id) ? prev : [n, ...prev];
        });
        toast.success("New invoice created.");
        refreshFinancialData();
      },
      invoice_updated: (invoice) => {
        const n = normalizeInvoice(invoice);
        setInvoices((prev) => prev.map((x) => (x.id === n.id ? n : x)));
        refreshFinancialData();
      },
      new_expense: (expense) => {
        add(setExpenses, expense);
        toast.success("New expense recorded.");
        refreshFinancialData();
      },
      expense_updated: (expense) => {
        replace(setExpenses, expense);
        refreshFinancialData();
      },
    };

    Object.entries(handlers).forEach(([event, fn]) => socket.on(event, fn));
    return () => {
      Object.entries(handlers).forEach(([event, fn]) => socket.off(event, fn));
    };
  }, [socket, connected, refreshFinancialData]);

  /* ---- Derived numbers ---- */

  const growth = useMemo(() => {
    const now = new Date();
    const thisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    const sum = (list, field, from, to) =>
      list
        .filter((item) => {
          const d = dateOf(item);
          return d && d >= from && (!to || d < to);
        })
        .reduce((total, item) => total + (Number(item[field]) || 0), 0);

    const revNow = sum(orders, "total", thisMonth);
    const revPrev = sum(orders, "total", lastMonth, thisMonth);
    const expNow = sum(expenses, "amount", thisMonth);
    const expPrev = sum(expenses, "amount", lastMonth, thisMonth);

    return {
      revenue: pctChange(revNow, revPrev),
      expenses: pctChange(expNow, expPrev),
      profit: pctChange(revNow - expNow, revPrev - expPrev),
    };
  }, [orders, expenses]);

  const pendingCount = useMemo(
    () => invoices.filter((inv) => effectiveStatus(inv) !== "paid").length,
    [invoices]
  );

  const monthly = useMemo(() => {
    const now = new Date();
    const months = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({
        key: monthKey(d),
        name: d.toLocaleDateString("en-GB", { month: "short", year: "2-digit" }),
        revenue: 0,
        expenses: 0,
        profit: 0,
      });
    }
    const byKey = new Map(months.map((m) => [m.key, m]));

    orders.forEach((o) => {
      const d = dateOf(o);
      const m = d && byKey.get(monthKey(d));
      if (m) m.revenue += Number(o.total) || 0;
    });
    expenses.forEach((e) => {
      const d = dateOf(e);
      const m = d && byKey.get(monthKey(d));
      if (m) m.expenses += Number(e.amount) || 0;
    });
    months.forEach((m) => {
      m.profit = m.revenue - m.expenses;
    });
    return months;
  }, [orders, expenses]);

  const cashFlow = useMemo(() => {
    const now = new Date();
    const days = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      days.push({
        key: dayKey(d),
        date: dayKey(d),
        name: d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
        revenue: 0,
        expenses: 0,
        value: 0,
      });
    }
    const byKey = new Map(days.map((d) => [d.key, d]));

    orders.forEach((o) => {
      const d = dateOf(o);
      const day = d && byKey.get(dayKey(d));
      if (day) day.revenue += Number(o.total) || 0;
    });
    expenses.forEach((e) => {
      const d = dateOf(e);
      const day = d && byKey.get(dayKey(d));
      if (day) day.expenses += Number(e.amount) || 0;
    });
    days.forEach((d) => {
      d.value = d.revenue - d.expenses;
    });
    return days;
  }, [orders, expenses]);

  const expenseByCategory = useMemo(() => {
    const totals = {};
    expenses.forEach((e) => {
      const cat = e.category || "Other";
      totals[cat] = (totals[cat] || 0) + (Number(e.amount) || 0);
    });
    return Object.entries(totals)
      .map(([name, value]) => ({ name, value }))
      .filter((c) => c.value > 0)
      .sort((a, b) => b.value - a.value);
  }, [expenses]);

  const invoiceStatusData = useMemo(() => {
    const counts = { Paid: 0, Pending: 0, Overdue: 0 };
    invoices.forEach((inv) => {
      const s = effectiveStatus(inv);
      if (s === "paid") counts.Paid += 1;
      else if (s === "overdue") counts.Overdue += 1;
      else counts.Pending += 1;
    });
    return Object.entries(counts).map(([name, value]) => ({ name, value }));
  }, [invoices]);

  const filteredInvoices = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter(
      (inv) =>
        inv.customerName.toLowerCase().includes(q) ||
        String(inv.number || inv.id).toLowerCase().includes(q) ||
        effectiveStatus(inv).includes(q)
    );
  }, [invoices, searchTerm]);

  const hasActivity = orders.length > 0 || expenses.length > 0;

  /* ---- Actions ---- */

  const handleExpenseSubmit = async () => {
    const amount = Number(newExpense.amount);
    if (!newExpense.description.trim() || !amount || amount <= 0) {
      toast.error("Please enter a description and an amount.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        description: newExpense.description.trim(),
        amount,
        category: newExpense.category,
      };
      if (newExpense.notes.trim()) payload.notes = newExpense.notes.trim();

      const response = await api.post("/expenses", payload, { headers: authHeaders() });
      if (response.data && typeof response.data === "object") {
        setExpenses((prev) => [response.data, ...prev]);
      }
      toast.success("Expense recorded.");
      setIsExpenseOpen(false);
      setNewExpense(emptyExpense);
      refreshFinancialData();
    } catch (error) {
      toast.error(error.response?.data?.error || "Error adding expense.");
      console.error("Error adding expense:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleInvoiceSubmit = async () => {
    if (!localStorage.getItem("token")) {
      toast.error("Please log in first.");
      return;
    }

    const { clientName, clientEmail, amount, dueDate, description } = newInvoice;
    if (!clientName || !clientEmail || !amount || !dueDate) {
      toast.error("Please fill in all required fields.");
      return;
    }

    setSaving(true);
    try {
      const response = await api.post(
        "/invoices",
        {
          customerName: clientName,
          clientEmail,
          totalAmount: Number(amount),
          dueDate,
          description,
        },
        { headers: authHeaders() }
      );

      const created = normalizeInvoice(response.data);
      setInvoices((prev) => (prev.some((x) => x.id === created.id) ? prev : [created, ...prev]));
      toast.success("Invoice created.");
      setIsInvoiceOpen(false);
      setNewInvoice(emptyInvoice);
      refreshFinancialData();
    } catch (error) {
      toast.error(error.response?.data?.error || "Error creating invoice.");
      console.error("Error creating invoice:", error);
    } finally {
      setSaving(false);
    }
  };

  const exportInvoices = () =>
    downloadCsv("invoices.csv", [
      ["Invoice", "Client", "Amount (KES)", "Due date", "Status"],
      ...filteredInvoices.map((inv) => [
        inv.number || inv.id,
        inv.customerName,
        inv.totalAmount,
        inv.dueDate ? new Date(inv.dueDate).toLocaleDateString("en-GB") : "",
        effectiveStatus(inv),
      ]),
    ]);

  /* ---- Guards ---- */

  // Only block the page on the very first load, so refreshes don't wipe open dialogs
  if (loading || (financialLoading && !financialSummaryData)) {
    return (
      <div role="status" className="py-24 text-center text-base text-muted-foreground">
        Loading your finances...
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <p className="py-24 text-center text-base text-muted-foreground">
        Please log in to manage your finances.
      </p>
    );
  }

  return (
    <div className="space-y-14 pb-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
            Where the money <span className="text-muted-foreground">stands.</span>
          </h1>
          <p className="mt-3 text-lg text-muted-foreground">
            Your wallet, income, expenses and invoices in one place.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            className="h-11 rounded-full border-gray-200 bg-white px-5 text-base font-semibold"
            onClick={() => setIsExpenseOpen(true)}
          >
            Add expense
          </Button>
          <Button
            className="h-11 rounded-full px-6 text-base font-semibold text-white shadow-[0_5px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:shadow-[0_3px_0_0_rgb(0_0_0/0.18)]"
            onClick={() => setIsInvoiceOpen(true)}
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            Create invoice
          </Button>
        </div>
      </div>

      {/* Wallet */}
      <WalletDashboard onBalanceUpdate={refreshFinancialData} />

      {/* Numbers */}
      <section aria-label="Financial summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex flex-col justify-between rounded-3xl bg-stone-950 p-7 text-white sm:col-span-2 xl:row-span-2 xl:p-8">
          <p className="text-base font-medium text-white/70">Total revenue</p>
          <div className="mt-16 xl:mt-24">
            <p className="break-words text-4xl font-extrabold leading-none tracking-tight text-white sm:text-5xl">
              {financialSummary.totalRevenue}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <ChangePill pct={growth.revenue} onDark />
              <span className="text-base text-white/70">
                {growth.revenue === null ? "No earlier month to compare" : "vs. last month"}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
          <p className="text-base font-medium text-muted-foreground">Expenses</p>
          <div className="mt-8">
            <p className="truncate text-3xl font-extrabold tracking-tight text-foreground">
              {financialSummary.totalExpenses}
            </p>
            <div className="mt-3">
              <ChangePill pct={growth.expenses} goodWhen="down" />
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
          <p className="text-base font-medium text-muted-foreground">Net profit</p>
          <div className="mt-8">
            <p className="truncate text-3xl font-extrabold tracking-tight text-foreground">
              {financialSummary.netProfit}
            </p>
            <div className="mt-3">
              <ChangePill pct={growth.profit} />
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6 sm:col-span-2">
          <p className="text-base font-medium text-muted-foreground">Waiting to be paid</p>
          <div className="mt-8">
            <p className="truncate text-4xl font-extrabold tracking-tight text-foreground">
              {financialSummary.pendingInvoices}
            </p>
            <p className="mt-3 text-sm text-muted-foreground">
              {pendingCount} unpaid {pendingCount === 1 ? "invoice" : "invoices"}
            </p>
          </div>
        </div>
      </section>

      {/* Charts */}
      <section aria-label="Charts">
        <SectionTitle title="The trend" note="Money in and money out." />

        {!hasActivity ? (
          <EmptyChart
            title="Nothing to chart yet"
            message="Charts fill in as orders and expenses are recorded."
            height={350}
          />
        ) : (
          <div className="space-y-6">
            <ComprehensiveGraphs
              title="Revenue vs expenses"
              description="Last 12 months"
              type="composed"
              defaultType="composed"
              data={monthly}
              height={350}
            />
            <ComprehensiveGraphs
              title="Cash flow"
              description="Last 30 days: revenue minus expenses"
              type="line"
              defaultType="line"
              data={cashFlow}
              height={300}
            />
          </div>
        )}

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {expenseByCategory.length > 0 ? (
            <ComprehensiveGraphs
              title="Where expenses go"
              description="By category"
              type="pie"
              defaultType="pie"
              data={expenseByCategory}
              height={300}
              showControls={false}
            />
          ) : (
            <EmptyChart
              title="Where expenses go"
              message="Record an expense to see it broken down by category."
            />
          )}

          {invoices.length > 0 ? (
            <ComprehensiveGraphs
              title="Invoice status"
              description="Paid, pending and overdue"
              type="bar"
              defaultType="bar"
              data={invoiceStatusData}
              height={300}
              showControls={false}
            />
          ) : (
            <EmptyChart
              title="Invoice status"
              message="Create an invoice to track whether it gets paid."
            />
          )}
        </div>
      </section>

      {/* Pay the team */}
      <section aria-label="Pay your team">
        <SectionTitle
          title="Pay your team"
          note="Pay employees and contractors from your wallet or by direct transfer. Every payment is logged."
        />
        <EmployeePayment onSuccess={refreshFinancialData} />
      </section>

      {/* Transactions and invoices */}
      <div className="grid gap-12 lg:grid-cols-5">
        <section className="lg:col-span-2" aria-label="Recent transactions">
          <SectionTitle title="Recent transactions" />
          {transactions.length === 0 ? (
            <p className="rounded-3xl border border-gray-200 bg-white p-6 text-base text-muted-foreground">
              No transactions yet.
            </p>
          ) : (
            <ul className="divide-y divide-gray-200">
              {transactions.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-4 py-4">
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold text-foreground">
                      {t.description}
                    </p>
                    <p className="text-sm text-muted-foreground">{t.date}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p
                      className={cn(
                        "text-base font-bold tabular-nums",
                        t.type === "income" ? "text-primary" : "text-destructive"
                      )}
                    >
                      {t.type === "income" ? "+" : "-"}
                      {t.amount}
                    </p>
                    <StatusPill status={t.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="lg:col-span-3" aria-label="Invoices">
          <SectionTitle
            title="Invoices"
            action={
              <Button
                variant="outline"
                className="h-10 rounded-full border-gray-200 bg-white px-5 text-base font-semibold"
                onClick={exportInvoices}
                disabled={filteredInvoices.length === 0}
              >
                <Download className="mr-2 h-4 w-4" aria-hidden="true" />
                Export CSV
              </Button>
            }
          />

          <div className="relative mb-4 max-w-sm">
            <Search
              className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="Search invoices"
              placeholder="Search by client, number or status"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-11 rounded-full border-2 border-gray-200 bg-white pl-11 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
            />
          </div>

          {invoices.length === 0 ? (
            <div className="flex flex-col items-center rounded-3xl border border-gray-200 bg-white px-6 py-12 text-center">
              <p className="text-xl font-bold tracking-tight">No invoices yet.</p>
              <Button className={cn(primaryBtn, "mt-5")} onClick={() => setIsInvoiceOpen(true)}>
                <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                Create invoice
              </Button>
            </div>
          ) : filteredInvoices.length === 0 ? (
            <p className="rounded-3xl border border-gray-200 bg-white px-6 py-10 text-center text-base text-muted-foreground">
              No invoices match your search.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-3xl border border-gray-200 bg-white">
              <table className="w-full min-w-[520px] text-left text-base">
                <thead>
                  <tr className="border-b border-gray-200">
                    {["Invoice", "Client", "Amount", "Due", "Status"].map((h) => (
                      <th
                        key={h}
                        scope="col"
                        className="px-4 py-3.5 font-mono text-sm font-medium uppercase tracking-widest text-muted-foreground"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="border-b border-gray-200 last:border-0">
                      <td className="px-4 py-4 font-mono text-sm text-muted-foreground">
                        {inv.number || String(inv.id).slice(-6)}
                      </td>
                      <td className="px-4 py-4 font-semibold text-foreground">{inv.customerName}</td>
                      <td className="px-4 py-4 font-bold tabular-nums text-foreground">
                        {formatMoney(inv.totalAmount)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-muted-foreground">
                        {inv.dueDate
                          ? new Date(inv.dueDate).toLocaleDateString("en-GB", {
                              day: "numeric",
                              month: "short",
                            })
                          : "-"}
                      </td>
                      <td className="px-4 py-4">
                        <StatusPill status={effectiveStatus(inv)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Add expense */}
      <Dialog open={isExpenseOpen} onOpenChange={setIsExpenseOpen}>
        <DialogContent className={dialogClass}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Record an expense</DialogTitle>
            <DialogDescription className="text-base">
              Money your business spent.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-5 py-2">
            <Field id="expense-description" label="Description">
              <Input
                id="expense-description"
                className={inputClass}
                placeholder="e.g. Printer paper"
                value={newExpense.description}
                onChange={(e) => setNewExpense((p) => ({ ...p, description: e.target.value }))}
              />
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="expense-amount" label="Amount (KES)">
                <Input
                  id="expense-amount"
                  type="number"
                  min="0"
                  className={inputClass}
                  placeholder="0"
                  value={newExpense.amount}
                  onChange={(e) => setNewExpense((p) => ({ ...p, amount: e.target.value }))}
                />
              </Field>
              <Field id="expense-category" label="Category">
                <select
                  id="expense-category"
                  value={newExpense.category}
                  onChange={(e) => setNewExpense((p) => ({ ...p, category: e.target.value }))}
                  className="h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground outline-none focus:border-foreground"
                >
                  {expenseCategories.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field id="expense-notes" label="Notes (optional)">
              <Textarea
                id="expense-notes"
                rows={3}
                className="resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
                value={newExpense.notes}
                onChange={(e) => setNewExpense((p) => ({ ...p, notes: e.target.value }))}
              />
            </Field>
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setIsExpenseOpen(false)}>
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={handleExpenseSubmit} disabled={saving}>
              {saving ? "Saving..." : "Record expense"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create invoice */}
      <Dialog open={isInvoiceOpen} onOpenChange={setIsInvoiceOpen}>
        <DialogContent className={dialogClass}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Create an invoice</DialogTitle>
            <DialogDescription className="text-base">
              We&rsquo;ll send it to your client by email.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-5 py-2">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="client-name" label="Client name">
                <Input
                  id="client-name"
                  className={inputClass}
                  value={newInvoice.clientName}
                  onChange={(e) => setNewInvoice((p) => ({ ...p, clientName: e.target.value }))}
                />
              </Field>
              <Field id="client-email" label="Client email">
                <Input
                  id="client-email"
                  type="email"
                  className={inputClass}
                  placeholder="client@example.com"
                  value={newInvoice.clientEmail}
                  onChange={(e) => setNewInvoice((p) => ({ ...p, clientEmail: e.target.value }))}
                />
              </Field>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="invoice-amount" label="Amount (KES)">
                <Input
                  id="invoice-amount"
                  type="number"
                  min="0"
                  className={inputClass}
                  placeholder="0"
                  value={newInvoice.amount}
                  onChange={(e) => setNewInvoice((p) => ({ ...p, amount: e.target.value }))}
                />
              </Field>
              <Field id="due-date" label="Due date">
                <Input
                  id="due-date"
                  type="date"
                  className={inputClass}
                  value={newInvoice.dueDate}
                  onChange={(e) => setNewInvoice((p) => ({ ...p, dueDate: e.target.value }))}
                />
              </Field>
            </div>
            <Field id="invoice-description" label="Description (optional)">
              <Textarea
                id="invoice-description"
                rows={3}
                className="resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
                placeholder="What the invoice is for"
                value={newInvoice.description}
                onChange={(e) => setNewInvoice((p) => ({ ...p, description: e.target.value }))}
              />
            </Field>
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setIsInvoiceOpen(false)}>
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={handleInvoiceSubmit} disabled={saving}>
              {saving ? "Creating..." : "Create invoice"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Finances;