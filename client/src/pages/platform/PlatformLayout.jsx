import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Building2,
  CreditCard,
  ScrollText,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { PlatformAuthProvider, usePlatformAuth } from '@/context/PlatformAuthContext';
import { Button } from '@/components/ui/button';

const NAV = [
  { to: '/platform-admin', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/platform-admin/tenants', label: 'Tenants', icon: Building2 },
  { to: '/platform-admin/payments', label: 'Payments', icon: CreditCard },
  { to: '/platform-admin/audit-logs', label: 'Audit Logs', icon: ScrollText },
];

function Shell() {
  const { user, logout, isAuthenticated } = usePlatformAuth();
  const navigate = useNavigate();

  React.useEffect(() => {
    if (!isAuthenticated) navigate('/platform-admin/login', { replace: true });
  }, [isAuthenticated, navigate]);

  if (!isAuthenticated) return null;

  const handleLogout = () => {
    logout();
    navigate('/platform-admin/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-100 flex">
      <aside className="w-60 shrink-0 bg-slate-950 text-slate-200 flex flex-col">
        <div className="flex items-center gap-2 px-5 py-5 border-b border-slate-800">
          <ShieldCheck className="h-5 w-5 text-amber-400" />
          <div>
            <p className="text-sm font-semibold">MyBiz Platform</p>
            <p className="text-xs text-slate-500">Super Admin</p>
          </div>
        </div>
        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors ${
                  isActive ? 'bg-amber-500/15 text-amber-300' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                }`
              }
            >
              <Icon className="h-4 w-4" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-800 px-4 py-4">
          <p className="text-xs text-slate-500 truncate">{user?.email}</p>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleLogout}
            className="mt-2 w-full justify-start text-slate-400 hover:text-red-400"
          >
            <LogOut className="mr-2 h-4 w-4" /> Sign out
          </Button>
        </div>
      </aside>
      <main className="flex-1 min-w-0 p-6 lg:p-8 overflow-auto">
        <Outlet />
      </main>
    </div>
  );
}

export default function PlatformLayout() {
  return (
    <PlatformAuthProvider>
      <Shell />
    </PlatformAuthProvider>
  );
}
