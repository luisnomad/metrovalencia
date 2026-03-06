import { create } from "zustand";

export type ToastItem = {
  id: string;
  message: string;
  tone: "error" | "info";
};

type ToastState = {
  toasts: ToastItem[];
  enqueueToast: (toast: ToastItem) => void;
  dismissToast: (id: string) => void;
};

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  enqueueToast: (toast) => set((state) => {
    const existing = state.toasts.find((item) => item.id === toast.id);
    if (existing && existing.message === toast.message && existing.tone === toast.tone) {
      return state;
    }

    return {
      toasts: [...state.toasts.filter((item) => item.id !== toast.id), toast].slice(-4),
    };
  }),
  dismissToast: (id) => set((state) => ({
    toasts: state.toasts.filter((toast) => toast.id !== id),
  })),
}));
