import { useEffect, useState } from 'react';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';

// Arabic keyboards give two forms of some letters; compare the typed word loosely.
const normalize = (text) => String(text || '').trim().replace(/ى/g, 'ي').replace(/[أإآ]/g, 'ا');

/**
 * Confirmation for anything that changes results, as a Liquid Glass alert (GlassDialog, "rise"):
 * a press outside does not close it, focus starts on Cancel, Escape cancels. Optionally asks for a
 * typed word. The confirming button submits the form and the page closes the dialog when the work
 * is done; while it runs (busy) the dialog cannot be closed.
 */
export function ConfirmDialog({ open, title, children, confirmLabel, requireText, tone = 'danger', busy, onConfirm, onCancel }) {
  const [typed, setTyped] = useState('');
  useEffect(() => {
    if (open) setTyped('');
  }, [open]);

  const ready = !requireText || normalize(typed) === normalize(requireText);
  return (
    <GlassDialog
      alert
      open={!!open}
      onOpenChange={(next, details) => {
        if (next) return;
        if (busy) {
          details.cancel();
          return;
        }
        onCancel();
      }}
    >
      <GlassDialogContent className="confirm-pane">
        <GlassDialogTitle>{title}</GlassDialogTitle>
        <GlassDialogDescription render={<div />} className="confirm-pane__body">
          {children}
        </GlassDialogDescription>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && !busy) onConfirm();
          }}
        >
          {requireText && (
            <label className="field">
              <span className="field__label">اكتب «{requireText}» للتأكيد</span>
              <input
                className="-mx-2 h-12 rounded-full bg-current/8 px-5 outline-none placeholder:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#134a9c]"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          )}
          <GlassDialogFooter>
            <GlassDialogClose disabled={busy}>إلغاء</GlassDialogClose>
            <GlassDialogClose
              type="submit"
              variant="solid"
              className={tone === 'danger' ? 'bg-[#dc2626]! group-data-[glass-tone=dark]/glass:bg-[#dc2626]!' : 'bg-[#134a9c]! group-data-[glass-tone=dark]/glass:bg-[#134a9c]!'}
              disabled={!ready || busy}
            >
              {busy ? 'جارٍ التنفيذ…' : confirmLabel}
            </GlassDialogClose>
          </GlassDialogFooter>
        </form>
      </GlassDialogContent>
    </GlassDialog>
  );
}
