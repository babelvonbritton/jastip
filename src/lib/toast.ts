// Tiny toast bus: any component calls toast(message) and the
// ToastHost renders it. Same role as the old Utils.toast.

// Toast messages are plain strings; the host renders them in an
// aria-live region so screen readers announce them.
export function toast(message: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<string>("jastip:toast", { detail: message }));
}
