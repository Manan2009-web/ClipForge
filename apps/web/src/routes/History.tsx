import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  History as HistoryIcon,
  RefreshCw,
  Scissors,
  Search,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassActionButton } from "@/components/liquid-glass/glass-action-button";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { GlassSlideToConfirm } from "@/components/liquid-glass/glass-slide-to-confirm";
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from "@/components/liquid-glass/glass-button-group";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import { toast } from "@/components/liquid-glass/glass-toast";
import { useUiStore } from "@/stores/uiStore";
import { deleteJob, listJobs, rerunJob } from "@/lib/api";
import { formatRelativeTime } from "@/lib/utils";
import type { JobRecord } from "@/types/clipforge";

type DatePreset = "all" | "today" | "7d" | "30d";

const DATE_TABS = [
  { value: "all", label: "All time" },
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
] as const;

function computeDateFrom(preset: DatePreset): string | undefined {
  const now = new Date();
  if (preset === "today") {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }
  if (preset === "7d") {
    return new Date(now.getTime() - 7 * 86_400_000).toISOString();
  }
  if (preset === "30d") {
    return new Date(now.getTime() - 30 * 86_400_000).toISOString();
  }
  return undefined;
}

export function HistoryPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const theme = useUiStore((s) => s.theme);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [datePreset, setDatePreset] = useState<DatePreset>("all");

  const [jobToDelete, setJobToDelete] = useState<JobRecord | null>(null);
  const [jobToRerun, setJobToRerun] = useState<JobRecord | null>(null);
  const [rerunRightsConfirmed, setRerunRightsConfirmed] = useState(false);

  const dateFrom = useMemo(() => computeDateFrom(datePreset), [datePreset]);

  const jobsQuery = useQuery({
    queryKey: ["jobs", "history", search.trim(), status, datePreset],
    queryFn: () =>
      listJobs({
        search: search.trim() || undefined,
        status,
        from: dateFrom,
        limit: 50,
      }),
    refetchInterval: (query) => {
      const jobs = query.state.data?.jobs ?? [];
      return jobs.some((j) => j.status === "pending" || j.status === "processing") ? 3000 : false;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (jobId: string) => deleteJob(jobId),
    onSuccess: () => {
      toast.success("Job and associated clip files deleted");
      setJobToDelete(null);
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to delete job");
    },
  });

  const rerunMutation = useMutation({
    mutationFn: (jobId: string) => rerunJob(jobId, true),
    onSuccess: ({ job }) => {
      toast.success("Job re-queued with the same settings");
      setJobToRerun(null);
      setRerunRightsConfirmed(false);
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void navigate(`/jobs/${job.id}`);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not re-run job");
    },
  });

  const jobs = jobsQuery.data?.jobs ?? [];

  return (
    <div className="flex flex-col min-h-full">
      <div className="border-b border-border-subtle px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-md font-semibold tracking-tight">History</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Search past jobs, re-run with identical settings, or clean up old files.
          </p>
        </div>
        <GlassButton
          asChild
          size="sm"
          material="tinted"
          className="bg-amber-500! text-neutral-950!"
        >
          <Link to="/dashboard">
            <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
            New clip job
          </Link>
        </GlassButton>
      </div>

      <div className="px-5 sm:px-6 py-5 space-y-4 max-w-5xl w-full">
        {/* Search & Filters */}
        <div className="flex flex-col lg:flex-row lg:items-end gap-3">
          <div className="flex-1 min-w-0">
            <GlassInput
              start={<Search className="h-4 w-4 opacity-60" aria-hidden="true" />}
              value={search}
              onValueChange={setSearch}
              placeholder="Search by video title or URL…"
              className="w-full!"
              aria-label="Search jobs"
            />
          </div>

          <div className="w-full sm:w-48 shrink-0">
            <GlassSelect
              label="Status"
              value={status}
              onValueChange={(v) => v && setStatus(v)}
              className="w-full!"
              tempo="quick"
              options={[
                { value: "all", label: "All statuses" },
                { value: "done", label: "Done" },
                { value: "processing", label: "Processing" },
                { value: "pending", label: "Pending" },
                { value: "failed", label: "Failed" },
              ]}
            />
          </div>

          <div className="shrink-0">
            <GlassTabs
              aria-label="Filter by date range"
              size="md"
              value={datePreset}
              onValueChange={(v) => setDatePreset(v)}
              options={DATE_TABS}
            />
          </div>
        </div>

        {/* Job List */}
        {jobsQuery.isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="flex items-center justify-between gap-4 rounded-xl border border-border-subtle bg-surface p-3.5"
              >
                <div className="flex items-center gap-3 flex-1">
                  <Skeleton className="h-12 w-20 rounded-md shrink-0" />
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                </div>
                <Skeleton className="h-8 w-24" />
              </div>
            ))}
          </div>
        ) : jobsQuery.error ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
          >
            {jobsQuery.error instanceof Error
              ? jobsQuery.error.message
              : "Failed to load job history."}
          </div>
        ) : jobs.length === 0 ? (
          <GlassCard className="rounded-2xl! border border-dashed border-border px-6! py-12! text-center space-y-3">
            <div className="mx-auto h-11 w-11 rounded-xl border border-border bg-surface-raised flex items-center justify-center">
              <HistoryIcon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-foreground">No matching jobs</h2>
              <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                {search || status !== "all" || datePreset !== "all"
                  ? "Clear or adjust your filters to see earlier jobs."
                  : "Jobs you create on the Dashboard will show up here."}
              </p>
            </div>
          </GlassCard>
        ) : (
          <GlassCard className="rounded-2xl! border border-border p-0! overflow-hidden">
            <div className="divide-y divide-border-subtle">
              {jobs.map((job) => (
                <div
                  key={job.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 hover:bg-surface-raised/60 transition-colors"
                >
                  <Link to={`/jobs/${job.id}`} className="flex items-center gap-3 min-w-0 flex-1">
                    {job.source_meta?.thumbnail ? (
                      <img
                        src={job.source_meta.thumbnail}
                        alt=""
                        className="h-12 w-20 rounded-md object-cover border border-border-subtle shrink-0"
                      />
                    ) : (
                      <div className="h-12 w-20 rounded-md bg-muted shrink-0" />
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground truncate">
                        {job.source_meta?.title ?? job.source_url}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground mt-0.5">
                        <span className="tabular">{formatRelativeTime(job.created_at)}</span>
                        <span>·</span>
                        <span className="tabular">
                          {job.clip_count ?? 0} {(job.clip_count ?? 0) === 1 ? "clip" : "clips"}
                        </span>
                        <span>·</span>
                        <span>{job.settings.aspectRatio ?? "9:16"}</span>
                        <span>{job.settings.quality ?? "1080p"}</span>
                      </div>
                    </div>
                  </Link>

                  <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
                    <Badge
                      variant={
                        job.status === "done"
                          ? "success"
                          : job.status === "failed"
                            ? "destructive"
                            : "accent"
                      }
                      className="tabular"
                    >
                      {job.status === "processing" ? `${job.progress}%` : job.status}
                    </Badge>

                    <GlassButtonGroup size="sm" material="clear" aria-label="Job row actions">
                      <GlassButtonGroupItem
                        reveal="Re-run"
                        aria-label="Re-run with same settings"
                        onClick={() => {
                          setRerunRightsConfirmed(false);
                          setJobToRerun(job);
                        }}
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      </GlassButtonGroupItem>
                      <GlassButtonGroupItem
                        reveal="Delete"
                        aria-label="Delete job"
                        className="hover:text-red-400!"
                        onClick={() => setJobToDelete(job)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </GlassButtonGroupItem>
                      <GlassButtonGroupSeparator />
                      <GlassButtonGroupItem onClick={() => void navigate(`/jobs/${job.id}`)}>
                        Open <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </GlassButtonGroupItem>
                    </GlassButtonGroup>
                  </div>
                </div>
              ))}
            </div>
          </GlassCard>
        )}
      </div>

      {/* Delete Job Modal with GlassSlideToConfirm */}
      <GlassDialog alert open={Boolean(jobToDelete)} onOpenChange={(o) => !o && setJobToDelete(null)}>
        <GlassDialogContent>
          <GlassDialogTitle>Delete job and all clips?</GlassDialogTitle>
          <GlassDialogDescription>
            This deletes the job record, all generated clips, and all MP4/thumbnail files from
            storage.
          </GlassDialogDescription>

          <div className="py-2">
            <GlassSlideToConfirm
              size="md"
              fillClassName="bg-red-600 text-white"
              pendingLabel="Deleting job"
              successLabel="Job deleted"
              onConfirm={() => {
                if (!jobToDelete) return Promise.resolve();
                return deleteMutation.mutateAsync(jobToDelete.id);
              }}
            >
              Slide to permanently delete job
            </GlassSlideToConfirm>
          </div>

          <GlassDialogFooter>
            <GlassDialogClose variant="quiet">Cancel</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      {/* Re-run Job Modal */}
      <GlassDialog open={Boolean(jobToRerun)} onOpenChange={(o) => !o && setJobToRerun(null)}>
        <GlassDialogContent>
          <GlassDialogTitle>Re-run job with same settings</GlassDialogTitle>
          <GlassDialogDescription>
            Creates a new job for{" "}
            <span className="text-foreground font-medium">
              {jobToRerun?.source_meta?.title ?? jobToRerun?.source_url}
            </span>
            .
          </GlassDialogDescription>

          <div className="py-2">
            <Checkbox
              name="rerunRights"
              size="sm"
              color="#f59e0b"
              theme={theme}
              checked={rerunRightsConfirmed}
              onChange={setRerunRightsConfirmed}
              label="I confirm I own or have permission to use this content."
            />
          </div>

          <GlassDialogFooter>
            <GlassDialogClose variant="quiet">Cancel</GlassDialogClose>
            <GlassActionButton
              material="tinted"
              className="bg-amber-500! text-neutral-950!"
              pendingLabel="Starting"
              successLabel="Started"
              disabled={!rerunRightsConfirmed}
              onAction={() => {
                if (!jobToRerun) return Promise.resolve();
                return rerunMutation.mutateAsync(jobToRerun.id);
              }}
            >
              Re-run job
            </GlassActionButton>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}
