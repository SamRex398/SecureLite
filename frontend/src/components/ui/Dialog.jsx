import { useEffect, useId, useRef } from 'react';
import Icon from './Icon';

/** Modal built on <dialog>, which provides the focus trap, Escape to close and focus return. */
export default function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const node = ref.current;
    if (!node.open) node.showModal();
    return () => node.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-accent/40 bg-surface text-ink p-0 shadow-2xl"
    >
      <div className="flex items-start gap-3 px-5 pt-4">
        <h2 id={titleId} className="text-lg font-bold flex-1">{title}</h2>
        <button type="button" onClick={onClose} className="btn btn-quiet btn-sm -mr-2" aria-label="Close">
          <Icon name="cross" />
        </button>
      </div>
      <div className="px-5 pb-5 pt-2">{children}</div>
    </dialog>
  );
}

export function ConfirmDialog({ title, body, confirmLabel, cancelLabel = 'Go back', danger = false, busy = false, onConfirm, onClose, children }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onConfirm(); }} className="space-y-4">
        <p className="text-muted">{body}</p>
        {children}
        <div className="flex justify-end gap-2 flex-wrap">
          <button type="button" className="btn btn-secondary" onClick={onClose}>{cancelLabel}</button>
          <button type="submit" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>{confirmLabel}</button>
        </div>
      </form>
    </Dialog>
  );
}
