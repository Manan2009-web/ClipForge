import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  HelpCircle,
  Link2,
  Radio,
  Scissors,
  SlidersHorizontal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { JobSettingsPanel } from "@/components/JobSettingsPanel";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from "@/components/liquid-glass/glass-button-group";
import { GlassActionButton } from "@/components/liquid-glass/glass-action-button";
import { GlassBadge } from "@/components/liquid-glass/glass-badge";
import {
  GlassPopover,
  GlassPopoverClose,
  GlassPopoverContent,
  GlassPopoverDescription,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from "@/components/liquid-glass/glass-popover";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import { toast } from "@/components/liquid-glass/glass-toast";
import { useUiStore } from "@/stores/uiStore";
import {
  ApiError,
  createJob,
  fetchUsage,
  fetchVideoMetadata,
  listJobs,
} from "@/lib/api";
import { trackEvent } from "@/lib/firebase";
import { formatDuration, formatRelativeTime } from "@/lib/utils";
import {
  DEFAULT_JOB_SETTINGS,
  type JobSettings,
  type VideoMetadata,
} from "@/types/clipforge";

function looksLikeYoutubeUrl(value: string): boolean {
  try {
    const u = new URL(value.trim());
    const h = u.hostname.toLowerCase();
    return h === "youtu.be" || h.endsWith("youtube.com");
  } catch {
    return false;
  }
}

export function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const theme = useUiStore((s) => s.theme);

  const [url, setUrl] = useState("");
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [metaWarning, setMetaWarning] = useState<string | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [settings, setSettings] = useState<JobSettings>(DEFAULT_JOB_SETTINGS);
  const [showSettings, setShowSettings] = useState(true);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [rightsError, setRightsError] = useState<string | null>(null);

  const usageQuery = useQuery({
    queryKey: ["usage"],
    queryFn: fetchUsage,
    retry: false,
  });

  const recentJobsQuery = useQuery({
    queryKey: ["jobs", "recent"],
    queryFn: () => listJobs({ limit: 5 }),
    refetchInterval: (query) => {
      const jobs = query.state.data?.jobs ?? [];
      return jobs.some((j) => j.status === "pending" || j.status === "processing") ? 2500 : false;
    },
  });

  const metadataMutation = useMutation({
    mutationFn: (targetUrl: string) => fetchVideoMetadata(targetUrl),
    onSuccess: ({ metadata: meta, limits }) => {
      setMetadata(meta);
      setMetaError(null);
      if (limits.exceedsMaxDuration) {
        setMetaWarning(
          `This video is ${Math.round(meta.durationS / 60)} minutes long, above the ${limits.maxSourceMinutes}-minute limit.`,
        );
      } else {
        setMetaWarning(null);
      }
      if (meta.isLive) {
        setSettings((prev) => ({
          ...prev,
          liveCapture: prev.liveCapture ?? { mode: "record_minutes", minutes: 5 },
        }));
      } else {
        setSettings((prev) => {
          const next = { ...prev };
          delete next.liveCapture;
          return next;
        });
      }
    },
    onError: (err) => {
      setMetadata(null);
      setMetaWarning(null);
      setMetaError(err instanceof Error ? err.message : "Could not read video details.");
    },
  });

  const createJobMutation = useMutation({
    mutationFn: createJob,
    onSuccess: () => {
      trackEvent("job_created", { aspect_ratio: settings.aspectRatio, quality: settings.quality });
      toast.success("Job queued — starting pipeline");
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["usage"] });
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.message : "Could not start clipping job.";
      toast.error(msg);
    },
  });

  const inspectUrl = useCallback(
    (candidate: string) => {
      const trimmed = candidate.trim();
      if (!trimmed) {
        setMetadata(null);
        setMetaError(null);
        setMetaWarning(null);
        return;
      }
      if (!looksLikeYoutubeUrl(trimmed)) {
        setMetadata(null);
        setMetaError("Paste a youtube.com or youtu.be link.");
        return;
      }
      metadataMutation.mutate(trimmed);
    },
    [metadataMutation],
  );

  // Global paste-a-link shortcut anywhere on Dashboard when not typing in an input/textarea
  useEffect(() => {
    function handlePaste(e: ClipboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (tag === "input" || tag === "textarea" || target?.isContentEditable) return;

      const pasted = e.clipboardData?.getData("text")?.trim();
      if (pasted && looksLikeYoutubeUrl(pasted)) {
        e.preventDefault();
        setUrl(pasted);
        document.getElementById("video-url")?.focus();
        inspectUrl(pasted);
      }
    }
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [inspectUrl]);

  function handleUrlChange(nextUrl: string) {
    setUrl(nextUrl);
    if (!nextUrl.trim()) {
      setMetadata(null);
      setMetaError(null);
      setMetaWarning(null);
    }
  }

  async function handleForgeClips(): Promise<string> {
    setRightsError(null);

    const trimmed = url.trim();
    if (!trimmed || !looksLikeYoutubeUrl(trimmed)) {
      const msg = "Enter a valid YouTube video or live stream URL first.";
      setMetaError(msg);
      document.getElementById("video-url")?.focus();
      throw new Error(msg);
    }

    if (!rightsConfirmed) {
      const msg = "Confirm that you own or have permission to clip this content.";
      setRightsError(msg);
      throw new Error(msg);
    }

    const { job } = await createJobMutation.mutateAsync({
      url: trimmed,
      settings,
      rightsConfirmed: true,
    });
    void navigate(`/jobs/${job.id}`);
    return job.id;
  }

  const recentJobs = recentJobsQuery.data?.jobs ?? [];
  const usage = usageQuery.data;

  return (
    <div className="flex flex-col min-h-full">
      {/* Header */}
      <div className="border-b border-border-subtle px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-md font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Paste a YouTube link anywhere on this page to preview and clip it.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {recentJobs.some((j) => j.status === "pending" || j.status === "processing") && (
            <GlassBadge
              speed={0.45}
              className="w-32! h-6! bg-amber-500! text-neutral-950! text-[11px]!"
            >
              Worker active
            </GlassBadge>
          )}
          {usage && (
            <div className="flex items-center gap-2 rounded-full border border-border-subtle bg-surface px-3 py-1.5 text-xs">
              <span className="text-muted-foreground">Today</span>
              <span className="font-medium tabular text-foreground">
                {usage.jobsCreated} / {usage.maxJobsPerDay} jobs
              </span>
              <span className="text-border">·</span>
              <span className="text-muted-foreground tabular">Max {usage.maxSourceMinutes}m</span>
            </div>
          )}
        </div>
      </div>

      <div className="px-5 sm:px-6 py-5 space-y-6 max-w-5xl w-full">
        {/* Hero Paste-Link Card */}
        <GlassCard className="rounded-2xl! border border-border p-5! space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
            }}
            className="space-y-5"
          >
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="video-url">YouTube video or live stream URL</Label>
                  <GlassPopover from="top" tempo="quick">
                    <GlassPopoverTrigger
                      aria-label="Supported link formats and limits"
                      className="h-6! px-2! text-[11px]! gap-1!"
                    >
                      <HelpCircle className="h-3 w-3" aria-hidden="true" />
                      <span>Tips</span>
                    </GlassPopoverTrigger>
                    <GlassPopoverContent over="edge" side="bottom" align="start" className="w-80">
                      <GlassPopoverTitle>Supported URLs &amp; Capture</GlassPopoverTitle>
                      <GlassPopoverDescription>
                        Paste any public youtube.com, youtu.be, or live stream URL anywhere on this
                        dashboard. Live streams use capture-then-clip (record X minutes first, then
                        detect highlights).
                      </GlassPopoverDescription>
                      <div className="flex justify-end">
                        <GlassPopoverClose variant="solid" className="h-8! px-4! text-xs!">
                          Got it
                        </GlassPopoverClose>
                      </div>
                    </GlassPopoverContent>
                  </GlassPopover>
                </div>

                <GlassButtonGroup
                  size="sm"
                  material="clear"
                  aria-label="Workspace actions"
                >
                  <GlassButtonGroupItem
                    onClick={() => inspectUrl(url)}
                    disabled={metadataMutation.isPending || !url.trim()}
                  >
                    {metadataMutation.isPending ? "Checking…" : "Fetch info"}
                  </GlassButtonGroupItem>
                  <GlassButtonGroupSeparator />
                  <GlassButtonGroupItem
                    reveal={showSettings ? "Hide" : "Settings"}
                    onClick={() => setShowSettings((s) => !s)}
                    aria-label={showSettings ? "Hide settings" : "Show settings"}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  </GlassButtonGroupItem>
                </GlassButtonGroup>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="flex-1 min-w-0">
                  <GlassInput
                    id="video-url"
                    type="url"
                    size="lg"
                    start={<Link2 className="h-4 w-4 opacity-60" aria-hidden="true" />}
                    value={url}
                    onValueChange={handleUrlChange}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData("text").trim();
                      if (pasted && looksLikeYoutubeUrl(pasted)) {
                        setTimeout(() => inspectUrl(pasted), 0);
                      }
                    }}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="w-full!"
                    aria-invalid={!!metaError}
                  />
                </div>

                <GlassActionButton
                  material="tinted"
                  size="lg"
                  className="bg-amber-500! text-neutral-950! shrink-0"
                  pendingLabel="Queuing"
                  successLabel="Queued"
                  errorLabel="Check form"
                  disabled={
                    createJobMutation.isPending ||
                    metadataMutation.isPending ||
                    Boolean(metaWarning)
                  }
                  onAction={handleForgeClips}
                >
                  <span className="inline-flex items-center gap-2">
                    <Scissors className="h-4 w-4" aria-hidden="true" />
                    Forge clips
                  </span>
                </GlassActionButton>
              </div>

              {metaError && (
                <p role="alert" className="text-xs text-destructive flex items-center gap-1.5 pt-1">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {metaError}
                </p>
              )}
            </div>

            {/* Live Link Preview */}
            {metadataMutation.isPending && (
              <div className="flex flex-col sm:flex-row gap-4 rounded-xl border border-border-subtle bg-background/50 p-3.5">
                <Skeleton className="w-full sm:w-44 aspect-video shrink-0" />
                <div className="flex-1 space-y-2 py-1">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/3" />
                  <Skeleton className="h-5 w-24" />
                </div>
              </div>
            )}

            {metadata && !metadataMutation.isPending && (
              <div className="rounded-xl border border-border-subtle bg-background/50 p-3.5 space-y-3">
                <div className="flex flex-col sm:flex-row gap-4">
                  {metadata.thumbnail && (
                    <img
                      src={metadata.thumbnail}
                      alt={metadata.title}
                      className="w-full sm:w-44 aspect-video object-cover rounded-lg border border-border-subtle bg-muted shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-sm font-medium text-foreground line-clamp-2">
                      {metadata.title}
                    </p>
                    <p className="text-xs text-muted-foreground">{metadata.channel}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {metadata.isLive ? (
                        <Badge variant="warning">
                          <Radio className="h-3 w-3" aria-hidden="true" />
                          Live stream
                        </Badge>
                      ) : (
                        <Badge variant="default">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span className="tabular">{formatDuration(metadata.durationS)}</span>
                        </Badge>
                      )}
                      <Badge variant="muted">
                        {metadata.isLive ? "Capture-then-clip" : "VOD"}
                      </Badge>
                    </div>
                  </div>
                </div>

                {metaWarning && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                  >
                    <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{metaWarning}</span>
                  </div>
                )}
              </div>
            )}

            {/* Settings Panel */}
            {showSettings && (
              <div className="border-t border-border-subtle pt-4">
                <JobSettingsPanel
                  value={settings}
                  onChange={setSettings}
                  isLiveStream={metadata?.isLive ?? false}
                  idPrefix="dash"
                />
              </div>
            )}

            {/* Required Rights Confirmation */}
            <div className="border-t border-border-subtle pt-4 space-y-2">
              <Checkbox
                name="rightsConfirmed"
                size="sm"
                color="#f59e0b"
                theme={theme}
                checked={rightsConfirmed}
                onChange={(checked) => {
                  setRightsConfirmed(checked);
                  if (checked) setRightsError(null);
                }}
                label="I own or have permission to use this content."
                description="ClipForge stores this confirmation with the job record."
              />
              {rightsError && (
                <p role="alert" className="text-xs text-destructive flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {rightsError}
                </p>
              )}
            </div>
          </form>
        </GlassCard>

        {/* Recent Jobs */}
        <section className="space-y-3" aria-label="Recent jobs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">Recent jobs</h2>
            <Link
              to="/history"
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              View all <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>

          {recentJobsQuery.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-4 rounded-xl border border-border-subtle bg-surface p-3"
                >
                  <div className="flex items-center gap-3 flex-1">
                    <Skeleton className="h-11 w-20 rounded-md shrink-0" />
                    <div className="space-y-1.5 flex-1">
                      <Skeleton className="h-3.5 w-2/3" />
                      <Skeleton className="h-3 w-1/4" />
                    </div>
                  </div>
                  <Skeleton className="h-5 w-16" />
                </div>
              ))}
            </div>
          ) : recentJobs.length === 0 ? (
            <GlassCard className="rounded-2xl! border border-dashed border-border px-6! py-10! text-center space-y-2">
              <div className="mx-auto h-10 w-10 rounded-lg border border-border bg-surface-raised flex items-center justify-center">
                <Scissors className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium text-foreground">No jobs yet</p>
              <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                Paste a YouTube link above, review the settings, confirm rights, and click Forge clips.
              </p>
            </GlassCard>
          ) : (
            <GlassCard className="rounded-2xl! border border-border p-0! overflow-hidden">
              <div className="divide-y divide-border-subtle">
                {recentJobs.map((job) => (
                  <Link
                    key={job.id}
                    to={`/jobs/${job.id}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-raised/60 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {job.source_meta?.thumbnail ? (
                        <img
                          src={job.source_meta.thumbnail}
                          alt=""
                          className="h-10 w-16 rounded object-cover border border-border-subtle shrink-0"
                        />
                      ) : (
                        <div className="h-10 w-16 rounded bg-muted shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">
                          {job.source_meta?.title ?? job.source_url}
                        </p>
                        <p className="text-xs text-muted-foreground tabular">
                          {formatRelativeTime(job.created_at)}
                          {job.status === "done" && typeof job.clip_count === "number"
                            ? ` · ${job.clip_count} ${job.clip_count === 1 ? "clip" : "clips"}`
                            : job.stage
                              ? ` · ${job.stage.replace(/_/g, " ")}`
                              : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {job.status === "done" && (
                        <Badge variant="success">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Done
                        </Badge>
                      )}
                      {(job.status === "pending" || job.status === "processing") && (
                        <Badge variant="accent" className="tabular">
                          {job.progress}%
                        </Badge>
                      )}
                      {job.status === "failed" && <Badge variant="destructive">Failed</Badge>}
                      <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                    </div>
                  </Link>
                ))}
              </div>
            </GlassCard>
          )}
        </section>
      </div>
    </div>
  );
}
