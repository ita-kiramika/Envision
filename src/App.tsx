import { useEffect, useMemo, useRef, useState } from 'react';
import type { Calibration, Placed, Product, RoomPhoto } from './lib/types';
import { Stage } from './components/Stage';
import { Uploader } from './components/Uploader';
import { TouchUp, type Area } from './components/TouchUp';
import { CalibratePanel } from './components/CalibratePanel';
import { HowItWorks } from './components/HowItWorks';
import { ProductTray } from './components/ProductTray';
import { ConsultForm } from './components/ConsultForm';
import { ProductDetails } from './components/ProductDetails';
import { SavedRooms } from './components/SavedRooms';
import { SampleRooms } from './components/SampleRooms';
import { sampleToPhoto, ROOM_TYPES, type SampleRoom } from './lib/sampleRooms';
import { ppiForPiece, type DepthMap } from './lib/depth';
import { drawingInBrowser } from './lib/drawing';
import { loadImage, renderArrangement, saveOrShare } from './lib/exportImage';
import { initialProductIds } from './lib/embed';
import { AI_URL, fetchDepth, fetchProducts } from './lib/api';
import { arWay, openInRoom } from './lib/ar';
import { shopLink } from './lib/shopLink';
import { SavedNudge } from './components/SavedNudge';
import { labeled, pieceSizePx } from './lib/scale';
import { boxAt, findSpot, pickSurface, snapToLine, surfaceLines } from './lib/placement';
import { estimateWallAngle, photoGray } from './lib/perspective';
import { getRoom, roomsSupported, saveRoom } from './lib/rooms';
import { setLive, track, trackVisit } from './lib/track';

