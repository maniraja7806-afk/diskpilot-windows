import { useEffect } from "react";
import { useAppStore } from "../stores/useAppStore";

export function useKeyboardShortcuts(searchInputRef: React.RefObject<HTMLInputElement>) {
  const triggerRefresh = useAppStore((s) => s.triggerRefresh);
  const navigate = useAppStore((s) => s.navigate);
  const navigateBack = useAppStore((s) => s.navigateBack);
  const navigateForward = useAppStore((s) => s.navigateForward);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      // Ctrl + R or F5: Refresh active view
      if ((e.ctrlKey && e.key.toLowerCase() === "r") || e.key === "F5") {
        e.preventDefault();
        triggerRefresh();
        return;
      }

      // Ctrl + F: Focus search bar
      if (e.ctrlKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      // Ctrl + Shift + S: Storage Analyzer scan view
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        navigate("storage-analyzer");
        window.dispatchEvent(new CustomEvent("diskpilot:shortcut-scan"));
        return;
      }

      // Ctrl + S or Ctrl + E: Save / Export report
      if (e.ctrlKey && !e.shiftKey && (e.key.toLowerCase() === "s" || e.key.toLowerCase() === "e")) {
        e.preventDefault();
        navigate("reports");
        return;
      }

      // Alt + Left / Alt + Right: Back / Forward
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        navigateBack();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        navigateForward();
        return;
      }

      // Delete key (outside text inputs): trigger contextual delete event
      if (!isInput && e.key === "Delete") {
        window.dispatchEvent(new CustomEvent("diskpilot:shortcut-delete"));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [triggerRefresh, navigate, navigateBack, navigateForward, searchInputRef]);
}
