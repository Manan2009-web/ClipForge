import { create } from "zustand";

type Theme = "dark" | "light";

function getInitialTheme(): Theme {
  if (typeof window === "undefined") return "dark";
  const stored = window.localStorage.getItem("clipforge-theme");
  return stored === "light" ? "light" : "dark";
}

function applyThemeClass(theme: Theme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  if (theme === "light") {
    root.classList.remove("dark");
    root.classList.add("light");
  } else {
    root.classList.remove("light");
    root.classList.add("dark");
  }
}

interface UiState {
  theme: Theme;
  commandPaletteOpen: boolean;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
}

const initialTheme = getInitialTheme();
applyThemeClass(initialTheme);

export const useUiStore = create<UiState>((set, get) => ({
  theme: initialTheme,
  commandPaletteOpen: false,

  setTheme: (theme) => {
    window.localStorage.setItem("clipforge-theme", theme);
    applyThemeClass(theme);
    set({ theme });
  },

  toggleTheme: () => {
    const next: Theme = get().theme === "dark" ? "light" : "dark";
    get().setTheme(next);
  },

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
}));
