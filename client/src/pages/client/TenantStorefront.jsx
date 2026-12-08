import { useEffect, useState } from "react";
import { fetchTenantStorefront, getStorefrontSubdomain } from "@/lib/tenant";
import ClientStorefront from "@/pages/client/ClientStorefront";

/**
 * Storefront entry for tenant subdomains (acme.mybiz.com / acme.localhost).
 * Resolves the tenant to its store inviteCode, then renders the regular
 * storefront so every existing public endpoint keeps working unchanged.
 */
const TenantStorefront = () => {
  const [inviteCode, setInviteCode] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    fetchTenantStorefront()
      .then((store) => {
        if (cancelled) return;
        if (store?.inviteCode) {
          setInviteCode(store.inviteCode);
        } else {
          setError("This store is not available yet.");
        }
      })
      .catch(() => {
        if (!cancelled) setError("We could not load this store. Please try again later.");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (inviteCode) {
    return <ClientStorefront inviteCode={inviteCode} />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6">
      <div className="text-center">
        {error ? (
          <>
            <p className="text-lg font-semibold text-foreground">{error}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Address: {getStorefrontSubdomain()}.mybiz.com
            </p>
          </>
        ) : (
          <p className="text-lg text-muted-foreground">Loading store…</p>
        )}
      </div>
    </div>
  );
};

export default TenantStorefront;
