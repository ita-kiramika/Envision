import { useEffect, useRef, type ReactNode } from 'react';

/** A shopping bag, for the cart button and bar. */
export function CartIcon() {
  return (
    <svg className="cart-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M5 8h14l-1 12H6z" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </svg>
  );
}

/** The pieces in the photo, their prices and Shop links, in a window over the page. */
export function CartWindow({ onClose, children, title = 'Your pieces' }: { onClose: () => void; children: ReactNode; title?: string }) {
  const card = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', k);
    card.current?.focus();
    return () => window.removeEventListener('keydown', k);
  }, []);
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="cart-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card cart-window" ref={card} tabIndex={-1}>
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2 id="cart-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}
