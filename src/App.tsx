import { CONSULT_EVENT } from './components/ConsultTip';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SHIPPING_NOTE } from './lib/shipping';
import { EnvisionMark } from './components/KiramikaMark';
import { Splash } from './components/Splash';
import type { Calibration, Placed, Product, RoomPhoto } from './lib/types';
import { Stage } from './components/Stage';
import { Uploader } from './components/Uploader';
import { TouchUp, type Area } from './components/TouchUp';
import { RoomPrep, type SceneState } from './components/RoomPrep';
import { CalibratePanel, ESTIMATE_NOTE } from './components/CalibratePanel';
import { HowItWorks } from './components/HowItWorks';
import { ProductTray } from './components/ProductTray';
import { ConsultForm } from './components/ConsultForm';
import { FrameRequestForm, FRAME_LEAD_TIME } from './components/FrameRequestForm';
import { ThamesCredit } from './components/FrameChooser';
import { fetchMyRequests, MY_REQUESTS_EVENT, type ConsultRoom, type FrameLine, type MyRequest } from './lib/api';
import { YourRequests } from './components/YourRequests';
import { consultIdFromUrl, loadConsultToArrange, saveCurated, type ArrangeConsult } from './lib/adminConsult';
import { ProductDetails } from './components/ProductDetails';
import { FrameCloseup } from './components/FrameCloseup';
import { SavedRooms } from './components/SavedRooms';
import { AccountCard } from './components/AccountCard';
import { HeaderAccount } from './components/HeaderAccount';
import { useAccount } from './lib/account';
import { SampleRooms } from './components/SampleRooms';
import { sampleToPhoto, ROOM_TYPES, type SampleRoom } from './lib/sampleRooms';
import { guessedInches, ppiForPieceOrGuess, type DepthMap, type SizeGuess } from './lib/depth';
import { drawingInBrowser } from './lib/drawing';
import { loadImage, renderArrangement, saveOrShare } from './lib/exportImage';
import { initialProductIds } from './lib/embed';
import { AI_URL, fetchDepth, fetchSizeGuess, fetchHiddenFilters, fetchProducts, fetchScene, removeMarked, innerAspect, trimCutout, canAddAnother } from './lib/api';
import { composeRoom, removalMask } from './lib/roomDrawing';
import { furnitureSurfaces, guessPpi, mainTop, withRiders, type Furniture, type RoomScene } from './lib/roomScene';
import { arWay } from './lib/ar';
import type { ArFrame } from './lib/arCard';
import { ArSheet } from './components/ArSheet';
import { shopLink } from './lib/shopLink';
import { SavedNudge } from './components/SavedNudge';
import { ContinueOnComputer, REOPEN_KEY } from './components/ContinueOnComputer';
import { CartIcon, CartWindow } from './components/CartWindow';
import { labeled, pieceSizePx, ppiAt } from './lib/scale';
import { boxAt, findSpot, pickSurface, snapToLine, surfaceLines } from './lib/placement';
import { estimateWallAngle, photoGray } from './lib/perspective';
import { getRoom, roomsSupported, saveRoom, saveRoomGuess } from './lib/rooms';
import { setLive, track, trackVisit } from './lib/track';
import { floatLabel, knownFloat, placedFramePrice, woodName, type Wood } from './lib/floatFrame';
import { framingLabel, placedFraming, type Framing } from './lib/pictureFrame';

