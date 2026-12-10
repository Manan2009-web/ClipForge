import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { AlertCircle } from "lucide-react";
import { GlassStyles } from "@/components/liquid-glass/glass-layer";
import { GlassToaster } from "@/components/liquid-glass/glass-toast";
import { auth, isFirebaseConfigured, syncUserProfile } from "@/lib/firebase";
import { useAuthStore } from "@/stores/authStore";
import { ProtectedLayout, PublicLayout } from "@/components/layouts";
import { LandingPage } from "@/routes/Landing";
import { LoginPage } from "@/routes/Login";
import { SignupPage } from "@/routes/Signup";
import { DashboardPage } from "@/routes/Dashboard";
import { JobResultsPage } from "@/routes/JobResults";
import { HistoryPage } from "@/routes/History";
import { QueuePage } from "@/routes/Queue";
import { AutomationsPage } from "@/routes/Automations";
import { SettingsPage } from "@/routes/Settings";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

function AuthProvider({ children }: { children: React.ReactNode }) {
  const setUser = useAuthStore((s) => s.setUser);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setUser(user);
      if (user) {
        void syncUserProfile(user);
      }
    });

    return () => unsubscribe();
  }, [setUser]);

  return <>{children}</>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {!isFirebaseConfigured && (
          <aside
            aria-label="Configuration notice"
            className="border-b border-warning/30 bg-warning/10 px-4 py-2 text-center text-xs text-warning flex items-center justify-center gap-2"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Firebase project not connected yet. Add your <code>VITE_FIREBASE_*</code> config to{" "}
              <code>apps/web/.env</code>.
            </span>
          </aside>
        )}
        <BrowserRouter>
          <Routes>
            {/* Public landing */}
            <Route path="/" element={<LandingPage />} />

            {/* Auth pages — redirect to dashboard if already logged in */}
            <Route element={<PublicLayout />}>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
            </Route>

            {/* Protected app pages */}
            <Route element={<ProtectedLayout />}>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/jobs/:id" element={<JobResultsPage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/queue" element={<QueuePage />} />
              <Route path="/automations" element={<AutomationsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Route>

            {/* Catch-all */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>

        <GlassStyles />
        <GlassToaster side="bottom" align="end" title="ClipForge" />
      </AuthProvider>
    </QueryClientProvider>
  );
}
