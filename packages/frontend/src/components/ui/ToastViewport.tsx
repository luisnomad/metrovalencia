import { useEffect } from "react";
import { useToastStore } from "../../stores/toast-store";

const TOAST_DURATION_MS = 5000;

export function ToastViewport() {
  const toasts = useToastStore((state) => state.toasts);
  const dismissToast = useToastStore((state) => state.dismissToast);

  useEffect(() => {
    const timers = toasts.map((toast) => window.setTimeout(() => {
      dismissToast(toast.id);
    }, TOAST_DURATION_MS));

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [dismissToast, toasts]);

  if (toasts.length === 0) return null;

  return (
    <div className="toast-viewport" aria-live="polite" aria-atomic="true">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast-item is-${toast.tone}`}>
          <span>{toast.message}</span>
          <button type="button" className="toast-dismiss" onClick={() => dismissToast(toast.id)} aria-label="Dismiss notification">
            Close
          </button>
        </div>
      ))}
    </div>
  );
}
