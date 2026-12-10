import { NavLink, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  History,
  Send,
  Zap,
  Settings,
  LogOut,
  Scissors,
  Command,
  Moon,
  Sun,
  SlidersHorizontal,
} from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import {
  GlassDropdownMenu,
  GlassDropdownMenuContent,
  GlassDropdownMenuItem,
  GlassDropdownMenuSeparator,
  GlassDropdownMenuTrigger,
} from "@/components/liquid-glass/glass-dropdown-menu";
import {
  GlassMenu,
  GlassMenuCheckboxItem,
  GlassMenuContent,
  GlassMenuGroup,
  GlassMenuItem,
  GlassMenuLabel,
  GlassMenuRadioGroup,
  GlassMenuRadioItem,
  GlassMenuSeparator,
  GlassMenuShortcut,
  GlassMenuSub,
  GlassMenuSubContent,
  GlassMenuSubTrigger,
  GlassMenuTrigger,
} from "@/components/liquid-glass/glass-menu";
import { setGlassTempo, useGlassTempo, type GlassTempo } from "@/components/liquid-glass";
import { CommandPalette } from "@/components/CommandPalette";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, shortcut: "⌘D" },
  { to: "/history", label: "History", icon: History, shortcut: "⌘H" },
  { to: "/queue", label: "Queue", icon: Send, shortcut: "⌘Q" },
  { to: "/automations", label: "Automations", icon: Zap, shortcut: "⌘A" },
  { to: "/settings", label: "Settings", icon: Settings, shortcut: "⌘S" },
];

