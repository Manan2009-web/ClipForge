import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithPopup,
} from "firebase/auth";
import { Scissors, AlertCircle, Info, Mail, Lock } from "lucide-react";
import { auth, googleProvider, isFirebaseConfigured, trackEvent } from "@/lib/firebase";
import { Label } from "@/components/ui/label";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassActionButton } from "@/components/liquid-glass/glass-action-button";
import { GlassInput } from "@/components/liquid-glass/glass-input";

const signupSchema = z
  .object({
    email: z.string().email("Enter a valid email address"),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(72, "Password is too long"),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });

type SignupForm = z.infer<typeof signupSchema>;

function mapSignupError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? "";
  switch (code) {
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try signing in instead.";
    case "auth/weak-password":
      return "Password is too weak. Use at least 8 characters.";
    case "auth/popup-closed-by-user":
      return "Google sign-in popup was closed before completing.";
    default:
      return err instanceof Error ? err.message : "Could not create account.";
  }
}

export function SignupPage() {
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    control,
    trigger,
    getValues,
    formState: { errors },
  } = useForm<SignupForm>({
    resolver: zodResolver(signupSchema),
    defaultValues: { email: "", password: "", confirmPassword: "" },
  });

  async function handleEmailSignup() {
    setServerError(null);
    const valid = await trigger();
    if (!valid) {
      throw new Error("Please fix the highlighted fields.");
    }
    const data = getValues();
    try {
      const cred = await createUserWithEmailAndPassword(auth, data.email, data.password);
      void sendEmailVerification(cred.user).catch(() => undefined);
      trackEvent("sign_up", { method: "password" });
    } catch (err) {
      const msg = mapSignupError(err);
      setServerError(msg);
      throw new Error(msg);
    }
  }

  async function signUpWithGoogle() {
    setServerError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      trackEvent("sign_up", { method: "google" });
      void navigate("/dashboard");
    } catch (err) {
      setServerError(mapSignupError(err));
    }
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-5 py-8">
      <GlassCard className="w-full max-w-md rounded-2xl! border border-border p-6! space-y-6 animate-fade-in">
        {/* Logo */}
        <div className="text-center space-y-2">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-accent">
            <Scissors className="h-5 w-5 text-accent-foreground" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-semibold tracking-tight">Create your account</h1>
          <p className="text-sm text-muted-foreground">
            Already have one?{" "}
            <Link to="/login" className="text-accent hover:text-accent-hover transition-colors">
              Sign in
            </Link>
          </p>
        </div>

        {!isFirebaseConfigured && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2.5 text-xs text-warning"
          >
            <Info className="h-4 w-4 mt-px shrink-0" aria-hidden="true" />
            <span>
              Firebase config not set in <code>apps/web/.env</code>. Fill in your{" "}
              <code>VITE_FIREBASE_*</code> variables to enable account registration.
            </span>
          </div>
        )}

        {/* Google OAuth */}
        <GlassButton
          type="button"
          className="w-full rounded-xl!"
          onClick={() => void signUpWithGoogle()}
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              fill="#4285F4"
            />
            <path
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              fill="#34A853"
            />
            <path
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              fill="#FBBC05"
            />
            <path
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              fill="#EA4335"
            />
          </svg>
          Continue with Google
        </GlassButton>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-border-subtle" />
          </div>
          <div className="relative flex justify-center">
            <span className="bg-background px-3 text-xs text-muted-foreground rounded-full">or</span>
          </div>
        </div>

        {/* Email form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
          }}
          className="space-y-4"
          noValidate
        >
          {serverError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
            >
              <AlertCircle className="h-4 w-4 mt-px shrink-0" aria-hidden="true" />
              <span>{serverError}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Controller
              control={control}
              name="email"
              render={({ field }) => (
                <GlassInput
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  start={<Mail className="h-4 w-4 opacity-60" aria-hidden="true" />}
                  value={field.value}
                  onValueChange={(next) => field.onChange(next)}
                  onBlur={field.onBlur}
                  className="w-full!"
                  aria-invalid={!!errors.email}
                  aria-describedby={errors.email ? "email-error" : undefined}
                />
              )}
            />
            {errors.email && (
              <p id="email-error" role="alert" className="text-xs text-destructive">
                {errors.email.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password">Password</Label>
            <Controller
              control={control}
              name="password"
              render={({ field }) => (
                <GlassInput
                  id="password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="8+ characters"
                  start={<Lock className="h-4 w-4 opacity-60" aria-hidden="true" />}
                  value={field.value}
                  onValueChange={(next) => field.onChange(next)}
                  onBlur={field.onBlur}
                  className="w-full!"
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? "password-error" : undefined}
                />
              )}
            />
            {errors.password && (
              <p id="password-error" role="alert" className="text-xs text-destructive">
                {errors.password.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="confirmPassword">Confirm password</Label>
            <Controller
              control={control}
              name="confirmPassword"
              render={({ field }) => (
                <GlassInput
                  id="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Same password again"
                  start={<Lock className="h-4 w-4 opacity-60" aria-hidden="true" />}
                  value={field.value}
                  onValueChange={(next) => field.onChange(next)}
                  onBlur={field.onBlur}
                  className="w-full!"
                  aria-invalid={!!errors.confirmPassword}
                  aria-describedby={errors.confirmPassword ? "confirm-error" : undefined}
                />
              )}
            />
            {errors.confirmPassword && (
              <p id="confirm-error" role="alert" className="text-xs text-destructive">
                {errors.confirmPassword.message}
              </p>
            )}
          </div>

          <div className="pt-1 flex justify-center">
            <GlassActionButton
              material="tinted"
              className="w-full justify-between bg-amber-500! text-neutral-950!"
              pendingLabel="Creating account"
              successLabel="Account ready"
              errorLabel="Check fields"
              onAction={handleEmailSignup}
              sweep={{
                change: () => void navigate("/dashboard"),
              }}
            >
              Create account
            </GlassActionButton>
          </div>
        </form>

        <p className="text-center text-xs text-muted-foreground">
          By signing up you agree to use this tool only for content you own or have permission to
          use.
        </p>
      </GlassCard>
    </div>
  );
}
