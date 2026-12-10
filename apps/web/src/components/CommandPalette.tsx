import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Film,
  History,
  LayoutDashboard,
  Moon,
  Send,
  Settings,
  Sliders,
  Sparkles,
  Sun,
  Zap,
} from "lucide-react";
import { setGlassTempo, useGlassTempo } from "@/components/liquid-glass";
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { GlassSearch, type GlassSearchLayer } from "@/components/liquid-glass/glass-search";
import { sweepPage } from "@/components/liquid-glass/glass-sweep";
import { listJobs } from "@/lib/api";
import { useUiStore } from "@/stores/uiStore";

export function CommandPalette() {
  const navigate = useNavigate();
  const { commandPaletteOpen, setCommandPaletteOpen, theme, toggleTheme } = useUiStore();
  const tempo = useGlassTempo();

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  const layers: GlassSearchLayer[] = useMemo(
    () => [
      {
        value: "pages",
        label: "Pages",
        icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" />,
        items: [
          {
            value: "/dashboard",
            label: "Dashboard",
            description: "Paste a YouTube link and configure a new job",
            icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" />,
            keywords: ["home", "new", "clip", "youtube"],
          },
          {
            value: "/history",
            label: "History",
            description: "Browse past jobs, filters, and re-runs",
            icon: <History className="h-4 w-4" aria-hidden="true" />,
            keywords: ["jobs", "past", "archive"],
          },
          {
            value: "/queue",
            label: "Approval Queue",
            description: "Review and approve YouTube & Instagram uploads",
            icon: <Send className="h-4 w-4" aria-hidden="true" />,
            keywords: ["publish", "shorts", "reels"],
          },
          {
            value: "/automations",
            label: "Automations",
            description: "Channel watch rules and scheduled publishing",
            icon: <Zap className="h-4 w-4" aria-hidden="true" />,
            keywords: ["rules", "schedule", "auto"],
          },
          {
            value: "/settings",
            label: "Settings",
            description: "Connected accounts, theme, and account info",
            icon: <Settings className="h-4 w-4" aria-hidden="true" />,
            keywords: ["oauth", "theme", "account"],
          },
        ],
      },
      {
        value: "jobs",
        label: "Jobs",
        icon: <Film className="h-4 w-4" aria-hidden="true" />,
        search: async (query) => {
          const { jobs } = await listJobs({
            search: query.trim() || undefined,
            limit: 6,
          });
          return jobs.map((job) => ({
            value: `/jobs/${job.id}`,
            label: job.source_meta?.title ?? job.source_url,
            description: `${job.status} · ${job.clip_count ?? 0} clips`,
            icon: <Film className="h-4 w-4" aria-hidden="true" />,
            keywords: [job.status, job.source_meta?.channel ?? ""].filter(Boolean),
          }));
        },
      },
      {
        value: "actions",
        label: "Preferences",
        icon: <Sliders className="h-4 w-4" aria-hidden="true" />,
        items: [
          {
            value: "toggle-theme",
            label: theme === "dark" ? "Switch to light theme" : "Switch to dark theme",
            description: "Toggle ClipForge color mode",
            icon:
              theme === "dark" ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              ),
          },
          {
            value: "toggle-tempo",
            label:
              tempo === "quick"
                ? "Glass motion: switch to default physics"
                : "Glass motion: switch to quick (250ms)",
            description: "Adjust interactive spring & popup timing",
            icon: <Sparkles className="h-4 w-4" aria-hidden="true" />,
          },
        ],
      },
    ],
    [tempo, theme],
  );

  return (
    <GlassDialog open={commandPaletteOpen} onOpenChange={setCommandPaletteOpen}>
      <GlassDialogContent className="max-w-lg! p-4!">
        <GlassDialogTitle className="sr-only">Command palette</GlassDialogTitle>
        <GlassDialogDescription className="sr-only">
          Search ClipForge pages, recent jobs, and workspace preferences.
        </GlassDialogDescription>

        <div className="space-y-2.5">
          <GlassSearch
            arrive
            tempo="quick"
            layersAfter={700}
            label="Search ClipForge"
            placeholder="Jump to page, job, or preference…"
            layers={layers}
            className="w-full!"
            empty="No matching pages, jobs, or actions."
            onAction={(item, layer) => {
              setCommandPaletteOpen(false);
              if (layer.value === "actions") {
                if (item.value === "toggle-theme") {
                  toggleTheme();
                } else if (item.value === "toggle-tempo") {
                  setGlassTempo(tempo === "quick" ? "default" : "quick");
                }
                return;
              }
              const go = () => void navigate(item.value);
              const swept = sweepPage({
                at: { x: window.innerWidth / 2, y: window.innerHeight / 3 },
                tune: { gather: 120, run: 550 },
                work: Promise.resolve(),
                change: go,
              });
              if (!swept) go();
            }}
          />
          <p className="px-1 text-[11px] text-muted-foreground flex items-center justify-between">
            <span>Wait briefly for layer droplets or type to filter all layers</span>
            <kbd className="rounded border border-border-subtle px-1.5 py-0.5 font-mono text-[10px]">
              Esc
            </kbd>
          </p>
        </div>
      </GlassDialogContent>
    </GlassDialog>
  );
}
