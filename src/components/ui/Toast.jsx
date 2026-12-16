import { createContext, useCallback, useContext, useRef, useState } from 'react';
import Icon from './Icon';

const ToastContext = createContext({ toast: () => {} });
// eslint-disable-next-line react-refresh/only-export-components
export const useToast = () => useContext(ToastContext);

const TONE = {
  success: { icon: 'check', color: 'text-ok' },
  error: { icon: 'alert', color: 'text-critical' },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const counter = useRef(0);

  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const toast = useCallback((type, message) => {
    counter.current += 1;
    const id = counter.current;
    setToasts((list) => [...list, { id, type, message }]);
    // Errors stay until dismissed: they usually need to be read twice.
    if (type !== 'error') setTimeout(() => dismiss(id), 5000);
  }, [dismiss]);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 flex flex-col gap-2 sm:w-96" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="panel toast !bg-surface flex items-start gap-3 pl-4 pr-2 py-2">
            <Icon name={TONE[t.type].icon} className={`w-5 h-5 mt-1.5 ${TONE[t.type].color}`} />
            <p className="flex-1 py-1 break-words min-w-0">{t.message}</p>
            <button type="button" onClick={() => dismiss(t.id)} className="btn btn-quiet btn-sm" aria-label="Dismiss message">
              <Icon name="cross" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
