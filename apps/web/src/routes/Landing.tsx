import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Check, Link2, Scissors } from "lucide-react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassBadge } from "@/components/liquid-glass/glass-badge";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import {
  GlassAccordion,
  GlassAccordionContent,
  GlassAccordionItem,
  GlassAccordionList,
  GlassAccordionTrigger,
} from "@/components/liquid-glass/glass-accordion";
import { sweepFrom, sweepPage } from "@/components/liquid-glass/glass-sweep";

type PreviewAspect = "9:16" | "1:1" | "4:5";

const ASPECT_CLASS: Record<PreviewAspect, string> = {
  "9:16": "w-40 aspect-[9/16]",
  "1:1": "w-48 aspect-square",
  "4:5": "w-44 aspect-[4/5]",
};

export function LandingPage() {
  const navigate = useNavigate();
  const [previewAspect, setPreviewAspect] = useState<PreviewAspect>("9:16");

  function goWithSweep(to: string, target?: Element) {
    const change = () => void navigate(to);
    const origin = target
      ? sweepFrom(target, "center")
      : { at: { x: window.innerWidth / 2, y: 120 } };
    const swept = sweepPage({
      ...origin,
      from: "center",
      tune: { gather: 120, run: 600 },
      work: Promise.resolve(),
      change,
    });
    if (!swept) change();
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Header */}
      <header className="border-b border-border-subtle">
        <div className="mx-auto max-w-5xl flex items-center justify-between px-5 py-4">
          <Link to="/" className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent">
              <Scissors className="h-3.5 w-3.5 text-accent-foreground" aria-hidden="true" />
            </div>
            <span className="text-sm font-semibold tracking-tight">ClipForge</span>
          </Link>

          <div className="flex items-center gap-2.5">
            <GlassButton
              size="sm"
              onClick={(e) => goWithSweep("/login", e.currentTarget)}
            >
              Sign in
            </GlassButton>
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-amber-500! text-neutral-950!"
              onClick={(e) => goWithSweep("/signup", e.currentTarget)}
            >
              Get started
            </GlassButton>
          </div>
        </div>
      </header>

      {/* Editorial Hero + Real Product Preview */}
      <main className="flex-1 mx-auto w-full max-w-5xl px-5 py-12 sm:py-16 space-y-12">
        <div className="max-w-2xl space-y-4">
          <div className="flex items-center gap-2.5">
            <GlassBadge
              speed={0.35}
              className="w-40! h-6! bg-amber-500! text-neutral-950! text-[11px]!"
            >
              YouTube VOD + Live Capture
            </GlassBadge>
          </div>

          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
            Long YouTube videos and streams, turned into vertical clips ready to post.
          </h1>
          <p className="text-base text-muted-foreground leading-relaxed">
            Paste a link. ClipForge downloads the source, finds the highest-retention segments,
            crops to 9:16 with burned-in subtitles, drafts titles and descriptions, and routes
            clips to your approval queue for YouTube Shorts and Instagram Reels.
          </p>
          <div className="pt-2 flex flex-wrap items-center gap-4">
            <GlassButton
              size="lg"
              material="tinted"
              className="bg-amber-500! text-neutral-950!"
              icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              onClick={(e) => goWithSweep("/signup", e.currentTarget)}
            >
              Get started
            </GlassButton>
            <span className="text-xs text-muted-foreground">
              Runs locally with Node.js + Firebase, or deploy to Vercel, Render, and Firebase.
            </span>
          </div>
        </div>

        {/* Realistic Product Interface Preview inside Liquid Glass Card */}
        <GlassCard
          blur={3}
          className="rounded-2xl! border border-border overflow-hidden p-0!"
          aria-label="ClipForge workspace preview"
        >
          {/* Window Chrome */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-3 bg-background/50">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Scissors className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <span className="font-medium text-foreground">ClipForge</span>
              <span>/</span>
              <span>jobs / product-launch-keynote</span>
            </div>

            <div className="flex items-center gap-3">
              <GlassTabs
                aria-label="Preview aspect ratio"
                size="sm"
                value={previewAspect}
                onValueChange={(v) => setPreviewAspect(v)}
                options={[
                  { value: "9:16", label: "9:16" },
                  { value: "1:1", label: "1:1" },
                  { value: "4:5", label: "4:5" },
                ]}
              />
              <span className="rounded-full border border-success/30 bg-success/10 px-2.5 py-0.5 text-2xs font-medium text-success">
                3 clips ready
              </span>
            </div>
          </div>

          {/* Preview Body */}
          <div className="p-4 sm:p-5 space-y-4">
            {/* Link bar preview */}
            <div className="flex flex-col sm:flex-row gap-2 rounded-xl border border-border-subtle bg-background/50 p-3">
              <div className="flex-1 flex items-center gap-2 text-xs text-muted-foreground font-mono truncate px-2">
                <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">https://www.youtube.com/watch?v=keynote-recording</span>
              </div>
              <div className="flex items-center gap-2 text-2xs text-muted-foreground tabular shrink-0">
                <span className="rounded border border-border-subtle px-2 py-1">{previewAspect}</span>
                <span className="rounded border border-border-subtle px-2 py-1">1080p</span>
                <span className="rounded border border-border-subtle px-2 py-1">Karaoke subs</span>
              </div>
            </div>

            {/* Result row preview */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 rounded-xl border border-border-subtle bg-background/40 p-4 items-center">
              {/* Frame preview */}
              <div className="md:col-span-4 flex justify-center">
                <GlassCard
                  blur={2}
                  className={`${ASPECT_CLASS[previewAspect]} rounded-xl! border border-border bg-surface-raised/80 p-3! flex flex-col justify-between transition-all duration-200`}
                >
                  <div className="flex items-center justify-between text-2xs text-muted-foreground tabular">
                    <span>04:12 – 04:54</span>
                    <span>42s</span>
                  </div>
                  <div className="space-y-1 text-center pb-3">
                    <p className="text-xs font-semibold text-foreground leading-snug">
                      Why latency <span className="text-accent">matters</span> most
                    </p>
                  </div>
                </GlassCard>
              </div>

              {/* Metadata */}
              <div className="md:col-span-8 space-y-3 text-left">
                <div className="flex items-center gap-3">
                  <span className="text-xs text-muted-foreground">Virality score</span>
                  <span className="text-sm font-semibold tabular">91/100</span>
                  <div className="h-1 w-28 rounded-full bg-muted overflow-hidden">
                    <div className="h-full w-[91%] bg-accent" />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Opens with a concrete contrarian claim and resolves with a measurable demo benchmark.
                </p>

                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center gap-2 rounded-lg border border-accent bg-accent-subtle px-3 py-1.5 text-xs text-foreground">
                    <Check className="h-3 w-3 text-accent shrink-0" aria-hidden="true" />
                    Why 120ms feels slower than you think
                  </div>
                  <div className="rounded-lg border border-border-subtle px-3 py-1.5 text-xs text-muted-foreground">
                    The real bottleneck in video pipelines
                  </div>
                </div>
              </div>
            </div>
          </div>
        </GlassCard>

        {/* Architecture & Workflow FAQ Accordion */}
        <section className="space-y-3" aria-label="How ClipForge works">
          <h2 className="text-sm font-semibold text-foreground">Built for real workflows</h2>
          <GlassAccordion variant="tiles" tempo="quick">
            <GlassAccordionList className="w-full! gap-2.5">
              <GlassAccordionItem value="live">
                <GlassAccordionTrigger>
                  How does live stream clipping work?
                </GlassAccordionTrigger>
                <GlassAccordionContent>
                  ClipForge uses a capture-then-clip model: record a fixed window (1–30 minutes)
                  via yt-dlp first, then transcribe, detect highlights, crop, and burn subtitles.
                  It never claims zero-latency live clipping.
                </GlassAccordionContent>
              </GlassAccordionItem>

              <GlassAccordionItem value="local">
                <GlassAccordionTrigger>
                  What runs on your machine vs the cloud?
                </GlassAccordionTrigger>
                <GlassAccordionContent>
                  Node.js, npm workspaces, bundled ffmpeg-static, and yt-dlp-exec run everything
                  locally with zero Docker or Python setup. Auth, metadata, and queues persist in
                  Firebase Firestore, with automatic local disk clip fallback on the Spark plan.
                </GlassAccordionContent>
              </GlassAccordionItem>

              <GlassAccordionItem value="publish">
                <GlassAccordionTrigger>
                  How does YouTube and Instagram publishing stay safe?
                </GlassAccordionTrigger>
                <GlassAccordionContent>
                  Every clip routes to an approval queue by default. OAuth tokens are encrypted with
                  AES-256-GCM at rest, and ClipForge surfaces honest platform limits (such as
                  unverified Google apps defaulting uploads to Private or Meta App Review rules).
                </GlassAccordionContent>
              </GlassAccordionItem>
            </GlassAccordionList>
          </GlassAccordion>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border-subtle">
        <div className="mx-auto max-w-5xl px-5 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>ClipForge — content rights confirmation required on every job</span>
          <div className="flex items-center gap-4">
            <Link to="/login" className="hover:text-foreground transition-colors">
              Sign in
            </Link>
            <Link to="/signup" className="hover:text-foreground transition-colors">
              Create account
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