function NavItem({
  to,
  label,
  icon: Icon,
  mobile = false,
}: {
  to: string;
  label: string;
  icon: React.ElementType;
  mobile?: boolean;
}) {
  return (
    <NavLink
      to={to}
      className={({ isActive }: { isActive: boolean }) =>
        cn(
          "group flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150",
          mobile
            ? "flex-col gap-0.5 px-1 py-2 text-2xs rounded-none flex-1 justify-center"
            : "",
          isActive
            ? "bg-accent-subtle text-accent"
            : "text-muted-foreground hover:text-foreground hover:bg-surface-raised",
        )
      }
      aria-label={label}
    >
      <Icon className="h-4 w-4 shrink-0 transition-colors duration-150" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </NavLink>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useAuthStore();
  const { theme, setTheme, toggleTheme, setCommandPaletteOpen } = useUiStore();
  const tempo = useGlassTempo();
  const navigate = useNavigate();

  const initials = user?.email?.slice(0, 2).toUpperCase() ?? "CF";
  const displayName = user?.displayName ?? undefined;

  async function handleSignOut() {
    await signOut();
    void navigate("/login");
  }

  return (
    <div className="flex h-screen bg-background text-foreground overflow-hidden">
      <CommandPalette />

      {/* ── Desktop Sidebar ──────────────────────────────────────────── */}
      <aside className="hidden md:flex flex-col w-60 shrink-0 border-r border-border-subtle bg-surface">
        {/* Logo + Command Palette + Quick Menu */}
        <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-border-subtle">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent">
              <Scissors className="h-3.5 w-3.5 text-accent-foreground" aria-hidden="true" />
            </div>
            <span className="text-sm font-semibold tracking-tight truncate">ClipForge</span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <GlassButton
              size="sm"
              onClick={() => setCommandPaletteOpen(true)}
              title="Command palette (Ctrl+K)"
              aria-label="Open command palette"
              className="h-7! px-2! rounded-lg! text-2xs!"
            >
              <Command className="h-2.5 w-2.5" aria-hidden="true" />
              <span>K</span>
            </GlassButton>

            <GlassMenu tempo="quick">
              <GlassMenuTrigger
                aria-label="Workspace menu"
                className="h-7! w-7! px-0! rounded-lg! [&_svg]:size-3.5!"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              </GlassMenuTrigger>
              <GlassMenuContent side="bottom" align="start" className="w-60">
                <GlassMenuGroup>
                  <GlassMenuLabel>Appearance &amp; motion</GlassMenuLabel>
                  <GlassMenuCheckboxItem
                    value="light-theme"
                    checked={theme === "light"}
                    onCheckedChange={(checked) => setTheme(checked ? "light" : "dark")}
                  >
                    Light theme
                  </GlassMenuCheckboxItem>
                </GlassMenuGroup>

                <GlassMenuSeparator />

                <GlassMenuGroup>
                  <GlassMenuLabel>Glass tempo</GlassMenuLabel>
                  <GlassMenuRadioGroup
                    value={tempo}
                    onValueChange={(next) => setGlassTempo(next as GlassTempo)}
                  >
                    <GlassMenuRadioItem value="default">Default physics</GlassMenuRadioItem>
                    <GlassMenuRadioItem value="quick">Quick (250ms)</GlassMenuRadioItem>
                  </GlassMenuRadioGroup>
                </GlassMenuGroup>

                <GlassMenuSeparator />

                <GlassMenuSub>
                  <GlassMenuSubTrigger>Quick jump</GlassMenuSubTrigger>
                  <GlassMenuSubContent>
                    {NAV_ITEMS.map((item) => {
                      const ItemIcon = item.icon;
                      return (
                        <GlassMenuItem
                          key={item.to}
                          onSelect={() => void navigate(item.to)}
                        >
                          <ItemIcon className="h-4 w-4" aria-hidden="true" />
                          <span>{item.label}</span>
                          <GlassMenuShortcut>{item.shortcut}</GlassMenuShortcut>
                        </GlassMenuItem>
                      );
                    })}
                  </GlassMenuSubContent>
                </GlassMenuSub>
              </GlassMenuContent>
            </GlassMenu>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 px-2 py-3 space-y-0.5" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => (
            <NavItem key={item.to} {...item} />
          ))}
        </nav>

        {/* User menu */}
        <div className="p-2.5 border-t border-border-subtle">
          <GlassDropdownMenu from="bottom" tempo="quick">
            <GlassDropdownMenuTrigger className="w-full! h-10! px-2.5! rounded-xl! justify-start! gap-2.5!">
              <Avatar className="h-6 w-6 shrink-0">
                <AvatarImage src={user?.photoURL ?? undefined} />
                <AvatarFallback className="text-2xs">{initials}</AvatarFallback>
              </Avatar>
              <span className="flex-1 text-left truncate text-xs font-medium">
                {displayName ?? user?.email ?? "Account"}
              </span>
            </GlassDropdownMenuTrigger>
            <GlassDropdownMenuContent side="top" align="start" className="w-52">
              <GlassDropdownMenuItem onSelect={() => void navigate("/settings")}>
                <Settings className="h-4 w-4" aria-hidden="true" />
                Account settings
              </GlassDropdownMenuItem>
              <GlassDropdownMenuItem onSelect={toggleTheme}>
                {theme === "dark" ? (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                )}
                {theme === "dark" ? "Light theme" : "Dark theme"}
              </GlassDropdownMenuItem>
              <GlassDropdownMenuSeparator />
              <GlassDropdownMenuItem destructive onSelect={() => void handleSignOut()}>
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </GlassDropdownMenuItem>
            </GlassDropdownMenuContent>
          </GlassDropdownMenu>
        </div>
      </aside>

      {/* ── Main content ─────────────────────────────────────────────── */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <div className="flex-1 overflow-y-auto pb-16 md:pb-0">{children}</div>
      </main>

      {/* ── Mobile Bottom Tab Bar ─────────────────────────────────────── */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 flex border-t border-border-subtle bg-surface z-40"
        aria-label="Mobile navigation"
      >
        {NAV_ITEMS.map((item) => (
          <NavItem key={item.to} {...item} mobile />
        ))}
      </nav>
    </div>
  );
}