type Step = 'photo' | 'touchup' | 'scale' | 'room' | 'place';
// Circling and describing a change ('touchup') is optional, so it isn't a numbered step: it opens from a button.
const STEPS: { id: Step; label: string; short: string }[] = [
  { id: 'photo', label: 'Photo', short: 'Photo' },
  { id: 'scale', label: 'Measure', short: 'Measure' },
  { id: 'room', label: 'Your room', short: 'Room' },
  { id: 'place', label: 'Pieces', short: 'Pieces' },
];
const uid = () => Math.random().toString(36).slice(2, 10);
// The Room step (tidy up, clean drawing, furniture) is on for everyone. ?room=old hides it for the
// visit, in case it ever needs switching off quickly.
const ROOM_STEP = (() => {
  try {
    if (new URLSearchParams(location.search).get('room') === 'old') sessionStorage.setItem('envision-room-step', '0');
    return sessionStorage.getItem('envision-room-step') !== '0';
  } catch {
    return true;
  }
})();
// The clean drawing of the photo is switched off for now (it wasn't good enough). ?drawing=on brings
// it back for a visit, for testing.
const DRAWING_ON = (() => {
  try {
    return new URLSearchParams(location.search).get('drawing') === 'on';
  } catch {
    return false;
  }
})();
// Sizes guessed from the photo, so measuring is optional. On for everyone since Dec 18 (Ita's call);
// ?autosize=0 turns it off for the visit, ?autosize=1 back on.
const AUTOSIZE = (() => {
  try {
    const q = new URLSearchParams(location.search).get('autosize');
    if (q === '1' || q === '0') sessionStorage.setItem('envision-autosize', q);
    return sessionStorage.getItem('envision-autosize') !== '0';
  } catch {
    return true;
  }
})();
const roomName = () => `My room, ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;

function parsePrice(s?: string) {
  const n = s ? parseFloat(s.replace(/[^0-9.]/g, '')) : NaN;
  return Number.isFinite(n) ? n : null;
}

export default function App() {
  const [products, setProducts] = useState<Product[]>([]);
  const [hiddenFilters, setHiddenFilters] = useState<string[]>([]);
  const [aspects, setAspects] = useState<Record<string, number>>({});
  const [step, setStep] = useState<Step>('photo');
  const [introKey, setIntroKey] = useState(0);
  // Each step starts at the top of the page, so the new step's heading and choices are in view.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step]);
  const [history, setHistory] = useState<RoomPhoto[]>([]);
  const room = history[history.length - 1] ?? null;
  const [cals, setCals] = useState<Calibration[]>([]);
  const [activeCal, setActiveCal] = useState<number | null>(null);
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [consultOpen, setConsultOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [frameReqOpen, setFrameReqOpen] = useState(false);
  useEffect(() => {
    const open = () => setConsultOpen(true);
    window.addEventListener(CONSULT_EVENT, open);
    return () => window.removeEventListener(CONSULT_EVENT, open);
  }, []);
  const [afterSave, setAfterSave] = useState<{ picture: Blob; how: 'shared' | 'downloaded' } | null>(null);
  const [details, setDetails] = useState<string | null>(null);
  const [arBrowse, setArBrowse] = useState(false);
  // The placed piece shown large to see its frame up close.
  const [closeup, setCloseup] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [areas, setAreas] = useState<Area[]>([]);
  const [roomId, setRoomId] = useState<string | null>(null);
  /** For a sample room: where the first pieces go, since the drawing's furniture is known. */
  const [spots, setSpots] = useState<SampleRoom['spots'] | null>(null);
  const [saved, setSaved] = useState<'idle' | 'saving' | 'saved'>('idle');
  /** Drawing view: the photo shown as a flat drawing, same size, so pieces and measurements line up. */
  const [look, setLook] = useState<'photo' | 'drawing'>('photo');
  const [drawing, setDrawing] = useState<{ of: string; photo: RoomPhoto } | null>(null);
  const [drawingErr, setDrawingErr] = useState(false);
  /** What the photo server found in the room: the empty room and an outline for each thing. */
  const [scene, setScene] = useState<{ of: string; data: RoomScene | null; failed?: boolean } | null>(null);
  /** Things taken out of the drawing (by id), and furniture added to it. */
  const [hidden, setHidden] = useState<number[]>([]);
  const [furniture, setFurniture] = useState<Furniture[]>([]);
  /** Things taken out of the photo itself, one entry per change, matching the photo history. */
  const [photoEdits, setPhotoEdits] = useState<{ src: string; ids: number[] }[]>([]);
  const [prepBusy, setPrepBusy] = useState<string | null>(null);
  const [prepErr, setPrepErr] = useState<string | null>(null);
  const [composed, setComposed] = useState<{ key: string; photo: RoomPhoto } | null>(null);
  const name = useRef(roomName());
  /** The room's name as shown in the name field; name.current is what gets saved. */
  const [nameV, setNameV] = useState(name.current);
  const setName = (n: string) => {
    name.current = n;
    setNameV(n);
  };
  /** Requests sent from this device, with any room Kiramika curated. */
  const [myRequests, setMyRequests] = useState<MyRequest[]>([]);
  const account = useAccount();
  /** Phones and tablets: offer to finish the room on a computer. */
  const touch = useMemo(() => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches, []);
  useEffect(() => {
    const load = () => fetchMyRequests().then(setMyRequests, () => {});
    load();
    window.addEventListener(MY_REQUESTS_EVENT, load);
    return () => window.removeEventListener(MY_REQUESTS_EVENT, load);
  }, []);
  const prepSeen = useRef(false);

  useEffect(() => {
    trackVisit();
    fetchHiddenFilters().then(setHiddenFilters, () => {});
    fetchProducts()
      .then(async (list) => {
        const wanted = initialProductIds();
        setProducts([...list.filter((p) => wanted.includes(p.id)), ...list.filter((p) => !wanted.includes(p.id))]);
        // Some store photos show wall around the piece: trim it so the piece (and any frame) is its true size.
        const trims = list.filter((p) => p.inset);
        if (trims.length) {
          Promise.all(trims.map(async (p) => [p.id, await trimCutout(p.cutout, p.inset!, loadImage)] as const)).then((done) => {
            const m = new Map(done);
            setProducts((prev) => prev.map((p) => (m.has(p.id) ? { ...p, cutout: m.get(p.id)! } : p)));
          });
        }
        // Shapes come with the catalog, so the full cutouts load only for pieces placed in the photo.
        const a: Record<string, number> = {};
        for (const p of list) if (p.aspect) a[p.id] = p.aspect;
        setAspects(a);
        const unknown = list.filter((p) => !p.aspect);
        if (!unknown.length) return;
        await Promise.all(
          unknown.map(async (p) => {
            try {
              const img = await loadImage(p.cutout);
              a[p.id] = innerAspect(img.naturalWidth / img.naturalHeight, p.inset)!;
            } catch {
              /* missing cutout: skip */
            }
          }),
        );
        setAspects({ ...a });
      })
      .catch(() => setLoadErr('We could not load the pieces. Please refresh the page.'));
  }, []);

  // The size estimate, kept with the saved room (set below, once the estimate is known).
  const guessForSave = useRef<SizeGuess | null>(null);
  // Autosave the room on this device as the customer works.
  useEffect(() => {
    if (!room || !roomId || !roomsSupported()) return;
    setSaved('saving');
    const t = setTimeout(() => {
      const first = history[0];
      const found = first && scene?.of === first.src ? scene.data ?? undefined : undefined;
      saveRoom({ id: roomId, name: name.current, room, cals, placed, prep: { look, hidden: photoEdits.length ? [] : hidden, furniture }, scene: found, guess: guessForSave.current ?? undefined })
        .then(() => setSaved('saved'))
        .catch(() => setSaved('idle'));
    }, 700);
    return () => clearTimeout(t);
  }, [room, roomId, cals, placed, look, hidden, furniture, photoEdits.length, scene, nameV]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setLive(room ? step : 'photo', placed.length), [step, room, placed.length]);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const way = useMemo(() => (AI_URL ? arWay() : null), []);
  /** The AR sheet: frame choice before the phone's AR view, then cart / saved room / new room. */
  const [arSheet, setArSheet] = useState<{ id: string; from: string; initial?: ArFrame } | null>(null);
  /** A piece chosen in the AR sheet, waiting for its room's photo. */
  const [queued, setQueued] = useState<{ id: string; f: ArFrame } | null>(null);
  const inRoom = way
    ? (id: string, from = 'piece bar') => {
        if (!byId.get(id)) return;
        const q = placed.find((x) => x.uid === selected && x.productId === id) ?? placed.find((x) => x.productId === id);
        setArSheet({ id, from, initial: q ? { frame: q.frame, float: q.float, framing: q.framing } : undefined });
      }
    : undefined;
  const placedProducts = useMemo(
    () => [...new Set(placed.map((p) => p.productId))].map((id) => byId.get(id)!).filter(Boolean),
    [placed, byId],
  );
  /** Picture frames and mats tried on placed pieces (no price: these are arranged at a consult). */
  const framings = placed
    .map((q) => {
      const pr = byId.get(q.productId);
      const fr = placedFraming(q, pr);
      // The artist's own framed price, where the listing has one (Tatiana's prints): the extra over unframed.
      const extra = pr?.framedPrice != null && pr.priceNum != null && pr.framedPrice > pr.priceNum ? pr.framedPrice - pr.priceNum : null;
      return pr && fr ? { uid: q.uid, productId: pr.id, piece: pr.name, framing: fr, extra } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x != null);
  /** Floating frames on placed pieces, one line each. */
  const frames = placed
    .map((q) => {
      const pr = byId.get(q.productId);
      const price = placedFramePrice(q, pr, aspects[q.productId]);
      return pr && q.frame && price != null ? { uid: q.uid, productId: pr.id, piece: pr.name, wood: q.frame, float: q.float, price } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
  const total = placedProducts.every((p) => parsePrice(p.price) != null)
    ? placedProducts.reduce((s, p) => s + (parsePrice(p.price) ?? 0) * placed.filter((x) => x.productId === p.id).length, 0) +
      frames.reduce((s, f) => s + f.price, 0) +
      framings.reduce((s, f) => s + (f.extra ?? 0), 0)
    : null;
  /** The pieces in the photo with their prices and frames: in the side panel and in the cart window. */
  const cartBody = (from: string) => (
    <>
      <p className="note small estimate-bubble cart-estimate">Sizes in your photo are estimates. Each piece's listed size is exact.</p>
      <ul>
        {placedProducts.map((p) => (
          <li key={p.id}>
            <button className="link tight left" onClick={() => { setDetails(p.id); track('details_opened', p.id, { from }); }}>
              {p.name}
            </button>
            <span className="price">{p.price ?? ''}</span>
            <a className="btn small primary" href={shopLink(p.url, from)} target="_blank" rel="noopener" onClick={() => track('shop_clicked', p.id, { from })}>
              Shop
            </a>
          </li>
        ))}
        {frames.map((f) => (
          <li key={f.uid} className="frame-line">
            <span>
              {woodName(f.wood)} floating frame ({floatLabel(f.float)} float) for {f.piece}
              <span className="frame-maker"><ThamesCredit lead="Made by" /></span>
            </span>
            <span className="price">${f.price}</span>
          </li>
        ))}
      </ul>
      {framings.length > 0 && (
        <ul className="framing-lines">
          {framings.map((f) => (
            <li key={f.uid} className="frame-line">
              {f.extra != null ? (
                <>
                  <span>Framed by the artist for {f.piece}. Choose Framed in the shop.</span>
                  <span className="price">+${f.extra.toLocaleString()}</span>
                </>
              ) : (
                <>
                  <span>{framingLabel(f.framing)} for {f.piece}</span>
                  <span className="price">At consult</span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {frames.length > 0 && (
        <div className="frame-buy">
          <p className="note small">{FRAME_LEAD_TIME}</p>
          <button className="btn primary" onClick={() => { setCartOpen(false); setFrameReqOpen(true); track('frame_request_opened', null, { from }); }}>
            Request frame purchase
          </button>
        </div>
      )}
      {(frames.length > 0 || framings.length > 0) && (
        <p className="note small">
          {framings.some((f) => f.extra == null) ? "We'll recommend a frame and mat at a live consult. " : 'Want to talk the frame through first? '}
          <button className="link tight" onClick={() => { setCartOpen(false); setConsultOpen(true); track('consult_opened', null, { from: 'frame note' }); }}>
            Request a live consult
          </button>{' '}
          and we'll include your frame choice.
        </p>
      )}
      {total != null && (placedProducts.length > 1 || frames.length > 0 || framings.some((f) => f.extra != null)) && (
        <p className="total">
          Together: <b>${total.toLocaleString(undefined, { maximumFractionDigits: 2 })}</b>
        </p>
      )}
      <p className="note small ship-note">{SHIPPING_NOTE}</p>
    </>
  );
  const pieceCount = placed.length;
  const totalWords = total != null ? `$${total.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '';
  /** What the consult request lists: a framed piece says which frame. */
  const consultPieces = placedProducts.map((p) => {
    const choices = [...new Set(frames.filter((f) => f.productId === p.id).map((f) => `${woodName(f.wood).toLowerCase()} with a ${floatLabel(f.float)} float`))];
    const looks = [...new Set(framings.filter((f) => f.productId === p.id && f.extra == null).map((f) => framingLabel(f.framing).toLowerCase()))];
    const artistFramed = framings.some((f) => f.productId === p.id && f.extra != null);
    const notes = [
      ...(artistFramed ? ["framed by the artist"] : []),
      ...(choices.length ? [`in a Thames Workshop floating frame: ${choices.join(' or ')}`] : []),
      ...(looks.length ? [`tried framed: ${looks.join(' or ')}; wants frame recommendations`] : []),
    ];
    return notes.length ? { ...p, name: `${p.name} (${notes.join('; ')})` } : p;
  });

  /** Frame lines for a frame purchase request or a consult. */
  const frameLines: FrameLine[] = frames.map((f) => ({
    label: `${woodName(f.wood)} floating frame by Thames Workshop (${floatLabel(f.float)} float) for ${f.piece}`,
    price: f.price,
  }));
  const framedPieces = placedProducts
    .filter((p) => frames.some((f) => f.productId === p.id))
    .map((p) => ({ ...p, priceNum: parsePrice(p.price) }));

  // The drawing is made from the first photo, so taking things out of the drawing never depends on
  // changes made to the photo itself. A photo whose size changed (rare) stays a photo.
  const base = history[0] ?? null;
  const sameSize = !!base && !!room && base.width === room.width && base.height === room.height;
  useEffect(() => {
    if (!DRAWING_ON || look !== 'drawing' || !base || drawing?.of === base.src) return;
    let live = true;
    setDrawingErr(false);
    drawingInBrowser(base).then(
      (photo) => {
        if (!live) return URL.revokeObjectURL(photo.src);
        setDrawing((old) => {
          if (old) URL.revokeObjectURL(old.photo.src);
          return { of: base.src, photo };
        });
      },
      () => live && (setDrawingErr(true), setLook('photo')),
    );
    return () => {
      live = false;
    };
  }, [look, base, drawing]);
  // Ask the photo server what's in the room as soon as there's a photo, so it's ready by the Room step.
  // One request per photo: the answer is kept by photo, so a later state change can't drop it.
  const sceneAsked = useRef('');
  useEffect(() => {
    if (!base || !AI_URL || spots || name.current.startsWith('Sample ') || sceneAsked.current === base.src) return;
    const src = base.src;
    sceneAsked.current = src;
    setScene({ of: src, data: null });
    fetchScene(base).then(
      (data) => setScene((s) => (s?.of === src ? { of: src, data } : s)),
      () => setScene((s) => (s?.of === src ? { of: src, data: null, failed: true } : s)),
    );
  }, [base, spots]);
  // How far each part of the photo is, so pieces shrink as they move back (own photos only;
  // sample rooms carry their own measured spots). Until it comes back, sizes use the measurement alone.
  const [depth, setDepth] = useState<{ of: string; map: DepthMap } | null>(null);
  useEffect(() => {
    if (!room || spots || name.current.startsWith('Sample ') || depth?.of === room.src) return;
    let live = true;
    const src = room.src;
    fetchDepth(room).then(
      (map) => live && setDepth({ of: src, map }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [room, spots, depth]);
  const depthMap = room && depth?.of === room.src ? depth.map : null;
  // A guess at true size from the photo alone, so people can skip measuring (own photos only).
  const [sizeGuess, setSizeGuess] = useState<{ of: string; g: SizeGuess | null; failed?: boolean } | null>(null);
  useEffect(() => {
    if (!AUTOSIZE || !AI_URL || !room || spots || name.current.startsWith('Sample ') || sizeGuess?.of === room.src) return;
    const src = room.src;
    setSizeGuess({ of: src, g: null });
    fetchSizeGuess(room).then(
      (g) => setSizeGuess((s) => (s?.of === src ? { of: src, g } : s)),
      () => setSizeGuess((s) => (s?.of === src ? { of: src, g: null, failed: true } : s)),
    );
  }, [room, spots, sizeGuess]);
  const guess = room && sizeGuess?.of === room.src ? sizeGuess.g : null;
  const guessFailed = !!room && sizeGuess?.of === room.src && !!sizeGuess.failed;
  guessForSave.current = guess;
  useEffect(() => {
    if (guess && roomId) saveRoomGuess(roomId, guess).catch(() => undefined);
  }, [guess, roomId]);
  // They chose to measure themselves, so the Measure step doesn't skip ahead when the guess lands.
  const [measuring, setMeasuring] = useState(false);
  /** Sizes are known: measured, or guessed from the photo. */
  const sized = labeled(cals).length > 0 || !!guess;
  const isSample = !!spots || name.current.startsWith('Sample ');
  const drawingReady = !!base && drawing?.of === base.src;
  const sceneData = base && scene?.of === base.src ? scene.data : null;
  const sceneState: SceneState = !AI_URL ? 'off' : sceneData ? 'ready' : base && scene?.of === base.src && scene.failed ? 'failed' : 'loading';
  const ppiFor = (x: number, y: number) =>
    ppiForPieceOrGuess(depthMap, x, y, cals, guess) ?? ppiAt(y, labeled(cals)) ?? (room ? guessPpi(sceneData, x, room.width, room.height) : 1);
  const useDrawing = DRAWING_ON && look === 'drawing' && sameSize && !isSample;
  // The drawing with things taken out and furniture added. In the Room step the furniture is drawn
  // live on top instead, so it can be dragged smoothly.
  const withFurniture = step !== 'room';
  const composeKey = useDrawing && drawingReady && sceneState !== 'loading'
    ? JSON.stringify([base!.src, sceneState, hidden, withFurniture ? furniture : 0, withFurniture ? labeled(cals) : 0, !!depthMap])
    : null;
  useEffect(() => {
    if (!composeKey || composed?.key === composeKey || !room) return;
    let live = true;
    const t = setTimeout(() => {
      composeRoom({ room, scene: sceneData, drawn: drawing!.photo, hidden: sceneData ? withRiders(sceneData.objects, hidden) : new Set(hidden), furniture, ppiFor, skipFurniture: !withFurniture }).then(
        (photo) => {
          if (!live) return URL.revokeObjectURL(photo.src);
          setComposed((old) => {
            if (old) setTimeout(() => URL.revokeObjectURL(old.photo.src), 2000);
            return { key: composeKey, photo };
          });
        },
        () => {},
      );
    }, 60);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [composeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = room && useDrawing ? (composed && composed.key === composeKey ? composed.photo : composed?.photo ?? (drawingReady ? drawing!.photo : room)) : room;
  const photoOut = photoEdits.filter((e) => history.some((r) => r.src === e.src)).flatMap((e) => e.ids);
  const lastEdit = photoEdits.length && room && photoEdits[photoEdits.length - 1].src === room.src ? photoEdits[photoEdits.length - 1] : null;
  const furnTops = useDrawing ? furnitureSurfaces(furniture, ppiFor) : [];

  // A small grey copy of the photo, for finding table and shelf tops.
  const gray = useRef<{ src: string; data: Uint8ClampedArray; w: number; h: number } | null>(null);
  useEffect(() => {
    if (!room) return;
    const src = room.src;
    photoGray(src).then((g) => (gray.current = { src, ...g }), () => {});
  }, [room]);
  const surfacesNear = (x: number, halfW: number, range?: [number, number]) => {
    const g = gray.current;
    return g && room && g.src === room.src ? surfaceLines(g.data, g.w, g.h, room, x, halfW, range) : [];
  };
  const sizeOf = (q: { productId: string; x: number; y: number; nudge: number }) => {
    const pr = byId.get(q.productId);
    return pr ? pieceSizePx(pr, aspects[pr.id] ?? 0.6, q.y, labeled(cals), q.nudge, ppiForPieceOrGuess(depthMap, q.x, q.y, cals, guess)) : null;
  };

  const addPiece = (productId: string, extra: ArFrame = {}) => {
    if (!room) return;
    // A one-of-a-kind piece goes in the photo once: asking again just selects it.
    const already = placed.filter((q) => q.productId === productId);
    if (!canAddAnother(byId.get(productId), already.length)) {
      setSelected(already[0].uid);
      return;
    }
    const wall = byId.get(productId)?.kind === 'wall';
    const last = [...placed].reverse().find((p) => (byId.get(p.productId)?.kind === 'wall') === wall);
    const spot = spots?.[wall ? 'wall' : 'surface'];
    let y = last ? last.y : spot ? spot.y : room.height * (wall ? 0.32 : 0.62);
    let x = last ? last.x : spot ? spot.x : room.width / 2;
    // The first tabletop piece stands on furniture they added to the drawing, or else on the table or
    // shelf top in the middle of the photo, when there is one.
    const top = !wall && !last && !spot && useDrawing ? mainTop(furniture, ppiFor) : null;
    if (top) ({ x, y } = top);
    else if (!wall && !last && !spot) y = pickSurface(surfacesNear(room.width / 2, room.width * 0.15, [0.35, 0.92])) ?? y;
    // Then the nearest empty spot along that line, so pieces never land on top of each other.
    const size = sizeOf({ productId, x, y, nudge: 0 });
    if (size) {
      const taken = placed.flatMap((q) => {
        const s = sizeOf(q);
        return s ? [boxAt(q.x, q.y, s.w, s.h, byId.get(q.productId)?.kind === 'wall')] : [];
      });
      ({ x, y } = findSpot(size, wall, { x, y }, taken, room));
    } else x = room.width * (0.35 + ((placed.length * 0.15) % 0.45));
    const p: Placed = { uid: uid(), productId, x, y, nudge: 0, ...extra };
    setPlaced((l) => [...l, p]);
    setSelected(p.uid);
    track('piece_added', productId);
    if (wall) autoAngle(p.uid, x, y);
  };

  // Back from Google sign-in started on a room: open that room again.
  useEffect(() => {
    if (!account.email) return;
    const id = sessionStorage.getItem(REOPEN_KEY);
    if (!id) return;
    sessionStorage.removeItem(REOPEN_KEY);
    if (roomId !== id) openSaved(id).catch(() => undefined);
  }, [account.email]); // eslint-disable-line react-hooks/exhaustive-deps

  // A piece picked in the AR sheet goes into the room once its photo is in.
  useEffect(() => {
    if (!queued || !room || (step !== 'scale' && step !== 'place')) return;
    const q = queued;
    setQueued(null);
    addPiece(q.id, q.f);
  }, [queued, room, step]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Match a wall piece to the wall's angle, read from straight lines in the photo near it. */
  const autoAngle = async (uid: string, x: number, y: number) => {
    if (!room) return;
    try {
      const g = await photoGray(room.src);
      const deg = estimateWallAngle(g.data, g.w, g.h, room, x, y, room.width * 0.18);
      setPlaced((l) => l.map((q) => (q.uid === uid ? { ...q, angle: deg } : q)));
      return deg;
    } catch {
      return 0;
    }
  };

  /** A tabletop piece let go near a table or shelf top settles onto it. */
  const settle = (id: string) => {
    const q = placed.find((p) => p.uid === id);
    if (!q || !room || byId.get(q.productId)?.kind === 'wall') return;
    const s = sizeOf(q);
    const lines = [
      ...surfacesNear(q.x, Math.max(room.width * 0.03, (s?.w ?? 0) / 2)).map((l) => l.y),
      ...furnTops.filter((t) => q.x >= t.x0 && q.x <= t.x1).map((t) => t.y),
    ];
    const y = snapToLine(q.y, lines, room.height * 0.03);
    if (y !== q.y) setPlaced((l) => l.map((p) => (p.uid === id ? { ...p, y } : p)));
  };

  const setNudge = (id: string, n: number) => setPlaced((l) => l.map((p) => (p.uid === id ? { ...p, nudge: n } : p)));
  const setAngle = (id: string, a: number) => setPlaced((l) => l.map((p) => (p.uid === id ? { ...p, angle: a } : p)));
  const setFrame = (id: string, wood: Wood | undefined, float?: number) => {
    setPlaced((l) => l.map((p) => (p.uid === id ? { ...p, frame: wood, float: float ?? p.float } : p)));
    const q = placed.find((p) => p.uid === id);
    track('frame_chosen', q?.productId ?? null, { wood: wood ?? 'none', float: float ?? q?.float ?? 0.125 });
  };
  const setFraming = (id: string, f: Framing | undefined) => {
    setPlaced((l) => l.map((p) => (p.uid === id ? { ...p, framing: f } : p)));
    const q = placed.find((p) => p.uid === id);
    track('frame_chosen', q?.productId ?? null, f ? { type: 'picture frame', finish: f.finish, mat: f.mat ?? 'none', float: !!f.float, matIn: f.mat ? f.matIn : 0 } : { type: 'picture frame', finish: 'none' });
  };
  const autoAngleFor = (id: string) => {
    const q = placed.find((p) => p.uid === id);
    return q ? autoAngle(id, q.x, q.y) : Promise.resolve(0);
  };
  const removePiece = (id: string) => {
    setPlaced((l) => l.filter((p) => p.uid !== id));
    setSelected(null);
  };

  const arrangementBlob = async () => (shown ? renderArrangement(shown, placed, byId, labeled(cals), 2400, depthMap, guess) : null);
  /** The customer's own photo and layout, so Kiramika can arrange pieces on it. Not for sample rooms. */
  const roomForKiramika = async (): Promise<ConsultRoom | null> => {
    if (!room || isSample) return null;
    const photo = await fetch(room.src).then((r) => r.blob());
    return { photo, name: name.current, scene: { width: room.width, height: room.height, cals: labeled(cals), placed } };
  };

  const savePicture = async () => {
    setSaving(true);
    try {
      const b = await arrangementBlob();
      if (b) {
        const how = await saveOrShare(b, 'kiramika-in-my-space.jpg');
        if (how !== 'cancelled') {
          track('picture_saved', null, { pieces: placed.length, how });
          setAfterSave({ picture: b, how });
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    history.forEach((r) => URL.revokeObjectURL(r.src));
    setHistory([]);
    setCals([]);
    setActiveCal(null);
    setPlaced([]);
    setSelected(null);
    setAreas([]);
    setRoomId(null);
    setSpots(null);
    setMeasuring(false);
    setSaved('idle');
    setLook('photo');
    setScene(null);
    sceneAsked.current = '';
    setHidden([]);
    setFurniture([]);
    setPhotoEdits([]);
    setPrepBusy(null);
    setPrepErr(null);
    prepSeen.current = false;
    setComposed((old) => {
      if (old) URL.revokeObjectURL(old.photo.src);
      return null;
    });
    setDrawing((old) => {
      if (old) URL.revokeObjectURL(old.photo.src);
      return null;
    });
  };

  const openSaved = async (id: string) => {
    const r = await getRoom(id);
    if (!r) return;
    reset();
    setName(r.name);
    const src = URL.createObjectURL(r.photo);
    setHistory([{ src, width: r.width, height: r.height }]);
    if (r.scene) {
      // Already scanned when it was saved: no need to wait for the photo server again.
      sceneAsked.current = src;
      setScene({ of: src, data: r.scene });
    }
    // Sized from the photo when it was saved: no need to work it out again.
    if (r.guess) setSizeGuess({ of: src, g: r.guess });
    setCals(r.cals);
    setPlaced(r.placed.map((q) => (q.float != null ? { ...q, float: knownFloat(q.float) } : q)));
    setRoomId(r.id);
    if (r.prep) {
      setLook(r.prep.look);
      setHidden(r.prep.hidden);
      setFurniture(r.prep.furniture);
      prepSeen.current = true;
    }
    track('room_reopened');
    setStep(labeled(r.cals).length || r.guess ? 'place' : 'scale');
  };

  /** Open a room Kiramika arranged on the customer's photo. It's then saved on this device like any room. */
  const openCurated = async (r: MyRequest) => {
    const c = r.curated;
    if (!c?.roomUrl) return;
    const saved = `curated-${c.id}`;
    if (await getRoom(saved).catch(() => undefined)) return openSaved(saved);
    const photo = await fetch(c.roomUrl).then((x) => (x.ok ? x.blob() : Promise.reject(new Error('photo'))));
    reset();
    setName(c.name);
    setHistory([{ src: URL.createObjectURL(photo), width: c.scene.width, height: c.scene.height }]);
    setCals(c.scene.cals);
    setPlaced(c.scene.placed.map((q) => (q.float != null ? { ...q, float: knownFloat(q.float) } : q)));
    setRoomId(saved);
    track('room_reopened', null, { curated: true });
    setStep(labeled(c.scene.cals).length ? 'place' : 'scale');
  };

  /** Kiramika arranging pieces on a customer's consult photo (from admin, ?consult=<id>). */
  const [arrange, setArrange] = useState<{ c: ArrangeConsult | null; err?: string; busy?: string; note?: string; sent?: boolean } | null>(null);
  useEffect(() => {
    const id = consultIdFromUrl();
    if (!id) return;
    setArrange({ c: null, busy: 'Opening their photo…' });
    loadConsultToArrange(id).then(
      (c) => {
        reset();
        setName(c.roomName || `${c.customer}'s room`);
        setHistory([{ src: URL.createObjectURL(c.photo), width: c.theirs.width, height: c.theirs.height }]);
        const sc = c.draft?.scene ?? c.theirs;
        setCals(c.theirs.cals);
        setPlaced(sc.placed);
        setStep(labeled(c.theirs.cals).length ? 'place' : 'scale');
        setArrange({ c, sent: c.draft?.status === 'sent' });
      },
      (e) => setArrange({ c: null, err: e instanceof Error ? e.message : 'Could not open this request.' }),
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const arrangeScene = () => ({ width: room?.width ?? 0, height: room?.height ?? 0, cals: labeled(cals), placed });
  const saveArrangement = async (send: boolean) => {
    if (!arrange?.c) return;
    setArrange({ ...arrange, busy: send ? 'Sending…' : 'Saving…', err: undefined, note: undefined });
    try {
      await saveCurated(arrange.c.id, arrangeScene(), send, send ? await arrangementBlob() : null);
      const sent = send || !!arrange.sent;
      setArrange({ ...arrange, busy: undefined, sent, note: send ? 'Sent. They will see it under Your requests and saved rooms next time they open Envision.' : 'Saved.' });
    } catch (e) {
      setArrange({ ...arrange, busy: undefined, err: e instanceof Error ? e.message : 'Could not save.' });
    }
  };

  const steps = isSample || !ROOM_STEP ? STEPS.filter((s) => s.id !== 'room') : STEPS;
  // Circling opens from the Room step once the room is measured, so it lights that step; before that, Photo.
  const touchupAt = steps.some((s) => s.id === 'room') && sized ? 'room' : 'photo';
  const stepIdx = steps.findIndex((s) => s.id === (step === 'touchup' ? touchupAt : step));

  /** Take things out of the photo itself (a few seconds on the photo server). */
  const takeOutOfPhoto = async (ids: number[]) => {
    if (!room || !sceneData) return;
    const names = sceneData.objects.filter((o) => ids.includes(o.id)).map((o) => o.name.toLowerCase());
    setPrepErr(null);
    setPrepBusy(`Taking out the ${names.join(' and ')}…`);
    try {
      const mask = await removalMask(sceneData, [...withRiders(sceneData.objects, ids)], room.width, room.height);
      const next = await removeMarked(room, mask);
      setHistory((h) => [...h, next]);
      setPhotoEdits((l) => [...l, { src: next.src, ids }]);
      track('tidy_up', null, { look: 'photo', count: ids.length });
    } catch (e) {
      setPrepErr(e instanceof Error ? e.message : 'That didn\'t work. Please try again.');
    } finally {
      setPrepBusy(null);
    }
  };
  const detailProduct = details ? byId.get(details) : undefined;
  const closeupPiece = closeup ? placed.find((q) => q.uid === closeup) : undefined;
  const closeupProduct = closeupPiece ? byId.get(closeupPiece.productId) : undefined;
  const openCloseup = (uid: string) => setCloseup(uid);

  const finishMeasure = () => {
    track('measured', null, { lines: labeled(cals).length, guess: !!guess && !labeled(cals).length });
    setCals((l) => labeled(l));
    setActiveCal(null);
    if (isSample || !ROOM_STEP) return setStep('place');
    // First time here: start with the clean drawing when the photo server can draw the room.
    if (DRAWING_ON && !prepSeen.current && sceneState !== 'failed' && sceneState !== 'off' && sameSize) setLook('drawing');
    prepSeen.current = true;
    setStep('room');
  };
  // Sizes came from the photo and they haven't started measuring: skip the Measure step.
  const skipMeasure = step === 'scale' && !!guess && !measuring && cals.length === 0 && !isSample;
  useEffect(() => {
    if (skipMeasure) finishMeasure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skipMeasure]);

  return (
    <div className="app">
      <Splash />
      <header className="top">
        <a
          className="brand env-brand"
          href="./"
          aria-label="Envision by Kiramika. Go to the Envision home page"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            if (room && placed.length && saved !== 'saved' && !window.confirm('Go back to the start? The pieces you placed on this photo will not be kept.')) return;
            reset();
            setStep('photo');
            setIntroKey((k) => k + 1);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        >
          <EnvisionMark key={introKey} />
          <span className="env-word" key={`w${introKey}`}>
            ENVISION
            <small>by Kiramika</small>
          </span>
        </a>
        <nav className="top-links">
          <a className="home-link" href="https://www.kiramika.com">
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>
            <span className="hl-long">Kiramika home</span>
            <span className="hl-short">Kiramika</span>
          </a>
          <HeaderAccount account={account} />
        </nav>
      </header>

      <div className={`intro${room ? ' has-room' : ''}`}>
        <h1>See it in your space</h1>
        <p>Add a photo of your wall, shelf or table, then place our pieces at about their real size. Want a second opinion? Book a live consult.</p>
        {room && (
          <ol className="steps" aria-label="Progress">
            {steps.map((s, i) => (
              <li key={s.id} className={i === stepIdx ? 'on' : i < stepIdx ? 'done' : ''} aria-current={i === stepIdx ? 'step' : undefined}>
                <button
                  disabled={i > stepIdx && !((s.id === 'place' || s.id === 'room') && sized) && !(s.id === 'scale' && room)}
                  onClick={() => (s.id === 'photo' ? (reset(), setStep('photo')) : (s.id === 'scale' && setMeasuring(true), setStep(s.id)))}
                >
                  {i + 1}. <span className="long">{s.label}</span>
                  <span className="short">{s.short}</span>
                </button>
              </li>
            ))}
            <li className="save-state" aria-live="polite">
              {saved === 'saved' ? 'Saved on this device' : saved === 'saving' ? 'Saving…' : ''}
            </li>
          </ol>
        )}
      </div>
      {loadErr && <p className="error">{loadErr}</p>}
      {arrange && (
        <div className="arrange-bar" role="region" aria-label="Arranging for a customer">
          {arrange.c ? (
            <>
              <p>
                <b>Arranging for {arrange.c.customer}</b>
                {arrange.c.roomName ? ` · ${arrange.c.roomName}` : ''}
                {arrange.sent ? ' · sent to them' : arrange.c.draft ? ' · draft saved' : ''}
              </p>
              <div className="row wrapgap">
                <button className="btn small" disabled={!!arrange.busy} onClick={() => setPlaced(arrange.c!.theirs.placed)}>
                  Show their version
                </button>
                {!arrange.sent && (
                  <button className="btn small" disabled={!!arrange.busy} onClick={() => saveArrangement(false)}>
                    Save draft
                  </button>
                )}
                <button
                  className="btn small primary"
                  disabled={!!arrange.busy || !placed.length}
                  onClick={() => confirm(arrange.sent ? 'Send this updated arrangement to them?' : 'Send this arrangement to them as a room Curated by Kiramika?') && saveArrangement(true)}
                >
                  {arrange.sent ? 'Send update' : 'Send to customer'}
                </button>
              </div>
              <p className="note small">
                {arrange.busy ?? arrange.note ?? 'Nothing is saved on this device. They see it only after you send it. Email them to let them know it is ready.'}
              </p>
            </>
          ) : (
            <p className={arrange.err ? 'error' : 'note'}>{arrange.err ?? arrange.busy}</p>
          )}
          {arrange.err && arrange.c && <p className="error">{arrange.err}</p>}
        </div>
      )}

      {step === 'photo' || !room ? (
        <>
          {queued && byId.get(queued.id) && (
            <div className="card queued-note">
              <p>
                Add a photo of your room and we'll put <b>{byId.get(queued.id)!.name}</b> in it.{' '}
                <button className="link tight" onClick={() => setQueued(null)}>
                  Cancel
                </button>
              </p>
            </div>
          )}
          <HowItWorks />
          <Uploader
            onPhoto={(r) => {
              track('photo_added');
              reset();
              setName(roomName());
              setHistory([r]);
              setRoomId(uid());
              setStep('scale');
            }}
          />
          {inRoom && (
            <div className="card ar-start secondary">
              <h2>On your phone? See one piece on your wall</h2>
              <p className="note">
                Point your phone at a wall or table and the piece appears at about its real size. Your phone works out the size, so there's nothing to measure.
              </p>
              {arBrowse ? (
                <ProductTray
                  products={products}
                  aspects={aspects}
                  placed={[]}
                  selected={null}
                  onAdd={(id) => inRoom(id, 'start')}
                  onRemove={() => {}}
                  onNudge={() => {}}
                  onAngle={() => {}}
                  onAutoAngle={async () => undefined}
                  onFrame={() => {}}
                  onFraming={() => {}}
                  hiddenFilters={hiddenFilters}
                  onInRoom={(id) => inRoom(id, 'start')}
                  arOnly
                  onDetails={(id) => {
                    setDetails(id);
                    track('details_opened', id, { from: 'start' });
                  }}
                />
              ) : (
                <button className="btn primary" onClick={() => setArBrowse(true)}>
                  Choose a piece
                </button>
              )}
                          </div>
          )}
          <YourRequests requests={myRequests} onOpenCurated={(r) => openCurated(r).catch(() => setLoadErr('We could not open that room. Please try again.'))} />
          <SampleRooms
            onPick={async (s) => {
              const r = await sampleToPhoto(s);
              track('sample_room', null, { room: s.id });
              reset();
              const label = ROOM_TYPES.find((t) => t.id === s.type)?.label.toLowerCase() ?? 'room';
              setName(`Sample ${label}, ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`);
              setHistory([r]);
              setCals(s.cals);
              setSpots(s.spots);
              setRoomId(uid());
              setStep('place');
            }}
          />
          <SavedRooms
            onOpen={openSaved}
            curated={myRequests}
            signedIn={Boolean(account.email)}
            onOpenCurated={(r) => openCurated(r).catch(() => setLoadErr('We could not open that room. Please try again.'))}
          />
          <AccountCard account={account} />
        </>
      ) : step === 'touchup' ? (
        <TouchUp
          room={room}
          canUndo={history.length > 1}
          onChange={(r) => {
            setHistory((h) => [...h, r]);
            // same size photo, so measurements and placements still line up
            if (r.width !== room.width || r.height !== room.height) {
              setCals([]);
              setPlaced([]);
            }
          }}
          onUndo={() => setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h))}
          doneLabel={sized ? 'Back to your room' : 'Next: measure'}
          onDone={() => setStep(sized ? 'room' : 'scale')}
          areas={areas}
          setAreas={setAreas}
        />
      ) : step === 'room' ? (
        <RoomPrep
          room={room}
          picture={shown!}
          look={useDrawing ? 'drawing' : 'photo'}
          canDraw={DRAWING_ON && sameSize}
          onLook={(l) => {
            setLook(l);
            track('drawing_view', null, { on: l === 'drawing' });
          }}
          drawingBusy={useDrawing && (!drawingReady || sceneState === 'loading' || composed?.key !== composeKey)}
          scene={sameSize ? sceneData : null}
          sceneState={sameSize ? sceneState : 'failed'}
          hidden={hidden}
          setHidden={(ids) => {
            setHidden(ids);
            track('tidy_up', null, { look: 'drawing', count: ids.length });
          }}
          photoOut={photoOut}
          lastPhotoOut={lastEdit?.ids ?? null}
          onTakeOutPhoto={takeOutOfPhoto}
          onUndoPhoto={() => {
            if (!lastEdit) return;
            setHistory((h) => h.slice(0, -1));
            setPhotoEdits((l) => l.slice(0, -1));
          }}
          busy={prepBusy}
          error={prepErr ?? (drawingErr ? "The drawing didn't work on this photo, so here's your photo." : null)}
          furniture={furniture}
          setFurniture={setFurniture}
          ppiFor={ppiFor}
          onTouchUp={() => setStep('touchup')}
          onRetry={
            sameSize
              ? () => {
                  sceneAsked.current = '';
                  setScene(null);
                }
              : undefined
          }
          onDone={() => {
            track('room_ready', null, { look: useDrawing ? 'drawing' : 'photo', out: useDrawing ? hidden.length : photoOut.length, furniture: useDrawing ? furniture.length : 0 });
            setStep('place');
          }}
        />
      ) : (
        <main className="wrap">
          <section className="stage">
            {!isSample && (
              <label className="room-name">
                <span>Room name</span>
                <input value={nameV} maxLength={80} onChange={(e) => setName(e.target.value)} onBlur={() => !nameV.trim() && setName(roomName())} />
              </label>
            )}
            <Stage
              room={step === 'scale' ? room : shown!}
              mode={step === 'scale' ? 'calibrate' : 'arrange'}
              calibrations={step === 'scale' ? cals : labeled(cals)}
              depth={step === 'scale' ? null : depthMap}
              guess={step === 'scale' ? null : guess}
              activeCal={activeCal}
              onSelectCal={setActiveCal}
              onCalibrationsChange={setCals}
              placed={placed}
              products={byId}
              aspects={aspects}
              selected={selected}
              onSelect={setSelected}
              onMove={(id, x, y) => setPlaced((l) => l.map((p) => (p.uid === id ? { ...p, x, y } : p)))}
              onDrop={settle}
              onNudge={setNudge}
              onAngle={setAngle}
              onAutoAngle={autoAngleFor}
              onRemove={removePiece}
              onFrame={setFrame}
              onFraming={setFraming}
              onDetails={(id) => {
                setDetails(id);
                track('details_opened', id, { from: 'photo' });
              }}
              onInRoom={inRoom}
              onCloseup={openCloseup}
            />
            <div className="hint">
              {step === 'scale'
                ? cals.length === 0
                  ? 'Drag from the top of something to its bottom.'
                  : activeCal != null && !(cals[activeCal]?.inches > 0)
                    ? 'Now tell us what you measured.'
                    : labeled(cals).length === 1 && cals.length === 1
                      ? 'Now draw a line on something closer or farther away.'
                      : 'Drag a dot to adjust a line.'
                : placed.length
                  ? selected
                    ? byId.get(placed.find((q) => q.uid === selected)?.productId ?? '')?.kind === 'wall'
                      ? 'Drag to move. Round handles resize and turn it.'
                      : 'Drag to move. The round handle resizes it.'
                    : 'Tap a piece to resize, turn or remove it.'
                  : 'Add a piece from the list.'}
              {step === 'place' && useDrawing && (hidden.length > 0 || furniture.length > 0) && composed?.key !== composeKey && (
                <span className="hint-busy" role="status"> Getting your room ready…</span>
              )}
            </div>
          </section>

          <aside className="side">
            {step === 'scale' ? (
              <CalibratePanel
                doneLabel={!isSample && ROOM_STEP ? 'Next: your room' : undefined}
                calibrations={cals}
                guessInches={guess ? (c) => guessedInches(guess, c) : undefined}
                guessing={AUTOSIZE && !isSample && !guess && !guessFailed && sizeGuess?.of === room?.src}
                active={activeCal}
                room={room}
                onCleanUp={() => setStep('touchup')}
                onSelect={setActiveCal}
                onChange={setCals}
                guessFailed={guessFailed}
                measuring={measuring}
                onMeasure={() => setMeasuring(true)}
                onDone={finishMeasure}
              />
            ) : (
              <>
                {pieceCount > 0 && (
                  <button className="cart-bar" onClick={() => setCartOpen(true)} aria-haspopup="dialog">
                    <CartIcon />
                    <span className="cart-words">
                      <b>Your pieces</b>
                      <span>
                        {pieceCount} {pieceCount === 1 ? 'piece' : 'pieces'}
                        {frames.length > 0 ? ` and ${frames.length} ${frames.length === 1 ? 'frame' : 'frames'}` : ''}
                      </span>
                    </span>
                    {totalWords && <span className="cart-total">{totalWords}</span>}
                    <span className="cart-go">View</span>
                  </button>
                )}
                {!isSample && <p className="note small estimate-note estimate-bubble">{ESTIMATE_NOTE}</p>}
                <ProductTray
                  products={products}
                  aspects={aspects}
                  placed={placed}
                  selected={selected}
                  onAdd={addPiece}
                  onRemove={removePiece}
                  onNudge={setNudge}
                  onAngle={setAngle}
                  onAutoAngle={autoAngleFor}
                  onFrame={setFrame}
                  onFraming={setFraming}
                  onCloseup={openCloseup}
                  hiddenFilters={hiddenFilters}
                  onInRoom={inRoom ? (id) => inRoom(id, 'list') : undefined}
                  onDetails={(id) => {
                    setDetails(id);
                    track('details_opened', id, { from: 'list' });
                  }}
                />

                {placedProducts.length > 0 && (
                  <div className="card shop">
                    <h2>Shop these pieces</h2>
                    {cartBody('shop panel')}
                  </div>
                )}

                <div className="card">
                  <h2>Keep this look</h2>
                  <div className="row wrapgap keep-actions">
                    <button className="btn primary" disabled={!placed.length || saving} onClick={savePicture}>
                      {saving ? 'Saving…' : 'Save picture'}
                    </button>
                    <button className="btn" onClick={() => { setConsultOpen(true); track('consult_opened'); }}>
                      Request a live consult
                    </button>
                  </div>
                  <p className="note small">Your room is saved on this device, so you can come back to it later.</p>
                  {touch && !isSample && <ContinueOnComputer account={account} roomId={roomId} ready={saved === 'saved'} />}
                  <div className="row wrapgap">
                    <button className="link" onClick={() => setStep(ROOM_STEP && !isSample ? 'room' : 'touchup')}>
                      {ROOM_STEP && !isSample ? DRAWING_ON ? 'Tidy up or redraw your room' : 'Tidy up your room' : 'Clean up photo'}
                    </button>
                    <button className="link" onClick={() => { setMeasuring(true); setStep('scale'); }}>
                      {labeled(cals).length ? 'Redo measurement' : 'Measure to fix the size'}
                    </button>
                    <button
                      className="link"
                      onClick={() => {
                        reset();
                        setStep('photo');
                      }}
                    >
                      New photo
                    </button>
                  </div>
                </div>
              </>
            )}
          </aside>
          {step === 'place' && (
            <div className="dock" role="group" aria-label="Keep this look">
              {pieceCount > 0 && (
                <button
                  className="btn dock-cart"
                  onClick={() => setCartOpen(true)}
                  aria-haspopup="dialog"
                  aria-label={`Your pieces: ${pieceCount} ${pieceCount === 1 ? 'piece' : 'pieces'}${totalWords ? `, ${totalWords}` : ''}. View and shop`}
                >
                  <CartIcon />
                  <span className="dock-count">{pieceCount}</span>
                  {totalWords && <span className="dock-total">{totalWords}</span>}
                </button>
              )}
              <button className="btn primary" disabled={!placed.length || saving} onClick={savePicture}>
                {saving ? 'Saving…' : 'Save picture'}
              </button>
              <button className="btn" onClick={() => { setConsultOpen(true); track('consult_opened', null, { from: 'dock' }); }}>
                Live consult
              </button>
            </div>
          )}
        </main>
      )}

      {afterSave && (
        <SavedNudge
          picture={afterSave.picture}
          how={afterSave.how}
          pieces={placedProducts.map((p) => ({ product: p, count: placed.filter((x) => x.productId === p.id).length }))}
          total={total}
          onConsult={() => {
            setAfterSave(null);
            setConsultOpen(true);
            track('consult_opened', null, { from: 'after save' });
          }}
          onClose={() => setAfterSave(null)}
        />
      )}
      {cartOpen && pieceCount > 0 && (
        <CartWindow onClose={() => setCartOpen(false)}>
          <div className="shop">{cartBody('cart')}</div>
          <div className="row wrapgap cart-actions">
            <button className="btn" onClick={() => { setCartOpen(false); setConsultOpen(true); track('consult_opened', null, { from: 'cart' }); }}>
              Request a live consult
            </button>
            <button className="link" onClick={() => setCartOpen(false)}>
              Keep arranging
            </button>
          </div>
        </CartWindow>
      )}
      {consultOpen && (
        <ConsultForm pieces={consultPieces} editRequests={areas.map((a, i) => `Area ${i + 1}: ${a.note.trim() || 'Remove it'}`).join('\n')} getImage={arrangementBlob} getRoom={roomForKiramika} frames={frameLines} onClose={() => setConsultOpen(false)} />
      )}
      {frameReqOpen && (
        <FrameRequestForm
          pieces={framedPieces}
          frames={frameLines}
          getImage={arrangementBlob}
          getRoom={roomForKiramika}
          onConsult={() => { setFrameReqOpen(false); setConsultOpen(true); track('consult_opened', null, { from: 'frame request' }); }}
          onClose={() => setFrameReqOpen(false)}
        />
      )}
      {closeupPiece && closeupProduct && (
        <FrameCloseup
          placed={closeupPiece}
          product={closeupProduct}
          aspect={aspects[closeupProduct.id]}
          onFrame={(w, f) => setFrame(closeupPiece.uid, w, f)}
          onFraming={(f) => setFraming(closeupPiece.uid, f)}
          onClose={() => setCloseup(null)}
        />
      )}
      {arSheet && way && byId.get(arSheet.id) && (
        <ArSheet
          key={arSheet.id}
          product={byId.get(arSheet.id)!}
          aspect={aspects[arSheet.id] ?? 0.6}
          way={way}
          server={AI_URL}
          initial={arSheet.initial}
          from={arSheet.from}
          onClose={() => setArSheet(null)}
          onSavedRoom={(roomId, f) => {
            setArSheet(null);
            setDetails(null);
            setQueued({ id: arSheet.id, f });
            openSaved(roomId);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNewRoom={(f) => {
            setArSheet(null);
            setDetails(null);
            setQueued({ id: arSheet.id, f });
            reset();
            setStep('photo');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}
      {detailProduct && (
        <ProductDetails
          product={detailProduct}
          onClose={() => setDetails(null)}
          onInRoom={inRoom ? () => inRoom(detailProduct.id, 'details') : undefined}
          placedOnce={detailProduct.multiple === false && placed.some((q) => q.productId === detailProduct.id)}
          onAdd={
            room && step === 'place' && canAddAnother(detailProduct, placed.filter((q) => q.productId === detailProduct.id).length)
              ? () => {
                  addPiece(detailProduct.id);
                  setDetails(null);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
