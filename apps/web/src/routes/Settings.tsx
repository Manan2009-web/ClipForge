import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Link2,
  LogOut,
  Moon,
  Sun,
  Unlink,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassActionButton } from "@/components/liquid-glass/glass-action-button";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import {
  GlassAccordion,
  GlassAccordionClose,
  GlassAccordionContent,
  GlassAccordionItem,
  GlassAccordionList,
  GlassAccordionNext,
  GlassAccordionPrevious,
  GlassAccordionTrigger,
} from "@/components/liquid-glass/glass-accordion";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { setGlassTempo, useGlassTempo, type GlassTempo } from "@/components/liquid-glass";
import { toast } from "@/components/liquid-glass/glass-toast";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import {
  disconnectAccount,
  getInstagramAuthUrl,
  getYoutubeAuthUrl,
  listConnectedAccounts,
} from "@/lib/api";

export function SettingsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { user, signOut } = useAuthStore();
  const { theme, setTheme } = useUiStore();
  const tempo = useGlassTempo();

  const connectedParam = searchParams.get("connected");
  const oauthError = searchParams.get("oauth_error");

  useEffect(() => {
    if (connectedParam) {
      toast.success(
        `${connectedParam === "youtube" ? "YouTube" : "Instagram"} account connected`,
      );
      setSearchParams({}, { replace: true });
      void queryClient.invalidateQueries({ queryKey: ["publish-accounts"] });
    }
  }, [connectedParam, queryClient, setSearchParams]);

  const accountsQuery = useQuery({
    queryKey: ["publish-accounts"],
    queryFn: listConnectedAccounts,
  });

  const connectYoutubeMutation = useMutation({
    mutationFn: getYoutubeAuthUrl,
    onSuccess: ({ url }) => {
      window.location.href = url;
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not start YouTube connection");
    },
  });

  const connectInstagramMutation = useMutation({
    mutationFn: getInstagramAuthUrl,
    onSuccess: ({ url }) => {
      window.location.href = url;
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not start Instagram connection");
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: (provider: "youtube" | "instagram") => disconnectAccount(provider),
    onSuccess: (_res, provider) => {
      toast.success(`Disconnected ${provider === "youtube" ? "YouTube" : "Instagram"}`);
      void queryClient.invalidateQueries({ queryKey: ["publish-accounts"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to disconnect account");
    },
  });

  async function handleSignOut() {
    await signOut();
    void navigate("/login");
  }

  const accounts = accountsQuery.data?.accounts ?? [];
  const capabilities = accountsQuery.data?.capabilities;
  const ytAccount = accounts.find((a) => a.provider === "youtube");
  const igAccount = accounts.find((a) => a.provider === "instagram");

  return (
    <div className="flex flex-col min-h-full">
      <div className="border-b border-border-subtle px-5 sm:px-6 py-4">
        <h1 className="text-md font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Publishing connections, appearance, motion tempo, and account controls.
        </p>
      </div>

      <div className="px-5 sm:px-6 py-6 space-y-6 max-w-3xl w-full">
        {oauthError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-xs text-destructive"
          >
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{oauthError}</span>
          </div>
        )}

        {/* Connected Publishing Accounts */}
        <GlassCard className="rounded-2xl! border border-border p-5! space-y-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">Publishing accounts</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              OAuth tokens are encrypted at rest with AES-256-GCM before being saved.
            </p>
          </div>

          {accountsQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full rounded-lg" />
              <Skeleton className="h-20 w-full rounded-lg" />
            </div>
          ) : (
            <div className="space-y-3">
              {/* YouTube */}
              <div className="rounded-xl border border-border-subtle bg-background/50 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-foreground">YouTube Shorts</span>
                      {ytAccount ? (
                        <Badge variant="success">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Connected
                        </Badge>
                      ) : (
                        <Badge variant="muted">Not connected</Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {ytAccount
                        ? `Channel: ${ytAccount.channel_name}`
                        : "Connect a Google account to upload clips as YouTube Shorts."}
                    </p>
                  </div>

                  {ytAccount ? (
                    <GlassButton
                      size="sm"
                      onClick={() => disconnectMutation.mutate("youtube")}
                      disabled={disconnectMutation.isPending}
                      icon={<Unlink className="h-3.5 w-3.5" aria-hidden="true" />}
                      iconPosition="start"
                    >
                      Disconnect
                    </GlassButton>
                  ) : (
                    <GlassActionButton
                      material="tinted"
                      size="sm"
                      className="bg-amber-500! text-neutral-950!"
                      pendingLabel="Redirecting"
                      onAction={() => connectYoutubeMutation.mutateAsync()}
                      icon={<Link2 className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      Connect YouTube
                    </GlassActionButton>
                  )}
                </div>

                <p className="text-xs text-muted-foreground border-t border-border-subtle pt-2">
                  {!capabilities?.youtubeConfigured || !capabilities?.encryptionConfigured
                    ? "Requires GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI, and TOKEN_ENCRYPTION_KEY in apps/api/.env. "
                    : null}
                  Unverified Google Cloud OAuth apps can only upload videos as{" "}
                  <strong className="text-foreground font-medium">Private</strong> until Google
                  completes API audit verification.
                </p>
              </div>

              {/* Instagram */}
              <div className="rounded-xl border border-border-subtle bg-background/50 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-foreground">Instagram Reels</span>
                      {igAccount ? (
                        <Badge variant="success">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Connected
                        </Badge>
                      ) : (
                        <Badge variant="muted">Not connected</Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {igAccount
                        ? `Account: ${igAccount.channel_name}`
                        : "Connect an Instagram Professional account linked to a Facebook Page."}
                    </p>
                  </div>

                  {igAccount ? (
                    <GlassButton
                      size="sm"
                      onClick={() => disconnectMutation.mutate("instagram")}
                      disabled={disconnectMutation.isPending}
                      icon={<Unlink className="h-3.5 w-3.5" aria-hidden="true" />}
                      iconPosition="start"
                    >
                      Disconnect
                    </GlassButton>
                  ) : (
                    <GlassActionButton
                      material="tinted"
                      size="sm"
                      className="bg-amber-500! text-neutral-950!"
                      pendingLabel="Redirecting"
                      onAction={() => connectInstagramMutation.mutateAsync()}
                      icon={<Link2 className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      Connect Instagram
                    </GlassActionButton>
                  )}
                </div>

                <p className="text-xs text-muted-foreground border-t border-border-subtle pt-2">
                  {!capabilities?.instagramConfigured || !capabilities?.encryptionConfigured
                    ? "Requires META_APP_ID, META_APP_SECRET, META_REDIRECT_URI, and TOKEN_ENCRYPTION_KEY in apps/api/.env. "
                    : null}
                  Instagram Reels publishing requires a Business or Creator account linked to a
                  Facebook Page, a public signed URL, and Meta App Review for{" "}
                  <code>instagram_content_publish</code>.
                </p>
              </div>
            </div>
          )}
        </GlassCard>

        {/* Appearance & Glass Motion */}
        <GlassCard className="rounded-2xl! border border-border p-5! space-y-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">Appearance &amp; motion</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Dark theme is primary; adjust theme and interactive spring speed anytime.
            </p>
          </div>

          <div className="flex items-center justify-between border-t border-border-subtle pt-3">
            <div className="flex items-center gap-2.5 text-sm">
              {theme === "dark" ? (
                <Moon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              ) : (
                <Sun className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              )}
              <span>Light theme</span>
            </div>
            <Switch
              name="themeToggle"
              label="Light theme"
              labelSide="left"
              size="sm"
              color="#f59e0b"
              theme={theme}
              checked={theme === "light"}
              onChange={(checked) => setTheme(checked ? "light" : "dark")}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3">
            <div>
              <p className="text-sm text-foreground">Liquid Glass motion tempo</p>
              <p className="text-xs text-muted-foreground">
                Default springs or fast 250ms transitions across menus and tabs.
              </p>
            </div>
            <GlassTabs<GlassTempo>
              aria-label="Glass motion tempo"
              size="sm"
              value={tempo}
              onValueChange={(next) => setGlassTempo(next)}
              options={[
                { value: "default", label: "Default" },
                { value: "quick", label: "Quick (250ms)" },
              ]}
            />
          </div>
        </GlassCard>

        {/* Publishing & Storage Notes Pill Accordion */}
        <section className="space-y-2.5" aria-label="Platform notes">
          <h2 className="text-sm font-semibold text-foreground">Platform &amp; storage notes</h2>
          <GlassAccordion variant="pills" tempo="quick">
            <div className="flex items-center justify-between gap-3">
              <GlassAccordionList className="flex-1">
                <GlassAccordionItem value="youtube-audit">
                  <GlassAccordionTrigger>YouTube OAuth private lock</GlassAccordionTrigger>
                  <GlassAccordionContent>
                    Google restricts unverified OAuth projects from uploading Public videos.
                    ClipForge shows this explicitly and defaults uploads to Private until your
                    project passes Google API audit verification.
                  </GlassAccordionContent>
                </GlassAccordionItem>

                <GlassAccordionItem value="instagram-url">
                  <GlassAccordionTrigger>Instagram Reels public URL rule</GlassAccordionTrigger>
                  <GlassAccordionContent>
                    Meta&apos;s Graph API fetches the MP4 file over HTTPS from your server or
                    Firebase Storage. Localhost URLs cannot be fetched by Meta without a public
                    tunnel or deployed Render/Firebase URL.
                  </GlassAccordionContent>
                </GlassAccordionItem>

                <GlassAccordionItem value="spark-storage">
                  <GlassAccordionTrigger>Firebase Spark plan storage fallback</GlassAccordionTrigger>
                  <GlassAccordionContent>
                    On the free Spark plan, ClipForge automatically stores finished MP4 clips and
                    thumbnails on local disk and streams them via HMAC-signed URLs without
                    requiring Firebase Storage billing.
                  </GlassAccordionContent>
                </GlassAccordionItem>
              </GlassAccordionList>

              <div className="flex flex-col gap-2 shrink-0">
                <GlassAccordionPrevious />
                <GlassAccordionNext />
                <GlassAccordionClose />
              </div>
            </div>
          </GlassAccordion>
        </section>

        {/* Account */}
        <GlassCard className="rounded-2xl! border border-border p-5! flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-base font-semibold text-foreground">Account</h2>
            <p className="text-sm text-foreground">{user?.email}</p>
            <p className="text-xs font-mono text-muted-foreground">{user?.uid}</p>
          </div>
          <GlassButton
            size="sm"
            onClick={() => void handleSignOut()}
            icon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
            iconPosition="start"
          >
            Sign out
          </GlassButton>
        </GlassCard>
      </div>
    </div>
  );
}
