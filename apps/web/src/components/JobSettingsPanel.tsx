import { Label } from "@/components/ui/label";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { RangeSlider } from "@/components/liquid-glass/controls/RangeSlider";
import { useUiStore } from "@/stores/uiStore";
import {
  SUPPORTED_LANGUAGES,
  type AspectRatio,
  type ClipLength,
  type ExportQuality,
  type JobSettings,
  type SubtitlePosition,
  type SubtitleStyle,
  type ToneHint,
} from "@/types/clipforge";

interface JobSettingsPanelProps {
  value: JobSettings;
  onChange: (next: JobSettings) => void;
  isLiveStream?: boolean;
  idPrefix?: string;
}

const CLIP_COUNT_MODES = [
  { value: "auto", label: "Auto" },
  { value: "custom", label: "Custom count" },
] as const;

export function JobSettingsPanel({
  value,
  onChange,
  isLiveStream = false,
  idPrefix = "job",
}: JobSettingsPanelProps) {
  const theme = useUiStore((s) => s.theme);

  const update = (patch: Partial<JobSettings>) => {
    onChange({ ...value, ...patch });
  };

  const updateSubtitles = (patch: Partial<JobSettings["subtitles"]>) => {
    onChange({
      ...value,
      subtitles: { ...value.subtitles, ...patch },
    });
  };

  const countMode = value.clipCount === "auto" ? "auto" : "custom";
  const numericCount = typeof value.clipCount === "number" ? value.clipCount : 5;

  return (
    <div className="space-y-5">
      {/* Live Stream Capture Option */}
      {(isLiveStream || value.liveCapture) && (
        <div className="rounded-xl border border-warning/30 bg-warning/5 p-4 space-y-4">
          <div>
            <p className="text-sm font-medium text-foreground">
              Live stream capture (capture-then-clip)
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              ClipForge records the stream for the duration below first, then runs highlight detection and clipping. This is not real-time streaming.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <GlassSelect
              label="Capture mode"
              value={value.liveCapture?.mode ?? "record_minutes"}
              onValueChange={(mode) => {
                if (!mode) return;
                update({
                  liveCapture: {
                    mode: mode as "last_minutes" | "record_minutes",
                    minutes: value.liveCapture?.minutes ?? 5,
                  },
                });
              }}
              className="w-full!"
              tempo="quick"
              options={[
                { value: "record_minutes", label: "Record next X minutes" },
                { value: "last_minutes", label: "Capture last X minutes (DVR)" },
              ]}
            />

            <div className="pb-1">
              <RangeSlider
                label="Capture duration (min)"
                min={1}
                max={30}
                step={1}
                size="sm"
                color="#f59e0b"
                theme={theme}
                value={value.liveCapture?.minutes ?? 5}
                onChange={(minutes) =>
                  update({
                    liveCapture: {
                      mode: value.liveCapture?.mode ?? "record_minutes",
                      minutes,
                    },
                  })
                }
              />
            </div>
          </div>
        </div>
      )}

      {/* Clip Count Mode (Auto vs RangeSlider) */}
      <div className="rounded-xl border border-border-subtle bg-background/40 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Label>Number of clips</Label>
            <p className="text-xs text-muted-foreground mt-0.5">
              {countMode === "auto"
                ? "Gemini picks the strongest segments automatically."
                : `Generating up to ${numericCount} ${numericCount === 1 ? "clip" : "clips"}.`}
            </p>
          </div>

          <GlassTabs
            aria-label="Clip count mode"
            size="sm"
            value={countMode}
            onValueChange={(next) =>
              update({ clipCount: next === "auto" ? "auto" : numericCount })
            }
            options={CLIP_COUNT_MODES}
          />
        </div>

        {countMode === "custom" && (
          <div className="pt-1">
            <RangeSlider
              label="Target clips"
              min={1}
              max={20}
              step={1}
              size="sm"
              color="#f59e0b"
              theme={theme}
              value={numericCount}
              onChange={(n) => update({ clipCount: n })}
            />
          </div>
        )}
      </div>

      {/* Primary Clip Options */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <GlassSelect
          label="Clip length"
          value={value.clipLength}
          onValueChange={(v) => v && update({ clipLength: v as ClipLength })}
          className="w-full!"
          tempo="quick"
          options={[
            { value: "auto", label: "Auto (15–75s)" },
            { value: "15", label: "15 seconds" },
            { value: "30", label: "30 seconds" },
            { value: "45", label: "45 seconds" },
            { value: "60", label: "60 seconds" },
            { value: "90", label: "90 seconds" },
            { value: "120", label: "2 minutes" },
            { value: "180", label: "3 minutes" },
          ]}
        />

        <GlassSelect
          label="Aspect ratio"
          value={value.aspectRatio}
          onValueChange={(v) => v && update({ aspectRatio: v as AspectRatio })}
          className="w-full!"
          tempo="quick"
          options={[
            { value: "9:16", label: "9:16 Vertical (Shorts)" },
            { value: "1:1", label: "1:1 Square" },
            { value: "4:5", label: "4:5 Portrait" },
          ]}
        />

        <GlassSelect
          label="Export quality"
          value={value.quality}
          onValueChange={(v) => v && update({ quality: v as ExportQuality })}
          className="w-full!"
          tempo="quick"
          options={[
            { value: "1080p", label: "1080p HD" },
            { value: "720p", label: "720p Standard" },
          ]}
        />

        <GlassSelect
          label="Moment tone hint"
          value={value.tone}
          onValueChange={(v) => v && update({ tone: v as ToneHint })}
          className="w-full!"
          tempo="quick"
          options={[
            { value: "auto", label: "Auto (best hooks)" },
            { value: "educational", label: "Educational / insights" },
            { value: "funny", label: "Funny / comedic" },
            { value: "hype", label: "Hype / high energy" },
            { value: "emotional", label: "Emotional / stories" },
          ]}
        />
      </div>

      {/* Subtitles Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-background/50 px-4 py-3">
        <div>
          <p className="text-sm font-medium text-foreground">Burned-in subtitles</p>
          <p className="text-xs text-muted-foreground">
            Render styled captions directly into each exported clip.
          </p>
        </div>

        <Switch
          name={`${idPrefix}-subs-toggle`}
          label="Burned-in subtitles"
          labelSide="left"
          size="sm"
          color="#f59e0b"
          theme={theme}
          checked={value.subtitles.enabled}
          onChange={(checked) => updateSubtitles({ enabled: checked })}
        />
      </div>

      {/* Subtitle Options */}
      {value.subtitles.enabled && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 rounded-xl border border-border-subtle bg-background/40 p-3.5">
          <GlassSelect
            label="Subtitle style"
            value={value.subtitles.style}
            onValueChange={(v) => v && updateSubtitles({ style: v as SubtitleStyle })}
            className="w-full!"
            tempo="quick"
            options={[
              { value: "bold", label: "Bold (clean outline)" },
              { value: "minimal", label: "Minimal" },
              { value: "boxed", label: "Boxed background" },
              { value: "karaoke", label: "Karaoke highlight" },
            ]}
          />

          <GlassSelect
            label="Position"
            value={value.subtitles.position}
            onValueChange={(v) => v && updateSubtitles({ position: v as SubtitlePosition })}
            className="w-full!"
            tempo="quick"
            options={[
              { value: "bottom", label: "Bottom" },
              { value: "middle", label: "Middle" },
              { value: "top", label: "Top" },
            ]}
          />

          <GlassSelect
            label="Spoken language"
            value={value.subtitles.language}
            onValueChange={(v) => v && updateSubtitles({ language: v })}
            className="w-full!"
            tempo="quick"
            options={SUPPORTED_LANGUAGES.map((lang) => ({ value: lang, label: lang }))}
          />

          <GlassSelect
            label="Translate subtitles"
            value={value.subtitles.translateTo}
            onValueChange={(v) => v && updateSubtitles({ translateTo: v })}
            className="w-full!"
            tempo="quick"
            options={[
              { value: "none", label: "No translation" },
              ...SUPPORTED_LANGUAGES.map((lang) => ({
                value: lang,
                label: `Translate to ${lang}`,
              })),
            ]}
          />
        </div>
      )}
    </div>
  );
}
