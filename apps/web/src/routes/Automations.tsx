import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Play, Plus, Trash2, Zap } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { JobSettingsPanel } from "@/components/JobSettingsPanel";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassActionButton } from "@/components/liquid-glass/glass-action-button";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import { RangeSlider } from "@/components/liquid-glass/controls/RangeSlider";
import { toast } from "@/components/liquid-glass/glass-toast";
import { useUiStore } from "@/stores/uiStore";
import {
  createAutomation,
  deleteAutomation,
  listAutomations,
  runAutomation,
  updateAutomation,
} from "@/lib/api";
import { formatRelativeTime } from "@/lib/utils";
import {
  DEFAULT_JOB_SETTINGS,
  type AutomationRule,
  type JobSettings,
} from "@/types/clipforge";

export function AutomationsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const theme = useUiStore((s) => s.theme);

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [triggerType, setTriggerType] = useState<"manual_link" | "channel_new_video">(
    "manual_link",
  );
  const [channelUrl, setChannelUrl] = useState("");
  const [settings, setSettings] = useState<JobSettings>(DEFAULT_JOB_SETTINGS);
  const [publishMode, setPublishMode] = useState<"approval_queue" | "auto_publish">(
    "approval_queue",
  );
  const [targetYoutube, setTargetYoutube] = useState(true);
  const [targetInstagram, setTargetInstagram] = useState(false);
  const [scheduleDelayMinutes, setScheduleDelayMinutes] = useState(30);
  const [privacyStatus, setPrivacyStatus] = useState<"public" | "unlisted" | "private">("private");
  const [dailyLimit, setDailyLimit] = useState(5);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);

  const [runRule, setRunRule] = useState<AutomationRule | null>(null);
  const [runUrl, setRunUrl] = useState("");

  const rulesQuery = useQuery({
    queryKey: ["automations"],
    queryFn: listAutomations,
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const targetProviders: Array<"youtube" | "instagram"> = [];
      if (targetYoutube) targetProviders.push("youtube");
      if (targetInstagram) targetProviders.push("instagram");

      return createAutomation({
        name: name.trim(),
        trigger_type: triggerType,
        trigger_config: triggerType === "channel_new_video" ? { channelUrl: channelUrl.trim() } : {},
        action_config: {
          settings,
          publishMode,
          targetProviders,
          scheduleDelayMinutes: publishMode === "auto_publish" ? scheduleDelayMinutes : 0,
          privacyStatus,
        },
        enabled: true,
        daily_limit: dailyLimit,
        rights_confirmed: rightsConfirmed,
      });
    },
    onSuccess: () => {
      toast.success("Automation rule created");
      setCreateOpen(false);
      setName("");
      setChannelUrl("");
      setRightsConfirmed(false);
      void queryClient.invalidateQueries({ queryKey: ["automations"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not create rule");
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      updateAutomation(id, { enabled }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["automations"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to update rule");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAutomation(id),
    onSuccess: () => {
      toast.success("Automation rule deleted");
      void queryClient.invalidateQueries({ queryKey: ["automations"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to delete rule");
    },
  });

  const runMutation = useMutation({
    mutationFn: ({ id, url }: { id: string; url?: string }) => runAutomation(id, url),
    onSuccess: ({ jobId }) => {
      toast.success("Automation triggered — job queued");
      setRunRule(null);
      setRunUrl("");
      void navigate(`/jobs/${jobId}`);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not trigger automation");
    },
  });

  const rules = rulesQuery.data?.rules ?? [];

  return (
    <div className="flex flex-col min-h-full">
      <div className="border-b border-border-subtle px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-md font-semibold tracking-tight">Automations</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Preset clipping workflows that send finished clips to your approval queue or schedule.
          </p>
        </div>
        <GlassButton
          size="sm"
          material="tinted"
          className="bg-amber-500! text-neutral-950!"
          onClick={() => setCreateOpen(true)}
          icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          iconPosition="start"
        >
          New rule
        </GlassButton>
      </div>

      <div className="px-5 sm:px-6 py-5 space-y-3 max-w-5xl w-full">
        {rulesQuery.isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-24 w-full rounded-xl" />
            ))}
          </div>
        ) : rules.length === 0 ? (
          <GlassCard className="rounded-2xl! border border-dashed border-border px-6! py-12! text-center space-y-3">
            <div className="mx-auto h-11 w-11 rounded-xl border border-border bg-surface-raised flex items-center justify-center">
              <Zap className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-foreground">No automation rules yet</h2>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                Create a rule to apply consistent clip settings and automatically route generated clips to your approval queue or publish schedule.
              </p>
            </div>
            <div className="flex justify-center pt-1">
              <GlassButton
                size="sm"
                material="tinted"
                className="bg-amber-500! text-neutral-950!"
                onClick={() => setCreateOpen(true)}
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                iconPosition="start"
              >
                Create your first rule
              </GlassButton>
            </div>
          </GlassCard>
        ) : (
          <div className="space-y-3">
            {rules.map((rule) => (
              <GlassCard
                key={rule.id}
                className="rounded-2xl! border border-border p-4! flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-foreground">{rule.name}</h2>
                    <Badge variant="default">
                      {rule.trigger_type === "channel_new_video"
                        ? "Channel watch"
                        : "Manual link preset"}
                    </Badge>
                    <Badge
                      variant={
                        rule.action_config.publishMode === "auto_publish" ? "warning" : "accent"
                      }
                    >
                      {rule.action_config.publishMode === "auto_publish"
                        ? "Auto-schedule"
                        : "Approval queue"}
                    </Badge>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    {rule.action_config.settings.clipCount === "auto"
                      ? "Auto clips"
                      : `${rule.action_config.settings.clipCount} clips`}{" "}
                    · {rule.action_config.settings.aspectRatio} ·{" "}
                    {rule.action_config.settings.quality} · Limit{" "}
                    <span className="tabular">{rule.daily_limit}/day</span>
                    {rule.last_run_at ? ` · Last run ${formatRelativeTime(rule.last_run_at)}` : ""}
                  </p>

                  {rule.trigger_config.channelUrl && (
                    <p className="text-xs font-mono text-muted-foreground truncate">
                      {rule.trigger_config.channelUrl}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  <Switch
                    name={`rule-enabled-${rule.id}`}
                    label={`Enable ${rule.name}`}
                    labelSide="left"
                    size="sm"
                    color="#f59e0b"
                    theme={theme}
                    checked={rule.enabled}
                    onChange={(checked) =>
                      toggleMutation.mutate({ id: rule.id, enabled: checked })
                    }
                  />
                  <GlassButton
                    size="sm"
                    onClick={() => {
                      if (rule.trigger_type === "channel_new_video") {
                        runMutation.mutate({ id: rule.id });
                      } else {
                        setRunUrl("");
                        setRunRule(rule);
                      }
                    }}
                    disabled={runMutation.isPending}
                    icon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
                    iconPosition="start"
                  >
                    Run
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    onClick={() => deleteMutation.mutate(rule.id)}
                    aria-label="Delete rule"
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

      {/* Create Rule Dialog */}
      <GlassDialog open={createOpen} onOpenChange={setCreateOpen}>
        <GlassDialogContent className="max-w-2xl! max-h-[90vh] overflow-y-auto!">
          <GlassDialogTitle>Create automation rule</GlassDialogTitle>
          <GlassDialogDescription>
            Approval queue is enabled by default. Auto-publish is opt-in with daily caps.
          </GlassDialogDescription>

          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
              <div className="space-y-1.5">
                <Label htmlFor="rule-name">Rule name</Label>
                <GlassInput
                  id="rule-name"
                  className="w-full!"
                  value={name}
                  onValueChange={setName}
                  placeholder="Podcast Shorts preset"
                />
              </div>

              <GlassSelect
                label="Trigger"
                value={triggerType}
                onValueChange={(v) =>
                  v && setTriggerType(v as "manual_link" | "channel_new_video")
                }
                className="w-full!"
                tempo="quick"
                options={[
                  { value: "manual_link", label: "When I run this rule with a link" },
                  { value: "channel_new_video", label: "When a YouTube channel posts a video" },
                ]}
              />
            </div>

            {triggerType === "channel_new_video" && (
              <div className="space-y-1.5">
                <Label htmlFor="rule-channel-url">YouTube channel URL</Label>
                <GlassInput
                  id="rule-channel-url"
                  className="w-full!"
                  value={channelUrl}
                  onValueChange={setChannelUrl}
                  placeholder="https://www.youtube.com/@yourchannel"
                />
              </div>
            )}

            <div className="border-t border-border-subtle pt-4">
              <JobSettingsPanel value={settings} onChange={setSettings} idPrefix="rule" />
            </div>

            <div className="border-t border-border-subtle pt-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Label>After clipping</Label>
                <GlassTabs
                  aria-label="After clipping mode"
                  size="sm"
                  value={publishMode}
                  onValueChange={(v) => setPublishMode(v)}
                  options={[
                    { value: "approval_queue", label: "Approval queue" },
                    { value: "auto_publish", label: "Auto-publish schedule" },
                  ]}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <RangeSlider
                  label="Daily publish cap"
                  min={1}
                  max={30}
                  step={1}
                  size="sm"
                  color="#f59e0b"
                  theme={theme}
                  value={dailyLimit}
                  onChange={setDailyLimit}
                />

                {publishMode === "auto_publish" && (
                  <RangeSlider
                    label="Schedule delay (min)"
                    min={0}
                    max={240}
                    step={5}
                    size="sm"
                    color="#f59e0b"
                    theme={theme}
                    value={scheduleDelayMinutes}
                    onChange={setScheduleDelayMinutes}
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <Checkbox
                  name="targetYoutube"
                  size="sm"
                  color="#f59e0b"
                  theme={theme}
                  checked={targetYoutube}
                  onChange={setTargetYoutube}
                  label="Queue for YouTube Shorts"
                />

                <Checkbox
                  name="targetInstagram"
                  size="sm"
                  color="#f59e0b"
                  theme={theme}
                  checked={targetInstagram}
                  onChange={setTargetInstagram}
                  label="Queue for Instagram Reels"
                />
              </div>

              {targetYoutube && (
                <div className="max-w-xs">
                  <GlassSelect
                    label="YouTube visibility"
                    value={privacyStatus}
                    onValueChange={(v) =>
                      v && setPrivacyStatus(v as "public" | "unlisted" | "private")
                    }
                    className="w-full!"
                    tempo="quick"
                    options={[
                      { value: "private", label: "Private" },
                      { value: "unlisted", label: "Unlisted" },
                      { value: "public", label: "Public" },
                    ]}
                  />
                </div>
              )}

              <div className="pt-1">
                <Checkbox
                  name="ruleRightsConfirmed"
                  size="sm"
                  color="#f59e0b"
                  theme={theme}
                  checked={rightsConfirmed}
                  onChange={setRightsConfirmed}
                  label="I own or have permission to clip and publish content processed by this rule."
                />
              </div>
            </div>
          </div>

          <GlassDialogFooter>
            <GlassDialogClose variant="quiet">Cancel</GlassDialogClose>
            <GlassActionButton
              material="tinted"
              className="bg-amber-500! text-neutral-950!"
              pendingLabel="Saving"
              successLabel="Created"
              disabled={
                !name.trim() ||
                !rightsConfirmed ||
                (triggerType === "channel_new_video" && !channelUrl.trim())
              }
              onAction={() => createMutation.mutateAsync()}
            >
              Create rule
            </GlassActionButton>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      {/* Run Manual Link Rule Dialog */}
      <GlassDialog open={Boolean(runRule)} onOpenChange={(o) => !o && setRunRule(null)}>
        <GlassDialogContent>
          <GlassDialogTitle>Run &ldquo;{runRule?.name}&rdquo;</GlassDialogTitle>
          <GlassDialogDescription>
            Paste a YouTube video URL to process with this rule&apos;s settings.
          </GlassDialogDescription>

          <div className="space-y-1.5">
            <Label htmlFor="run-rule-url">YouTube URL</Label>
            <GlassInput
              id="run-rule-url"
              type="url"
              className="w-full!"
              value={runUrl}
              onValueChange={setRunUrl}
              placeholder="https://www.youtube.com/watch?v=..."
            />
          </div>

          <GlassDialogFooter>
            <GlassDialogClose variant="quiet">Cancel</GlassDialogClose>
            <GlassActionButton
              material="tinted"
              className="bg-amber-500! text-neutral-950!"
              pendingLabel="Starting"
              successLabel="Queued"
              disabled={!runUrl.trim()}
              onAction={() => {
                if (!runRule) return Promise.resolve();
                return runMutation.mutateAsync({ id: runRule.id, url: runUrl.trim() });
              }}
            >
              Start job
            </GlassActionButton>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}
