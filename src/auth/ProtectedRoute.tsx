import { ReactNode } from 'react';
import { Redirect, useLocation, useSearch } from 'wouter';
import { useAuth } from './useAuth';

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const [location] = useLocation();
  const search = useSearch();

  // This optional Vite-only flag is for the local visual preview server. It is
  // never active in production builds, so deployed routes still require login.
  if (import.meta.env.DEV && import.meta.env.VITE_WINTER_ARCHIVE_PREVIEW === '1') return <>{children}</>;

  // Local-only mode: no Firebase project configured and no backend. In dev we let
  // the app open so `npm run dev` works with zero setup. Production builds still
  // require a real login, because import.meta.env.DEV is false there.
  // Read the env vars inline rather than importing a helper from the firebase
  // client: tests mock that module, and a new export would break every mock.
  // Excluded under MODE==='test' so the suite still exercises the real login guard.
  const firebaseConfigured = Boolean(
    import.meta.env.VITE_FIREBASE_API_KEY && import.meta.env.VITE_FIREBASE_APP_ID,
  );
  if (import.meta.env.DEV && import.meta.env.MODE !== 'test' && !firebaseConfigured) {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <div className="grid min-h-[60vh] place-items-center">
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    );
  }

  if (!user) {
    // Keep the intended destination so sign-in can return the user to it.
    // wouter's useLocation() omits the query string, so re-attach it or a deep
    // link like /quiz?setup=casual would lose its parameters through sign-in.
    const target = search ? `${location}?${search}` : location;
    const next = target && target !== '/' ? `?next=${encodeURIComponent(target)}` : '';
    return <Redirect to={`/login${next}`} />;
  }

  return <>{children}</>;
}