import { create } from "zustand";
import { signOut as firebaseSignOut, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";

interface AuthState {
  user: User | null;
  loading: boolean;
  initialized: boolean;
  setUser: (user: User | null) => void;
  signOut: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  loading: true,
  initialized: false,

  setUser: (user) => {
    set({ user, loading: false, initialized: true });
  },

  signOut: async () => {
    await firebaseSignOut(auth);
    set({ user: null });
  },
}));
