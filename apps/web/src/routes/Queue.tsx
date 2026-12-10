import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Send,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassActionButton } from "@/components/liquid-glass/glass-action-button";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { toast } from "@/components/liquid-glass/glass-toast";
import {
  approvePublishItem,
  cancelPublishItem,
  listPublishQueue,
} from "@/lib/api";
import { formatRelativeTime } from "@/lib/utils";
import type { PublishQueueItem } from "@/types/clipforge";

type QueueTab = "queued" | "scheduled" | "published" | "failed" | "all";

function StatusBadge({ status }: { status: PublishQueueItem["status"] }) {
  switch (status) {
    case "published":
      return <Badge variant="success">Published</Badge>;
    case "scheduled":
      return <Badge variant="accent">Scheduled</Badge>;
    case "pending":
      return <Badge variant="accent">Uploading…</Badge>;
    case "failed":
      return <Badge variant="destructive">Failed</Badge>;
    case "cancelled":
      return <Badge variant="muted">Cancelled</Badge>;
    case "queued":
    default:
      return <Badge variant="warning">Needs approval</Badge>;
  }
}

export function QueuePage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<QueueTab>("queued");

  const queueQuery = useQuery({
    queryKey: ["publish-queue"],
    queryFn: listPublishQueue,
    refetchInterval: 5000,
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => approvePublishItem(id),
    onSuccess: ({ item }) => {
      if (item.error) {
        toast.warning(`Uploaded with notice: ${item.error}`);
      } else {
        toast.success("Clip published");
      }
      void queryClient.invalidateQueries({ queryKey: ["publish-queue"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Publishing failed");
      void queryClient.invalidateQueries({ queryKey: ["publish-queue"] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => cancelPublishItem(id),
    onSuccess: () => {
      toast.success("Queue item removed");
      void queryClient.invalidateQueries({ queryKey: ["publish-queue"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not remove item");
    },
  });

  const items = queueQuery.data?.items ?? [];
  const filtered =
    tab === "all"
      ? items
      : items.filter((item) =>
          tab === "queued"
            ? item.status === "queued" || item.status === "pending"
            : item.status === tab,
        );

  const tabOptions: Array<{ value: QueueTab; label: string }> = [
    {
      value: "queued",
      label: `Needs approval (${items.filter((i) => i.status === "queued" || i.status === "pending").length})`,
    },
    {
      value: "scheduled",
      label: `Scheduled (${items.filter((i) => i.status === "scheduled").length})`,
    },
    {
      value: "published",
      label: `Published (${items.filter((i) => i.status === "published").length})`,
    },
    {
      value: "failed",
      label: `Failed (${items.filter((i) => i.status === "failed").length})`,
    },
    { value: "all", label: `All (${items.length})` },
  ];

  return (
    <div className="flex flex-col min-h-full">
      <div className="border-b border-border-subtle px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-md font-semibold tracking-tight">Approval Queue</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Review queued clips before uploading to YouTube Shorts or Instagram Reels.
          </p>
        </div>
        <GlassButton asChild size="sm">
          <Link to="/settings">Manage connected accounts</Link>
        </GlassButton>
      </div>

      <div className="px-5 sm:px-6 py-5 space-y-4 max-w-5xl w-full">
        <div className="overflow-x-auto pb-1">
          <GlassTabs<QueueTab>
            aria-label="Filter queue items"
            size="md"
            value={tab}
            onValueChange={setTab}
            options={tabOptions}
          />
        </div>

        {queueQuery.isLoading ? (
          <div className="space-y-2.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-20 w-full rounded-xl" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <GlassCard className="rounded-2xl! border border-dashed border-border px-6! py-12! text-center space-y-2">
            <div className="mx-auto h-11 w-11 rounded-xl border border-border bg-surface-raised flex items-center justify-center">
              <Send className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            </div>
            <p className="text-sm font-semibold text-foreground">Nothing in this queue</p>
            <p className="text-xs text-muted-foreground max-w-xs mx-auto">
              Open any finished clip and click Publish to send it to your approval queue.
            </p>
          </GlassCard>
        ) : (
          <div className="space-y-3">
            {filtered.map((item) => (
              <GlassCard
                key={item.id}
                className="rounded-2xl! border border-border p-4! flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="default">
                      {item.provider === "youtube" ? "YouTube Shorts" : "Instagram Reels"}
                    </Badge>
                    <StatusBadge status={item.status} />
                    {item.provider === "youtube" && (
                      <Badge variant="muted">{item.privacy_status}</Badge>
                    )}
                  </div>

                  <p className="text-sm font-medium text-foreground truncate">
                    {item.metadata?.title ?? item.clip?.chosen_title ?? "Untitled clip"}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>Queued {formatRelativeTime(item.created_at)}</span>
                    {item.scheduled_for && item.status === "scheduled" && (
                      <span className="inline-flex items-center gap-1 text-accent">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        Scheduled for {new Date(item.scheduled_for).toLocaleString()}
                      </span>
                    )}
                    {item.clip?.job_id && (
                      <Link
                        to={`/jobs/${item.clip.job_id}`}
                        className="underline hover:text-foreground"
                      >
                        View clip
                      </Link>
                    )}
                  </div>

                  {item.error && (
                    <div className="flex items-start gap-1.5 text-xs text-destructive pt-1">
                      <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                      <span>{item.error}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {item.platform_url && (
                    <GlassButton asChild size="sm">
                      <a href={item.platform_url} target="_blank" rel="noreferrer">
                        Open <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </GlassButton>
                  )}

                  {(item.status === "queued" ||
                    item.status === "scheduled" ||
                    item.status === "failed") && (
                    <GlassActionButton
                      material="tinted"
                      size="sm"
                      className="bg-amber-500! text-neutral-950!"
                      pendingLabel="Publishing"
                      successLabel="Published"
                      onAction={() => approveMutation.mutateAsync(item.id)}
                      icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      {item.status === "failed" ? "Retry" : "Approve & Publish"}
                    </GlassActionButton>
                  )}

                  <GlassButton
                    size="sm"
                    onClick={() => cancelMutation.mutate(item.id)}
                    aria-label="Remove queue item"
                    title="Remove queue item"
                    className="w-8! px-0! hover:text-red-400!"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </GlassButton>
                </div>
              </GlassCard>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
