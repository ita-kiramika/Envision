import { useEffect, useRef, useState } from 'react';

/** Images in these spots open big when clicked, so cutouts can be checked closely. */
export const ZOOMABLE = '.thumb img, .tray li > img, .fixpic img';

/** Wix thumbnails ask for a small size; ask for the full picture instead. */
export function fullSize(src: string) {
  return src.replace(/\/v1\/fit\/[^/]+\/file\.\w+$/, '');
}

type Bg = 'check' | 'white' | 'dark';

/** Click any zoomable image inside the admin to see it large. */
export function useLightbox() {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    const open = (img: HTMLImageElement) => setSrc(fullSize(img.currentSrc || img.src));
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLImageElement && t.matches(ZOOMABLE)) open(t);
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if ((e.key === 'Enter' || e.key === ' ') && t instanceof HTMLImageElement && t.matches(ZOOMABLE)) {
        e.preventDefault();
        open(t);
      }
    };
    // Let keyboard users reach the thumbnails too.
    const mark = () =>
      document.querySelectorAll<HTMLImageElement>(ZOOMABLE).forEach((img) => {
        if (!img.hasAttribute('tabindex')) {
          img.tabIndex = 0;
          img.setAttribute('role', 'button');
          img.setAttribute('aria-label', 'Show this picture larger');
        }
      });
    mark();
    const obs = new MutationObserver(mark);
    obs.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      obs.disconnect();
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  return { src, close: () => setSrc(null) };
}

export function Lightbox({ src, onClose }: { src: string; onClose: () => void }) {
  const [bg, setBg] = useState<Bg>('check');
  const [zoom, setZoom] = useState<'fit' | 1 | 2>('fit');
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, [onClose]);

  const style = zoom === 'fit' || !size ? undefined : { width: size.w * zoom, height: size.h * zoom, maxWidth: 'none', maxHeight: 'none' };

  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label="Picture, shown large" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lb-bar">
        <div className="seg3" role="group" aria-label="Size">
          <button aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}>Fit</button>
          <button aria-pressed={zoom === 1} onClick={() => setZoom(1)}>Actual size</button>
          <button aria-pressed={zoom === 2} onClick={() => setZoom(2)}>2x</button>
        </div>
        <div className="seg3" role="group" aria-label="Background">
          <button aria-pressed={bg === 'check'} onClick={() => setBg('check')}>Checkered</button>
          <button aria-pressed={bg === 'white'} onClick={() => setBg('white')}>White</button>
          <button aria-pressed={bg === 'dark'} onClick={() => setBg('dark')}>Dark</button>
        </div>
        {size && <span className="lb-size">{size.w} x {size.h} px</span>}
        <button ref={closeRef} className="btn small" onClick={onClose}>Close</button>
      </div>
      <div className={`lb-stage lb-${bg}${zoom === 'fit' ? ' lb-fit' : ''}`}>
        <img src={src} alt="Picture, shown large" style={style} onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
      </div>
      <p className="lb-hint">The checkered background shows where the cutout is see-through. Press Esc or click outside to close.</p>
    </div>
  );
}
