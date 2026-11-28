import { useEffect, useRef } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import './components.css';

export function Sheet({ open, onOpenChange, title, initialFocus, children }) {
  const viewportRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const viewport = window.visualViewport;
    if (!viewport) return undefined;

    const sync = () => {
      const covered = window.innerHeight - viewport.height - viewport.offsetTop;
      const inset = Math.max(0, covered);
      viewportRef.current?.style.setProperty('--sheet-keyboard', `${inset}px`);
    };

    sync();
    viewport.addEventListener('resize', sync);
    viewport.addEventListener('scroll', sync);
    return () => {
      viewport.removeEventListener('resize', sync);
      viewport.removeEventListener('scroll', sync);
      viewportRef.current?.style.removeProperty('--sheet-keyboard');
    };
  }, [open]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="sheet-backdrop" />
        <Dialog.Viewport ref={viewportRef} className="sheet-viewport">
          <Dialog.Popup className="sheet-popup" initialFocus={initialFocus}>
            <div className="sheet-handle" aria-hidden="true" />
            {title ? <Dialog.Title className="sheet-title">{title}</Dialog.Title> : null}
            {children}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function SheetClose({ className = '', ...props }) {
  const classes = ['ds-button', 'ds-button-ghost', className].filter(Boolean).join(' ');
  return <Dialog.Close className={classes} {...props} />;
}
