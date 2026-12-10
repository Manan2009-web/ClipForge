import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  Info,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { GlassBadge } from "@/components/liquid-glass/glass-badge";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassActionButton } from "@/components/liquid-glass/glass-action-button";
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from "@/components/liquid-glass/glass-button-group";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { GlassSlideToConfirm } from "@/components/liquid-glass/glass-slide-to-confirm";
import { GlassDateReel } from "@/components/liquid-glass/glass-date-reel";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import {
  GlassPopover,
  GlassPopoverClose,
  GlassPopoverContent,
  GlassPopoverDescription,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from "@/components/liquid-glass/glass-popover";
import { toast } from "@/components/liquid-glass/glass-toast";
import {
  deleteClip,
  getClipDownloadUrl,
  getJob,
  listConnectedAccounts,
  queueClipPublish,
  regenerateClipMetadata,
  rerunJob,
  updateClip,
} from "@/lib/api";
import { trackEvent } from "@/lib/firebase";
import { cn, formatDuration } from "@/lib/utils";
import type { ClipRecord } from "@/types/clipforge";

const STAGE_STEPS = [
  { key: "queued", label: "Queued in worker" },
  { key: "downloading", label: "Downloading source video" },
  { key: "transcribing", label: "Transcribing dialogue" },
  { key: "finding_moments", label: "Finding the best moments" },
  { key: "cutting_and_cropping", label: "Cutting and cropping clips" },
  { key: "subtitling", label: "Burning styled subtitles" },
  { key: "uploading", label: "Uploading finished clips" },
  { key: "saving", label: "Saving clip metadata" },
];

function defaultScheduleDateTime(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(Math.floor(d.getMinutes() / 5) * 5)}`;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success(`${label} copied`);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={() => void copy()}
      aria-label={`Copy ${label}`}
      title={`Copy ${label}`}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
      )}
    </Button>
  );
}

function ClipCard({
  clip,
  aspectRatio,
  onOpenPublish,
}: {
  clip: ClipRecord;
  aspectRatio: string;
  onOpenPublish: (clip: ClipRecord) => void;
}) {
  const queryClient = useQueryClient();

  const [chosenTitle, setChosenTitle] = useState(clip.chosen_title ?? clip.titles[0] ?? "");
  const [description, setDescription] = useState(clip.description);
  const [hashtagsRaw, setHashtagsRaw] = useState(clip.hashtags.join(" "));
  const [hook, setHook] = useState(clip.hook);
  const [dirty, setDirty] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setChosenTitle(clip.chosen_title ?? clip.titles[0] ?? "");
    setDescription(clip.description);
    setHashtagsRaw(clip.hashtags.join(" "));
    setHook(clip.hook);
    setDirty(false);
  }, [clip]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const hashtags = hashtagsRaw
        .split(/[\s,]+/)
        .map((t) => t.replace(/^#/, "").trim())
        .filter(Boolean);
      return updateClip(clip.id, {
        chosen_title: chosenTitle.trim() || undefined,
        description,
        hashtags,
        hook,
      });
    },
    onSuccess: () => {
      setDirty(false);
      toast.success("Clip metadata saved");
      void queryClient.invalidateQueries({ queryKey: ["job", clip.job_id] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to save changes");
    },
  });

  const regenMutation = useMutation({
    mutationFn: () => regenerateClipMetadata(clip.id),
    onSuccess: () => {
      toast.success("Metadata regenerated");
      void queryClient.invalidateQueries({ queryKey: ["job", clip.job_id] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not regenerate metadata");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteClip(clip.id),
    onSuccess: () => {
      toast.success("Clip deleted");
      setConfirmDelete(false);
      void queryClient.invalidateQueries({ queryKey: ["job", clip.job_id] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not delete clip");
    },
  });

  async function handleDownload() {
    try {
      const { url } = await getClipDownloadUrl(clip.id);
      trackEvent("clip_downloaded", { clip_id: clip.id });
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Download failed");
    }
  }

  const aspectClass =
    aspectRatio === "1:1"
      ? "aspect-square"
      : aspectRatio === "4:5"
        ? "aspect-[4/5]"
        : "aspect-[9/16]";

  const hashtagsFormatted = hashtagsRaw
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#/, "").trim())
    .filter(Boolean)
    .map((t) => `#${t}`)
    .join(" ");

  return (
    <GlassCard className="rounded-2xl! border border-border overflow-hidden p-0! flex flex-col lg:flex-row">
      {/* Video Player Column */}
      <div className="lg:w-72 shrink-0 bg-background/60 p-4 flex flex-col items-center justify-start gap-3 border-b lg:border-b-0 lg:border-r border-border-subtle">
        <div
          className={cn(
            "w-full max-w-[260px] rounded-xl overflow-hidden border border-border bg-black",
            aspectClass,
          )}
        >
          {clip.video_url ? (
            <video
              src={clip.video_url}
              poster={clip.thumbnail_url ?? undefined}
              controls
              playsInline
              preload="metadata"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground p-4 text-center">
              Video file unavailable
            </div>
          )}
        </div>

        <div className="w-full max-w-[260px] flex items-center justify-between text-xs text-muted-foreground tabular">
          <span>
            {formatDuration(clip.start_s)} – {formatDuration(clip.end_s)}
          </span>
          <span>{Math.round(clip.duration_s)}s</span>
        </div>

        {/* Action buttons inside one GlassButtonGroup */}
        <GlassButtonGroup
          size="md"
          material="clear"
          aria-label="Clip actions"
          className="w-full max-w-[260px] justify-center"
        >
          <GlassButtonGroupItem onClick={() => void handleDownload()}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem
            onClick={() => onOpenPublish(clip)}
            className="text-amber-400!"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            Publish
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>

      {/* Metadata Column */}
      <div className="flex-1 p-5 space-y-4 min-w-0">
        {/* Virality Score + Reason */}
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-border-subtle">
          <div className="space-y-1.5 flex-1 min-w-[200px]">
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-muted-foreground">Virality score</span>
              <span className="text-sm font-semibold tabular text-foreground">{clip.score}/100</span>
              <Progress value={clip.score} className="max-w-[140px] h-1" />
              <GlassPopover from="top" tempo="quick">
                <GlassPopoverTrigger
                  aria-label="Virality score details"
                  className="h-6! w-6! px-0! [&_svg]:size-3.5!"
                >
                  <Info className="h-3.5 w-3.5" aria-hidden="true" />
                </GlassPopoverTrigger>
                <GlassPopoverContent over="center" className="w-72">
                  <GlassPopoverTitle>Virality score ({clip.score}/100)</GlassPopoverTitle>
                  <GlassPopoverDescription>
                    Estimated by Gemini from hook strength, pacing, standalone clarity, and
                    resolution within {Math.round(clip.duration_s)}s.
                  </GlassPopoverDescription>
                  <div className="flex justify-end">
                    <GlassPopoverClose variant="quiet" className="h-8! px-4! text-xs!">
                      Close
                    </GlassPopoverClose>
                  </div>
                </GlassPopoverContent>
              </GlassPopover>
            </div>
            <p className="text-xs text-muted-foreground">{clip.reason}</p>
          </div>

          <div className="flex items-center gap-2">
            <GlassActionButton
              size="sm"
              pendingLabel="Generating"
              successLabel="Updated"
              resetAfter={2000}
              onAction={() => regenMutation.mutateAsync()}
              icon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Regenerate metadata
            </GlassActionButton>
            <GlassButton
              size="sm"
              onClick={() => setConfirmDelete(true)}
              aria-label="Delete clip"
              title="Delete clip"
              className="w-8! px-0! text-muted-foreground hover:text-red-400!"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </GlassButton>
          </div>
        </div>

        {/* Hook line */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor={`hook-${clip.id}`}>Opening hook</Label>
            <CopyButton text={hook} label="Hook" />
          </div>
          <GlassInput
            id={`hook-${clip.id}`}
            size="sm"
            className="w-full!"
            value={hook}
            onValueChange={(next) => {
              setHook(next);
              setDirty(true);
            }}
          />
        </div>

        {/* 3 Title Options + Selected Title */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor={`title-${clip.id}`}>Title options</Label>
            <CopyButton text={chosenTitle} label="Title" />
          </div>

          {clip.titles.length > 0 && (
            <div className="space-y-1.5">
              {clip.titles.map((option, i) => {
                const selected = chosenTitle === option;
                return (
                  <button
                    key={`${clip.id}-opt-${i}`}
                    type="button"
                    onClick={() => {
                      setChosenTitle(option);
                      setDirty(true);
                    }}
                    className={cn(
                      "w-full flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                      selected
                        ? "border-accent bg-accent-subtle text-foreground"
                        : "border-border-subtle bg-background/40 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "h-3 w-3 rounded-full border shrink-0",
                        selected ? "border-accent bg-accent" : "border-muted-foreground",
                      )}
                      aria-hidden="true"
                    />
                    <span className="flex-1">{option}</span>
                  </button>
                );
              })}
            </div>
          )}

          <GlassInput
            id={`title-${clip.id}`}
            size="sm"
            className="w-full!"
            value={chosenTitle}
            onValueChange={(next) => {
              setChosenTitle(next);
              setDirty(true);
            }}
            placeholder="Custom clip title"
          />
        </div>

        {/* Description */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor={`desc-${clip.id}`}>Description</Label>
            <CopyButton text={description} label="Description" />
          </div>
          <Textarea
            id={`desc-${clip.id}`}
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              setDirty(true);
            }}
          />
        </div>

        {/* Hashtags */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor={`tags-${clip.id}`}>Hashtags</Label>
            <CopyButton text={hashtagsFormatted} label="Hashtags" />
          </div>
          <GlassInput
            id={`tags-${clip.id}`}
            size="sm"
            className="w-full!"
            value={hashtagsRaw}
            onValueChange={(next) => {
              setHashtagsRaw(next);
              setDirty(true);
            }}
            placeholder="shorts tech coding"
          />
        </div>

        {dirty && (
          <div className="flex justify-end pt-1">
            <GlassActionButton
              material="tinted"
              size="sm"
              className="bg-amber-500! text-neutral-950!"
              pendingLabel="Saving"
              successLabel="Saved"
              onAction={() => saveMutation.mutateAsync()}
            >
              Save metadata changes
            </GlassActionButton>
          </div>
        )}
      </div>

      {/* Delete Clip Confirmation with GlassSlideToConfirm */}
      <GlassDialog alert open={confirmDelete} onOpenChange={setConfirmDelete}>
        <GlassDialogContent>
          <GlassDialogTitle>Delete this clip?</GlassDialogTitle>
          <GlassDialogDescription>
            This permanently deletes the video file from storage and removes its metadata.
          </GlassDialogDescription>

          <div className="py-2">
            <GlassSlideToConfirm
              size="md"
              fillClassName="bg-red-600 text-white"
              pendingLabel="Deleting clip"
              successLabel="Clip deleted"
              onConfirm={() => deleteMutation.mutateAsync()}
            >
              Slide to delete clip permanently
            </GlassSlideToConfirm>
          </div>

          <GlassDialogFooter>
            <GlassDialogClose variant="quiet">Cancel</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </GlassCard>
  );
}

export function JobResultsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [publishClip, setPublishClip] = useState<ClipRecord | null>(null);
  const [provider, setProvider] = useState<"youtube" | "instagram">("youtube");
  const [publishMode, setPublishMode] = useState<"approval_queue" | "scheduled" | "publish_now">(
    "approval_queue",
  );
  const [privacyStatus, setPrivacyStatus] = useState<"public" | "unlisted" | "private">("private");
  const [scheduledAt, setScheduledAt] = useState<string>(defaultScheduleDateTime);

  const jobQuery = useQuery({
    queryKey: ["job", id],
    queryFn: () => getJob(id!),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const status = query.state.data?.job.status;
      return status === "pending" || status === "processing" ? 2000 : false;
    },
  });

  const accountsQuery = useQuery({
    queryKey: ["publish-accounts"],
    queryFn: listConnectedAccounts,
    enabled: Boolean(publishClip),
  });

  const rerunMutation = useMutation({
    mutationFn: () => rerunJob(id!, true),
    onSuccess: ({ job }) => {
      toast.success("Re-run queued");
      void navigate(`/jobs/${job.id}`);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not re-run job");
    },
  });

  const queuePublishMutation = useMutation({
    mutationFn: () => {
      if (!publishClip) throw new Error("No clip selected");
      return queueClipPublish({
        clipId: publishClip.id,
        provider,
        mode: publishMode,
        ...(publishMode === "scheduled" && scheduledAt
          ? { scheduledFor: new Date(scheduledAt).toISOString() }
          : {}),
        privacyStatus,
        title: publishClip.chosen_title ?? publishClip.titles[0] ?? "ClipForge Short",
        description: publishClip.description,
        hashtags: publishClip.hashtags,
      });
    },
    onSuccess: ({ item }) => {
      if (item.status === "published") {
        toast.success(
          item.error
            ? `Uploaded (${item.error})`
            : `Published to ${provider === "youtube" ? "YouTube" : "Instagram"}`,
        );
      } else if (item.status === "scheduled") {
        toast.success("Scheduled for publishing");
      } else {
        toast.success("Added to approval queue");
      }
      setPublishClip(null);
      void queryClient.invalidateQueries({ queryKey: ["publish-queue"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Publish action failed");
    },
  });

  if (jobQuery.isLoading) {
    return (
      <div className="p-6 space-y-4 max-w-5xl">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-32 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );
  }

  if (jobQuery.error || !jobQuery.data) {
    return (
      <div className="p-6 max-w-xl space-y-4">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to Dashboard
        </Link>
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 p-5 space-y-2 text-sm text-destructive"
        >
          <p className="font-medium">Could not load this job</p>
          <p className="text-xs opacity-90">
            {jobQuery.error instanceof Error ? jobQuery.error.message : "Job was not found."}
          </p>
        </div>
      </div>
    );
  }

  const { job, clips } = jobQuery.data;
  const isRunning = job.status === "pending" || job.status === "processing";
  const currentStageIndex = Math.max(
    0,
    STAGE_STEPS.findIndex((s) => s.key === job.stage),
  );
  const connectedForProvider = accountsQuery.data?.accounts.find((a) => a.provider === provider);

  return (
    <div className="flex flex-col min-h-full">
      {/* Header */}
      <div className="border-b border-border-subtle px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <Link
            to="/history"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-3 w-3" aria-hidden="true" />
            History
          </Link>
          <h1 className="text-md font-semibold tracking-tight truncate">
            {job.source_meta?.title ?? job.source_url}
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          {isRunning ? (
            <GlassBadge
              speed={0.4}
              className="w-40! h-6! bg-amber-500! text-neutral-950! text-[11px]!"
            >
              {STAGE_STEPS[currentStageIndex]?.label ?? "Processing"}
            </GlassBadge>
          ) : (
            <Badge variant={job.status === "done" ? "success" : "destructive"}>
              {job.status === "done"
                ? `${clips.length} ${clips.length === 1 ? "clip" : "clips"} ready`
                : job.status}
            </Badge>
          )}
          {job.status === "failed" && (
            <GlassButton
              size="sm"
              onClick={() => rerunMutation.mutate()}
              disabled={rerunMutation.isPending}
              icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              iconPosition="start"
            >
              Re-run
            </GlassButton>
          )}
        </div>
      </div>

      <div className="px-5 sm:px-6 py-6 space-y-6 max-w-5xl w-full">
        {/* Progress Panel */}
        {isRunning && (
          <GlassCard
            aria-live="polite"
            className="rounded-2xl! border border-border p-5! space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  {STAGE_STEPS[currentStageIndex]?.label ?? "Processing job"}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Checking automatically every 2 seconds. Temp files are cleaned up once finished.
                </p>
              </div>
              <span className="text-sm font-semibold tabular text-accent">{job.progress}%</span>
            </div>

            <Progress value={job.progress} />

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              {STAGE_STEPS.map((step, index) => {
                const done = index < currentStageIndex;
                const active = index === currentStageIndex;
                return (
                  <div
                    key={step.key}
                    className={cn(
                      "rounded-lg border px-2.5 py-2 text-xs transition-colors",
                      active
                        ? "border-accent/40 bg-accent-subtle text-foreground font-medium"
                        : done
                          ? "border-success/30 bg-success/5 text-success"
                          : "border-border-subtle bg-background/40 text-muted-foreground",
                    )}
                  >
                    {step.label}
                  </div>
                );
              })}
            </div>
          </GlassCard>
        )}

        {/* Failure Panel */}
        {job.status === "failed" && (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/10 p-5 space-y-2 text-sm text-destructive"
          >
            <div className="flex items-center gap-2 font-medium">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Processing stopped</span>
            </div>
            <p className="text-xs leading-relaxed opacity-90">
              {job.error ?? "An unexpected error occurred while processing this video."}
            </p>
          </div>
        )}

        {/* Finished Clips */}
        {job.status === "done" && clips.length === 0 && (
          <GlassCard className="rounded-2xl! border border-border p-8! text-center space-y-2">
            <p className="text-sm font-medium text-foreground">No clips remaining for this job</p>
            <p className="text-xs text-muted-foreground">
              All clips from this job were deleted or none matched the duration filter.
            </p>
          </GlassCard>
        )}

        {clips.length > 0 && (
          <div className="space-y-5">
            {clips.map((clip) => (
              <ClipCard
                key={clip.id}
                clip={clip}
                aspectRatio={job.settings.aspectRatio ?? "9:16"}
                onOpenPublish={(selected) => setPublishClip(selected)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Publish / Approval Queue Modal */}
      <GlassDialog
        open={Boolean(publishClip)}
        onOpenChange={(open) => !open && setPublishClip(null)}
      >
        <GlassDialogContent className="max-w-lg!">
          <GlassDialogTitle>Queue or publish clip</GlassDialogTitle>
          <GlassDialogDescription>
            Clips enter your approval queue by default so you can review before uploading.
          </GlassDialogDescription>

          <div className="space-y-4">
            <GlassSelect
              label="Destination"
              value={provider}
              onValueChange={(v) => v && setProvider(v as "youtube" | "instagram")}
              className="w-full!"
              tempo="quick"
              options={[
                { value: "youtube", label: "YouTube Shorts" },
                { value: "instagram", label: "Instagram Reels" },
              ]}
            />

            {!connectedForProvider && !accountsQuery.isLoading && (
              <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-warning space-y-1">
                <p className="font-medium">
                  No {provider === "youtube" ? "YouTube" : "Instagram"} account connected yet
                </p>
                <p>
                  You can add this clip to the approval queue now and connect your account in{" "}
                  <Link to="/settings" className="underline font-medium">
                    Settings
                  </Link>{" "}
                  before approving.
                </p>
              </div>
            )}

            <GlassSelect
              label="Publishing workflow"
              value={publishMode}
              onValueChange={(v) =>
                v && setPublishMode(v as "approval_queue" | "scheduled" | "publish_now")
              }
              className="w-full!"
              tempo="quick"
              options={[
                { value: "approval_queue", label: "Send to approval queue (recommended)" },
                { value: "scheduled", label: "Schedule for later" },
                { value: "publish_now", label: "Publish immediately" },
              ]}
            />

            {publishMode === "scheduled" && (
              <div className="space-y-2">
                <Label>Schedule date and time</Label>
                <div className="flex justify-center rounded-xl border border-border-subtle bg-background/40 py-2 px-3">
                  <GlassDateReel
                    mode="datetime"
                    minuteStep={5}
                    aria-label="Schedule publish date and time"
                    value={scheduledAt}
                    onValueChange={(next) => {
                      if (next) setScheduledAt(next);
                    }}
                  />
                </div>
              </div>
            )}

            {provider === "youtube" && (
              <GlassSelect
                label="YouTube visibility"
                value={privacyStatus}
                onValueChange={(v) =>
                  v && setPrivacyStatus(v as "public" | "unlisted" | "private")
                }
                className="w-full!"
                tempo="quick"
                options={[
                  { value: "private", label: "Private (works on unverified Google apps)" },
                  { value: "unlisted", label: "Unlisted" },
                  { value: "public", label: "Public (requires audited Google OAuth app)" },
                ]}
              />
            )}

            {publishMode === "publish_now" && (
              <div className="pt-1">
                <GlassSlideToConfirm
                  size="md"
                  fillClassName="bg-amber-500 text-neutral-950"
                  pendingLabel="Uploading clip"
                  successLabel="Published"
                  onConfirm={() => queuePublishMutation.mutateAsync()}
                >
                  Slide to publish immediately
                </GlassSlideToConfirm>
              </div>
            )}
          </div>

          <GlassDialogFooter>
            <GlassDialogClose variant="quiet">Cancel</GlassDialogClose>
            {publishMode !== "publish_now" && (
              <GlassActionButton
                material="tinted"
                className="bg-amber-500! text-neutral-950!"
                pendingLabel="Submitting"
                successLabel="Queued"
                disabled={publishMode === "scheduled" && !scheduledAt}
                onAction={() => queuePublishMutation.mutateAsync()}
              >
                {publishMode === "scheduled" ? "Schedule clip" : "Add to approval queue"}
              </GlassActionButton>
            )}
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}
