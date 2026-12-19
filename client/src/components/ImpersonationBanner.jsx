import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';

const decodeToken = (token) => {
  try {
    return JSON.parse(atob(token.split('.')[1]));
  } catch {
    return null;
  }
};

/**
 * Fixed warning banner shown only when the current tenant session is a
 * platform-admin support impersonation (JWT carries `impersonatedBy`).
 * Normal tenant logins render nothing. Rendered once in App.jsx; it gates
 * itself on the /dashboard path so storefronts are unaffected.
 */
export default function ImpersonationBanner() {
  const location = useLocation();
  const navigate = useNavigate();
  const [payload, setPayload] = useState(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const token = localStorage.getItem('token');
    const decoded = token ? decodeToken(token) : null;
    setPayload(decoded?.impersonatedBy ? decoded : null);
  }, [location.pathname]);

  useEffect(() => {
    if (!payload) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [payload]);

  if (!payload || !location.pathname.startsWith('/dashboard')) return null;

  const expiresAt = payload.exp ? payload.exp * 1000 : null;
  const remaining = expiresAt ? Math.max(0, expiresAt - now) : 0;
  const mm = String(Math.floor(remaining / 60000)).padStart(2, '0');
  const ss = String(Math.floor((remaining % 60000) / 1000)).padStart(2, '0');

  const exit = () => {
    localStorage.removeItem('token');
    // Return to the platform console if a platform session still exists.
    if (localStorage.getItem('platform_admin_token')) {
      window.location.href = '/platform-admin';
    } else {
      navigate('/loginpage', { replace: true });
    }
  };

  return (
    <div className="fixed top-0 left-0 right-0 z-[100] flex items-center justify-center gap-3 bg-amber-500 px-4 py-2 text-sm font-medium text-amber-950 shadow-md">
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span>
        Support Impersonation Mode{payload.readOnly ? ' (read-only)' : ''} — expires in {mm}:{ss}
      </span>
      <Button size="sm" variant="outline" className="h-7 border-amber-700 text-amber-950 hover:bg-amber-600" onClick={exit}>
        <LogOut className="mr-1 h-3.5 w-3.5" /> Exit Impersonation
      </Button>
    </div>
  );
}
