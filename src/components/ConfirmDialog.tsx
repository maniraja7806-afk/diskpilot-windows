import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle, X } from "lucide-react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  details?: string[];
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  details,
  confirmLabel = "Confirm",
  danger = true,
  onConfirm,
  onCancel,
}) => {
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            className="w-full max-w-lg rounded-2xl border border-border-strong bg-bg-card p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                    danger ? "bg-rose-500/15 text-rose-400" : "bg-accent/15 text-accent"
                  }`}
                >
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-text-primary">{title}</h3>
                  <p className="text-xs text-text-secondary mt-0.5">Explicit confirmation required</p>
                </div>
              </div>
              <button
                onClick={onCancel}
                className="rounded-lg p-1.5 text-text-muted hover:bg-bg-elevated hover:text-text-primary transition-colors"
                aria-label="Close dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-4 text-sm text-text-secondary leading-relaxed">{description}</p>

            {details && details.length > 0 && (
              <div className="mt-3 max-h-44 overflow-y-auto rounded-xl border border-border-subtle bg-bg-primary/60 p-3 font-mono text-xs text-text-secondary space-y-1 selectable">
                {details.slice(0, 40).map((item, idx) => (
                  <div key={idx} className="truncate">
                    {item}
                  </div>
                ))}
                {details.length > 40 && (
                  <div className="text-text-muted italic">
                    ...and {details.length - 40} more items
                  </div>
                )}
              </div>
            )}

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                onClick={onCancel}
                className="rounded-xl border border-border-strong px-4 py-2 text-xs font-medium text-text-primary hover:bg-bg-elevated transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={onConfirm}
                className={`rounded-xl px-4 py-2 text-xs font-semibold text-white transition-colors ${
                  danger
                    ? "bg-rose-600 hover:bg-rose-500"
                    : "bg-accent hover:bg-accent-hover"
                }`}
              >
                {confirmLabel}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
