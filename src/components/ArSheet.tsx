import { useEffect, useMemo, useRef, useState } from 'react';
import type { Product } from '../lib/types';
import { arFileUrl, sceneViewerIntent, type ArWay } from '../lib/ar';
import { arCardUrl, hasFrame, renderArCard, uploadArCard, type ArFrame } from '../lib/arCard';
import { canFloat } from '../lib/floatFrame';
import { canFrame } from '../lib/pictureFrame';
import { listRooms, roomsSupported, type RoomSummary } from '../lib/rooms';
import { shopLink } from '../lib/shopLink';
import { track } from '../lib/track';
import { ArMark } from './ArMark';
import { CartWindow } from './CartWindow';
import { FrameChooser } from './FrameChooser';
import { FramingChooser } from './FramingChooser';

interface Props {
  product: Product;
  aspect: number;
  way: ArWay;
  server: string;
  /** Frame already chosen for this piece in their photo, if any. */
  initial?: ArFrame;
  from: string;
  onClose: () => void;
  /** Put the piece, with the frame chosen here, in one of their saved rooms. */
  onSavedRoom: (roomId: string, f: ArFrame) => void;
  /** Start a new room with the piece waiting to go in. */
  onNewRoom: (f: ArFrame) => void;
}

/**
 * Before the phone's AR view: pick a frame for a wall piece (drawn into the AR card).
 * After it: add the piece to the cart, a saved room or a new room.
 */
export function ArSheet({ product: p, aspect, way, server, initial, from, onClose, onSavedRoom, onNewRoom }: Props) {
  const [f, setF] = useState<ArFrame>(initial ?? {});
  const [viewed, setViewed] = useState(false);
  const [card, setCard] = useState<{ key: string; id: string; preview: string } | { key: string; failed: true } | null>(null);
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null);
  const [pick, setPick] = useState(false);
  const floatOk = canFloat(p, aspect);
  const frameOk = canFrame(p);
  const framed = hasFrame(p, f, aspect);
  const key = JSON.stringify([f.frame && floatOk ? [f.frame, f.float] : null, f.framing && frameOk ? f.framing : null]);
  const keyNow = useRef(key);
  keyNow.current = key;

  // A framed piece is drawn here, then kept by the photo tool for the AR view to open.
  useEffect(() => {
    if (!framed) return;
    let gone = false;
    const t = setTimeout(async () => {
      try {
        const c = await renderArCard(p, f, aspect);
        const id = await uploadArCard(server, c);
        if (gone || keyNow.current !== key) return;
        setCard((old) => {
          if (old && 'preview' in old) URL.revokeObjectURL(old.preview);
          return { key, id, preview: URL.createObjectURL(c.blob) };
        });
      } catch {
        if (!gone) setCard({ key, failed: true });
      }
    }, 350);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [key, framed]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => {
    if (card && 'preview' in card) URL.revokeObjectURL(card.preview);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (roomsSupported()) listRooms().then(setRooms, () => setRooms([]));
  }, []);

  const ready = card && card.key === key && 'id' in card ? card : null;
  const failed = framed && card && card.key === key && 'failed' in card;
  const href = useMemo(() => {
    if (framed) {
      if (!ready) return null;
      return way === 'quicklook' ? arCardUrl(server, ready.id, 'usdz') : sceneViewerIntent(arCardUrl(server, ready.id, 'glb'), p);
    }
    return way === 'quicklook' ? arFileUrl(server, 'usdz', p, aspect) : sceneViewerIntent(arFileUrl(server, 'glb', p, aspect), p);
  }, [framed, ready, way, server, p, aspect]);

  const opened = () => {
    track('ar_open', p.id, { way, from, framed });
    // They come back here from the AR view: then offer the next step.
    setTimeout(() => setViewed(true), 600);
  };

  const wall = p.kind === 'wall';
  return (
    <CartWindow onClose={onClose} title={viewed ? `Like ${p.name}?` : 'See it in your room'}>
      <div className="ar-sheet">
        {!viewed && (
          <>
            <p className="note">
              {wall ? 'It shows at its true size on your wall. Point your phone at the wall, then tap to hang it.' : 'It shows at its true size. Point your phone at the floor or a table, then tap to place it.'}
            </p>
            {wall && floatOk && <FrameChooser product={p} aspect={aspect} wood={f.frame} float={f.float} onChange={(w, fl) => setF({ frame: w, float: fl })} />}
            {wall && frameOk && !floatOk && <FramingChooser product={p} aspect={aspect} framing={f.framing} onChange={(x) => setF({ framing: x })} />}
            {framed && (
              <div className="ar-preview">
                {ready ? <img src={ready.preview} alt={`${p.name} framed`} /> : failed ? null : <span className="note small">Drawing the frame…</span>}
              </div>
            )}
            {failed && <p className="note small">The frame couldn't be added just now. You can still see the piece without it.</p>}
          </>
        )}
        <div className="row wrapgap ar-actions">
          {href ? (
            <a className={`btn ${viewed ? '' : 'primary'} ar-go`} href={href} rel="ar" onClick={opened}>
              {/* AR Quick Look opens only from a link marked rel="ar" that holds an image. */}
              <img src={ready?.preview ?? p.thumb ?? p.cutout} alt="" width={1} height={1} className="ar-img" />
              <ArMark /> {viewed ? 'See it again' : framed ? 'View framed in my room' : 'View in my room'}
            </a>
          ) : (
            <button className="btn primary ar-go" disabled>
              <ArMark /> Getting it ready…
            </button>
          )}
          {failed && (
            <button className="btn" onClick={() => setF({})}>
              View without a frame
            </button>
          )}
        </div>

        <div className={`ar-next${viewed ? ' on' : ''}`}>
          {viewed && <p className="note">Add it to your cart, or try it in a photo of your room with your other pieces.</p>}
          <div className="ar-next-btns">
            <a className={`btn ${viewed ? 'primary' : ''}`} href={shopLink(p.url, 'ar')} target="_blank" rel="noopener" onClick={() => track('shop_clicked', p.id, { from: 'ar' })}>
              Add to cart{p.price ? ` · ${p.price}` : ''}
            </a>
            {rooms && rooms.length > 0 && (
              <button className="btn" aria-expanded={pick} onClick={() => setPick((x) => !x)}>
                Add to a saved room
              </button>
            )}
            <button className="btn" onClick={() => { track('piece_added', p.id, { from: 'ar new room' }); onNewRoom(framed ? f : {}); }}>
              Start a new room
            </button>
          </div>
          {pick && rooms && (
            <ul className="ar-rooms">
              {rooms.map((r) => (
                <li key={r.id}>
                  <button className="link tight left" onClick={() => { track('piece_added', p.id, { from: 'ar saved room' }); onSavedRoom(r.id, framed ? f : {}); }}>
                    {r.name || 'My room'}
                  </button>
                  <span className="note small">{r.pieces} {r.pieces === 1 ? 'piece' : 'pieces'}</span>
                </li>
              ))}
            </ul>
          )}
          {f.frame && floatOk && <p className="note small">The frame you picked comes with it. You can request the frame from your cart.</p>}
        </div>
      </div>
    </CartWindow>
  );
}