type Step = 'photo' | 'touchup' | 'scale' | 'place';
// Cleaning up the photo ('touchup') is optional, so it isn't a numbered step: it opens from a button.
const STEPS: { id: Step; label: string; short: string }[] = [
  { id: 'photo', label: 'Photo', short: 'Photo' },
  { id: 'scale', label: 'Measure', short: 'Measure' },
  { id: 'place', label: 'Pieces', short: 'Pieces' },
];
const uid = () => Math.random().toString(36).slice(2, 10);
const roomName = () => `My room, ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
const LOGO_FALLBACK = 'https://static.wixstatic.com/media/bbfa42_64b63bde59744a53b78af9cc38e30f54~mv2.png/v1/fit/w_192,h_192,q_90/logo.png';

function parsePrice(s?: string) {
  const n = s ? parseFloat(s.replace(/[^0-9.]/g, '')) : NaN;
  return Number.isFinite(n) ? n : null;
}

export default function App() {
  const [products, setProducts] = useState<Product[]>([]);
  const [aspects, setAspects] = useState<Record<string, number>>({});
  const [step, setStep] = useState<Step>('photo');
  const [history, setHistory] = useState<RoomPhoto[]>([]);
  const room = history[history.length - 1] ?? null;
  const [cals, setCals] = useState<Calibration[]>([]);
  const [activeCal, setActiveCal] = useState<number | null>(null);
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [consultOpen, setConsultOpen] = useState(false);
  const [afterSave, setAfterSave] = useState<{ picture: Blob; how: 'shared' | 'downloaded' } | null>(null);
  const [details, setDetails] = useState<string | null>(null);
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
  const name = useRef(roomName());

  useEffect(() => {
    trackVisit();
    fetchProducts()
      .then(async (list) => {
        const wanted = initialProductIds();
        setProducts([...list.filter((p) => wanted.includes(p.id)), ...list.filter((p) => !wanted.includes(p.id))]);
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
              a[p.id] = img.naturalWidth / img.naturalHeight;
            } catch {
              /* missing cutout: skip */
            }
          }),
        );
        setAspects({ ...a });
      })
      .catch(() => setLoadErr('We could not load the pieces. Please refresh the page.'));
  }, []);

  // Autosave the room on this device as the customer works.
  useEffect(() => {
    if (!room || !roomId || !roomsSupported()) return;
    setSaved('saving');
    const t = setTimeout(() => {
      saveRoom({ id: roomId, name: name.current, room, cals, placed })
        .then(() => setSaved('saved'))
        .catch(() => setSaved('idle'));
    }, 700);
    return () => clearTimeout(t);
  }, [room, roomId, cals, placed]);

  useEffect(() => setLive(room ? step : 'photo', placed.length), [step, room, placed.length]);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const way = useMemo(() => (AI_URL ? arWay() : null), []);
  const inRoom = way
    ? (id: string) => {
        const pr = byId.get(id);
        if (!pr) return;
        track('ar_open', id, { way });
        openInRoom(way, AI_URL, pr, aspects[id] ?? 0.6);
      }
    : undefined;
  const placedProducts = useMemo(
    () => [...new Set(placed.map((p) => p.productId))].map((id) => byId.get(id)!).filter(Boolean),
    [placed, byId],
  );
  const total = placedProducts.every((p) => parsePrice(p.price) != null)
    ? placedProducts.reduce((s, p) => s + (parsePrice(p.price) ?? 0) * placed.filter((x) => x.productId === p.id).length, 0)
    : null;

  // Make the drawing when it's asked for, and again if the photo changes (after Clean up photo).
  useEffect(() => {
    if (look !== 'drawing' || !room || drawing?.of === room.src) return;
    let live = true;
    setDrawingErr(false);
    drawingInBrowser(room).then(
      (photo) => {
        if (!live) return URL.revokeObjectURL(photo.src);
        setDrawing((old) => {
          if (old) URL.revokeObjectURL(old.photo.src);
          return { of: room.src, photo };
        });
      },
      () => live && (setDrawingErr(true), setLook('photo')),
    );
    return () => {
      live = false;
    };
  }, [look, room, drawing]);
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
  const isSample = !!spots || name.current.startsWith('Sample ');
  const drawingReady = !!room && drawing?.of === room.src;
  const shown = room && look === 'drawing' && drawingReady ? drawing!.photo : room;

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
    return pr ? pieceSizePx(pr, aspects[pr.id] ?? 0.6, q.y, labeled(cals), q.nudge, ppiForPiece(depthMap, q.x, q.y, cals)) : null;
  };

  const addPiece = (productId: string) => {
    if (!room) return;
    const wall = byId.get(productId)?.kind === 'wall';
    const last = [...placed].reverse().find((p) => (byId.get(p.productId)?.kind === 'wall') === wall);
    const spot = spots?.[wall ? 'wall' : 'surface'];
    let y = last ? last.y : spot ? spot.y : room.height * (wall ? 0.32 : 0.62);
    let x = last ? last.x : spot ? spot.x : room.width / 2;
    // The first tabletop piece stands on the table or shelf top in the middle of the photo, when there is one.
    if (!wall && !last && !spot) y = pickSurface(surfacesNear(room.width / 2, room.width * 0.15, [0.35, 0.92])) ?? y;
    // Then the nearest empty spot along that line, so pieces never land on top of each other.
    const size = sizeOf({ productId, x, y, nudge: 0 });
    if (size) {
      const taken = placed.flatMap((q) => {
        const s = sizeOf(q);
        return s ? [boxAt(q.x, q.y, s.w, s.h, byId.get(q.productId)?.kind === 'wall')] : [];
      });
      ({ x, y } = findSpot(size, wall, { x, y }, taken, room));
    } else x = room.width * (0.35 + ((placed.length * 0.15) % 0.45));
    const p: Placed = { uid: uid(), productId, x, y, nudge: 0 };
    setPlaced((l) => [...l, p]);
    setSelected(p.uid);
    track('piece_added', productId);
    if (wall) autoAngle(p.uid, x, y);
  };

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
    const lines = surfacesNear(q.x, Math.max(room.width * 0.03, (s?.w ?? 0) / 2)).map((l) => l.y);
    const y = snapToLine(q.y, lines, room.height * 0.03);
    if (y !== q.y) setPlaced((l) => l.map((p) => (p.uid === id ? { ...p, y } : p)));
  };

  const setNudge = (id: string, n: number) => setPlaced((l) => l.map((p) => (p.uid === id ? { ...p, nudge: n } : p)));
  const setAngle = (id: string, a: number) => setPlaced((l) => l.map((p) => (p.uid === id ? { ...p, angle: a } : p)));
  const autoAngleFor = (id: string) => {
    const q = placed.find((p) => p.uid === id);
    return q ? autoAngle(id, q.x, q.y) : Promise.resolve(0);
  };
  const removePiece = (id: string) => {
    setPlaced((l) => l.filter((p) => p.uid !== id));
    setSelected(null);
  };

  const arrangementBlob = async () => (shown ? renderArrangement(shown, placed, byId, labeled(cals), 2400, depthMap) : null);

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
    setSaved('idle');
    setLook('photo');
    setDrawing((old) => {
      if (old) URL.revokeObjectURL(old.photo.src);
      return null;
    });
  };

  const openSaved = async (id: string) => {
    const r = await getRoom(id);
    if (!r) return;
    reset();
    name.current = r.name;
    setHistory([{ src: URL.createObjectURL(r.photo), width: r.width, height: r.height }]);
    setCals(r.cals);
    setPlaced(r.placed);
    setRoomId(r.id);
    track('room_reopened');
    setStep(labeled(r.cals).length ? 'place' : 'scale');
  };

  const stepIdx = step === 'touchup' ? 0 : STEPS.findIndex((s) => s.id === step);
  const detailProduct = details ? byId.get(details) : undefined;

  return (
    <div className="app">
      <header className="top">
        <a className="brand" href="https://www.kiramika.com" aria-label="Kiramika home">
          <img
            src="brand/kiramika-leaf.png"
            alt=""
            width={44}
            height={44}
            onError={(e) => {
              const img = e.currentTarget;
              if (img.src !== LOGO_FALLBACK) img.src = LOGO_FALLBACK;
            }}
          />
          <span>KIRAMIKA</span>
        </a>
        <nav className="top-links">
          <a href="https://www.kiramika.com/shop">Shop</a>
          <a href="https://www.kiramika.com/about">About</a>
        </nav>
      </header>

      <div className={`intro${room ? ' has-room' : ''}`}>
        <h1>See it in your space</h1>
        <p>Add a photo of your wall, shelf or table, then place our pieces at their true size. Want a second opinion? Book a live consult.</p>
        {room && (
          <ol className="steps" aria-label="Progress">
            {STEPS.map((s, i) => (
              <li key={s.id} className={i === stepIdx ? 'on' : i < stepIdx ? 'done' : ''} aria-current={i === stepIdx ? 'step' : undefined}>
                <button
                  disabled={i > stepIdx && !(s.id === 'place' && labeled(cals).length) && !(s.id === 'scale' && room)}
                  onClick={() => (s.id === 'photo' ? (reset(), setStep('photo')) : setStep(s.id))}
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

      {step === 'photo' || !room ? (
        <>
          <HowItWorks />
          <Uploader
            onPhoto={(r) => {
              track('photo_added');
              reset();
              name.current = roomName();
              setHistory([r]);
              setRoomId(uid());
              setStep('scale');
            }}
          />
          <SampleRooms
            onPick={async (s) => {
              const r = await sampleToPhoto(s);
              track('sample_room', null, { room: s.id });
              reset();
              const label = ROOM_TYPES.find((t) => t.id === s.type)?.label.toLowerCase() ?? 'room';
              name.current = `Sample ${label}, ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
              setHistory([r]);
              setCals(s.cals);
              setSpots(s.spots);
              setRoomId(uid());
              setStep('place');
            }}
          />
          <SavedRooms onOpen={openSaved} />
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
          doneLabel={labeled(cals).length ? 'Back to your pieces' : 'Next: measure'}
          onDone={() => setStep(labeled(cals).length ? 'place' : 'scale')}
          areas={areas}
          setAreas={setAreas}
        />
      ) : (
        <main className="wrap">
          <section className="stage">
            {!isSample && (
              <button
                className="look-toggle"
                aria-pressed={look === 'drawing'}
                disabled={look === 'drawing' && !drawingReady}
                onClick={() => {
                  const next = look === 'photo' ? 'drawing' : 'photo';
                  setLook(next);
                  track('drawing_view', null, { on: next === 'drawing' });
                }}
              >
                {look === 'drawing' ? (drawingReady ? 'Show my photo' : 'Drawing…') : 'Show as a drawing'}
              </button>
            )}
            {drawingErr && <p className="note small look-err">The drawing didn't work on this photo, so here's your photo.</p>}
            <Stage
              room={shown!}
              mode={step === 'scale' ? 'calibrate' : 'arrange'}
              calibrations={step === 'scale' ? cals : labeled(cals)}
              depth={step === 'scale' ? null : depthMap}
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
              onDetails={(id) => {
                setDetails(id);
                track('details_opened', id, { from: 'photo' });
              }}
              onInRoom={inRoom}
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
            </div>
          </section>

          <aside className="side">
            {step === 'scale' ? (
              <CalibratePanel
                calibrations={cals}
                active={activeCal}
                room={room}
                onCleanUp={() => setStep('touchup')}
                onSelect={setActiveCal}
                onChange={setCals}
                onDone={() => {
                  track('measured', null, { lines: labeled(cals).length });
                  setCals((l) => labeled(l));
                  setActiveCal(null);
                  setStep('place');
                }}
              />
            ) : (
              <>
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
                  onDetails={(id) => {
                    setDetails(id);
                    track('details_opened', id, { from: 'list' });
                  }}
                />

                {placedProducts.length > 0 && (
                  <div className="card shop">
                    <h2>Shop these pieces</h2>
                    <ul>
                      {placedProducts.map((p) => (
                        <li key={p.id}>
                          <button className="link tight left" onClick={() => { setDetails(p.id); track('details_opened', p.id, { from: 'shop panel' }); }}>
                            {p.name}
                          </button>
                          <span className="price">{p.price ?? ''}</span>
                          <a className="btn small primary" href={shopLink(p.url, 'shop panel')} target="_blank" rel="noopener" onClick={() => track('shop_clicked', p.id, { from: 'shop panel' })}>
                            Shop
                          </a>
                        </li>
                      ))}
                    </ul>
                    {total != null && placedProducts.length > 1 && (
                      <p className="total">
                        Together: <b>${total.toLocaleString(undefined, { maximumFractionDigits: 2 })}</b>
                      </p>
                    )}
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
                  <div className="row wrapgap">
                    <button className="link" onClick={() => setStep('touchup')}>
                      Clean up photo
                    </button>
                    <button className="link" onClick={() => setStep('scale')}>
                      Redo measurement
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
      {consultOpen && (
        <ConsultForm pieces={placedProducts} editRequests={areas.map((a, i) => `Area ${i + 1}: ${a.note.trim() || 'Remove it'}`).join('\n')} getImage={arrangementBlob} onClose={() => setConsultOpen(false)} />
      )}
      {detailProduct && (
        <ProductDetails
          product={detailProduct}
          onClose={() => setDetails(null)}
          onAdd={
            room && step === 'place'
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
