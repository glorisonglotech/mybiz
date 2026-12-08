import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { Smartphone, ArrowDownToLine, AlertCircle } from "lucide-react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSocket } from "@/context/SocketContext";
import { useAuth } from "@/context/AuthContext";

const QUICK_AMOUNTS = [500, 1000, 2000, 5000];
const STK_WAIT_MS = 120000;

const inputClass =
  "h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0";

export default function WalletDashboard({ onBalanceUpdate }) {
  const { socket, connected } = useSocket();
  const { user } = useAuth();

  const [wallet, setWallet] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [stkAmount, setStkAmount] = useState("");
  const [stkProcessing, setStkProcessing] = useState(false);
  const stkTimer = useRef(null);

  const [isDepositOpen, setIsDepositOpen] = useState(false);
  const [depositAmount, setDepositAmount] = useState("");
  const [depositing, setDepositing] = useState(false);

  // Keep the latest callback without re-attaching socket listeners each render
  const onBalanceRef = useRef(onBalanceUpdate);
  useEffect(() => {
    onBalanceRef.current = onBalanceUpdate;
  }, [onBalanceUpdate]);

  const currency = wallet?.currency || "KES";
  const money = (n) => `${currency} ${(Number(n) || 0).toLocaleString("en-KE")}`;

  /* ---- Load ---- */

  const fetchWallet = async () => {
    try {
      const response = await api.get("/wallet");
      setWallet(response.data);
      setError(null);
    } catch (err) {
      console.error("Error fetching wallet:", err);
      setError("Couldn't load your wallet.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchWallet();
  }, []);

  const stopWaiting = () => {
    clearTimeout(stkTimer.current);
    setStkProcessing(false);
  };

  useEffect(() => () => clearTimeout(stkTimer.current), []);

  /* ---- Live updates ---- */

  useEffect(() => {
    if (!socket || !connected) return undefined;

    const setBalance = (balance) =>
      setWallet((prev) => (prev ? { ...prev, balance } : prev));

    const handlers = {
      wallet_updated: (data) => {
        setBalance(data.balance);
        toast.success(`Wallet ${data.type}: ${data.transaction?.description}`);
        onBalanceRef.current?.(data.balance);
      },
      payment_success: (data) => {
        setBalance(data.balance);
        stopWaiting();
        toast.success(`Payment received. Receipt: ${data.receipt}`);
        onBalanceRef.current?.(data.balance);
      },
      payment_failed: (data) => {
        stopWaiting();
        toast.error(`Payment failed: ${data.reason}`);
      },
      mpesa_initiated: (data) => {
        toast.info(data.message || "Check your phone for the M-Pesa prompt.", {
          duration: 10000,
        });
      },
    };

    Object.entries(handlers).forEach(([event, fn]) => socket.on(event, fn));
    return () => {
      Object.entries(handlers).forEach(([event, fn]) => socket.off(event, fn));
    };
  }, [socket, connected]);

  /* ---- Actions ---- */

  const handleSTKPush = async () => {
    const amount = Number(stkAmount);
    if (!amount || amount <= 0) {
      toast.error("Please enter a valid amount.");
      return;
    }

    setStkProcessing(true);
    // If no answer ever arrives (prompt ignored, phone off), stop waiting
    clearTimeout(stkTimer.current);
    stkTimer.current = setTimeout(() => {
      setStkProcessing(false);
      toast.info("We haven't heard back. If you paid, your balance will update shortly.");
    }, STK_WAIT_MS);

    try {
      const response = await api.post("/mpesa/stk-push", {
        phone: "", // the server uses the phone on your profile
        amount,
        accountReference: "WALLET_TOPUP",
        transactionDesc: "Wallet top-up via M-Pesa",
      });
      toast.success(response.data.message);
      setStkAmount("");
    } catch (err) {
      stopWaiting();
      toast.error(err.response?.data?.error || "Failed to start the payment.");
    }
  };

  const handleDeposit = async () => {
    const amount = Number(depositAmount);
    if (!amount || amount <= 0) {
      toast.error("Please enter a valid amount.");
      return;
    }

    setDepositing(true);
    try {
      const response = await api.post("/wallet/deposit", {
        amount,
        source: "manual",
        description: "Wallet deposit from manual",
      });
      toast.success(response.data.message);
      await fetchWallet();
      onBalanceRef.current?.(response.data.wallet?.balance);
      setIsDepositOpen(false);
      setDepositAmount("");
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to deposit.");
    } finally {
      setDepositing(false);
    }
  };

  /* ---- Render ---- */

  if (loading) {
    return (
      <div className="grid gap-4 lg:grid-cols-5" aria-hidden="true">
        <div className="h-64 animate-pulse rounded-3xl border border-gray-200 bg-white lg:col-span-3" />
        <div className="h-64 animate-pulse rounded-3xl border border-gray-200 bg-white lg:col-span-2" />
      </div>
    );
  }

  if (error && !wallet) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-3 rounded-2xl bg-destructive/10 px-5 py-4 text-base font-medium text-destructive"
      >
        <AlertCircle className="h-5 w-5" aria-hidden="true" />
        <span className="flex-1">{error}</span>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            fetchWallet();
          }}
          className="font-semibold underline underline-offset-4"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <section aria-label="Wallet" className="grid gap-4 lg:grid-cols-5">
      {/* Balance */}
      <div className="flex flex-col justify-between rounded-3xl bg-stone-950 p-7 text-white lg:col-span-3 lg:p-8">
        <div className="flex items-center justify-between gap-3">
          <p className="text-base font-medium text-white/70">Wallet balance</p>
          {connected && (
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-sm font-semibold text-white">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75" />
                <span className="relative h-2 w-2 rounded-full bg-primary" />
              </span>
              Live
            </span>
          )}
        </div>

        <div className="mt-12">
          <p className="break-words text-5xl font-extrabold leading-none tracking-tight text-white sm:text-6xl">
            {money(wallet?.balance)}
          </p>

          <dl className="mt-8 flex flex-wrap gap-x-10 gap-y-4">
            {wallet?.dailyLimit ? (
              <div>
                <dt className="text-sm text-white/60">Daily limit</dt>
                <dd className="text-lg font-bold tabular-nums text-white">
                  {money(wallet.dailyLimit)}
                </dd>
              </div>
            ) : null}
            {wallet?.todaySpent !== undefined && wallet?.dailyLimit ? (
              <div>
                <dt className="text-sm text-white/60">Used today</dt>
                <dd className="text-lg font-bold tabular-nums text-white">
                  {money(wallet.todaySpent)}
                </dd>
              </div>
            ) : null}
            <div>
              <dt className="text-sm text-white/60">Transactions</dt>
              <dd className="text-lg font-bold tabular-nums text-white">
                {(wallet?.totalTransactions || 0).toLocaleString()}
              </dd>
            </div>
          </dl>
        </div>

        <div className="mt-8">
          <Button
            className="h-11 rounded-full bg-white px-6 text-base font-semibold text-stone-950 hover:bg-white/90"
            onClick={() => setIsDepositOpen(true)}
          >
            <ArrowDownToLine className="mr-2 h-4 w-4" aria-hidden="true" />
            Deposit
          </Button>
        </div>
      </div>

      {/* M-Pesa top-up */}
      <div className="flex flex-col rounded-3xl border border-gray-200 bg-white p-7 lg:col-span-2 lg:p-8">
        <p className="flex items-center gap-2 text-base font-medium text-muted-foreground">
          <Smartphone className="h-5 w-5 text-primary" aria-hidden="true" />
          Top up with M-Pesa
        </p>
        <p className="mt-2 text-lg font-semibold text-foreground">
          {user?.phone ? (
            <>
              We&rsquo;ll send a prompt to <span className="tabular-nums">{user.phone}</span>
            </>
          ) : (
            "Add a phone number to your profile to use M-Pesa"
          )}
        </p>

        <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Quick amounts">
          {QUICK_AMOUNTS.map((amount) => (
            <button
              key={amount}
              type="button"
              disabled={stkProcessing}
              onClick={() => setStkAmount(String(amount))}
              aria-pressed={Number(stkAmount) === amount}
              className={cn(
                "rounded-full border px-4 py-2 text-base font-semibold tabular-nums transition-colors disabled:opacity-60",
                Number(stkAmount) === amount
                  ? "border-foreground bg-foreground text-white"
                  : "border-gray-200 bg-white text-foreground hover:border-foreground hover:bg-gray-50"
              )}
            >
              {amount.toLocaleString()}
            </button>
          ))}
        </div>

        <div className="mt-4 flex gap-2">
          <label htmlFor="stk-amount" className="sr-only">
            Amount in KES
          </label>
          <Input
            id="stk-amount"
            type="number"
            min="1"
            placeholder="Amount (KES)"
            value={stkAmount}
            onChange={(e) => setStkAmount(e.target.value)}
            disabled={stkProcessing}
            className="h-12 flex-1 rounded-full border-2 border-gray-200 bg-white px-5 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
          />
          <Button
            onClick={handleSTKPush}
            disabled={stkProcessing || !stkAmount || !user?.phone}
            className="h-12 rounded-full px-6 text-base font-semibold text-white"
          >
            {stkProcessing ? "Waiting..." : "Pay"}
          </Button>
        </div>

        {stkProcessing && (
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-muted-foreground">
            <span>Check your phone and enter your M-Pesa PIN.</span>
            <button
              type="button"
              onClick={stopWaiting}
              className="font-semibold text-foreground underline underline-offset-4"
            >
              Stop waiting
            </button>
          </div>
        )}
      </div>

      {/* Deposit */}
      <Dialog open={isDepositOpen} onOpenChange={setIsDepositOpen}>
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          <DialogHeader>
            <DialogTitle className="text-2xl font-extrabold tracking-tight">
              Deposit funds
            </DialogTitle>
            <DialogDescription className="text-base">
              Add money to your wallet balance.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 py-2">
            <Label htmlFor="deposit-amount" className="text-base font-semibold">
              Amount ({currency})
            </Label>
            <Input
              id="deposit-amount"
              type="number"
              min="1"
              className={inputClass}
              placeholder="0"
              value={depositAmount}
              onChange={(e) => setDepositAmount(e.target.value)}
              autoFocus
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="ghost"
              className="h-11 rounded-full px-6 text-base font-semibold"
              onClick={() => setIsDepositOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="h-11 rounded-full px-6 text-base font-semibold text-white"
              onClick={handleDeposit}
              disabled={depositing}
            >
              {depositing ? "Depositing..." : "Deposit"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}