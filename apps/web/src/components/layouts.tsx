import { Navigate, Outlet } from "react-router-dom";
import { useAuthStore } from "@/stores/authStore";
import { AppShell } from "@/components/AppShell";

/** Full-page loading skeleton while auth initializes. */
function AuthLoadingScreen() {
  return (
    <div className="flex h-screen items-center justify-center bg-background">
      <div className="flex items-center gap-3 text-muted-foreground">
        <div className="h-5 w-5 rounded-full border-2 border-accent border-t-transparent animate-spin" />
        <span className="text-sm">Loading…</span>
      </div>
    </div>
  );
}

export function ProtectedLayout() {
  const { user, initialized } = useAuthStore();

  if (!initialized) return <AuthLoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;

  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

export function PublicLayout() {
  const { user, initialized } = useAuthStore();

  if (!initialized) return <AuthLoadingScreen />;
  if (user) return <Navigate to="/dashboard" replace />;

  return <Outlet />;
}
