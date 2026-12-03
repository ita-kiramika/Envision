import { useEffect, useMemo, useState } from 'react';
import type { Calibration, Placed, Product, RoomPhoto } from './lib/types';
import { Stage } from './components/Stage';
import { Uploader } from './components/Uploader';
import { TouchUp } from './components/TouchUp';
import { CalibratePanel } from './components/CalibratePanel';
import { ProductTray } from './components/ProductTray';
import { ConsultForm } from './components/ConsultForm';
import { downloadBlob, loadImage, renderArrangement } from './lib/exportImage';
import { initialProductIds } from './lib/embed';
import { fetchProducts } from './lib/api';
import { REFERENCE_OBJECTS } from './lib/scale';

type Step = 'photo' | 'touchup' | 'scale' | 'place';
const STEPS: { id: Step; label: string }[] = [
  { id: 'photo', label: 'Photo' },
  { id: 'touchup', label: 'Touch up' },
  { id: 'scale', label: 'Scale' },
  { id: 'place', label: 'Choose pieces' },
];
const uid = () => Math.random().toString(36).slice(2, 10);

export default function App() {
  const [products, setProducts] = useState<Product[]>([]);
  const [aspects, setAspects] = useState<Record<string, number>>({});
  const [step, setStep] = useState<Step>('photo');
  // photo history: [original, after edit 1, ...]; last is current
  const [history, setHistory] = useState<RoomPhoto[]>([]);
  const room = history[history.length - 1] ?? null;
  const [editRequests, setEditRequests] = useState('');
  const [cals, setCals] = useState<Calibration[]>([]);
  const [pendingInches, setPendingInches] = useState(REFERENCE_OBJECTS[0].inches);
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [consultOpen, setConsultOpen] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    fetchProducts()
      .then(async (list) => {
        const wanted = initialProductIds();
        // Preselected pieces from a product page go first; the rest of the catalog stays browsable.
        setProducts([...list.filter((p) => wanted.includes(p.id)), ...list.filter((p) => !wanted.includes(p.id))]);
        const a: Record<string, number> = {};
        await Promise.all(
          list.map(async (p) => {
            try {
              const img = await loadImage(p.cutout);
              a[p.id] = img.naturalWidth / img.naturalHeight;
            } catch {
              /* missing cutout: skip */
            }
          }),
        );
        setAspects(a);
      })
      .catch(() => setLoadErr('We could not load the pieces. Please refresh the page.'));
  }, []);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const placedProducts = useMemo(() => [...new Set(placed.map((p) => p.productId))].map((id) => byId.get(id)!).filter(Boolean), [placed, byId]);

  const addPiece = (productId: string) => {
    if (!room) return;
    const wall = byId.get(productId)?.kind === 'wall';
    const last = [...placed].reverse().find((p) => (byId.get(p.productId)?.kind === 'wall') === wall);
    const y = last ? last.y : room.height * (wall ? 0.32 : 0.62);
    const x = room.width * (0.35 + ((placed.length * 0.15) % 0.45));
    const p: Placed = { uid: uid(), productId, x, y, nudge: 0 };
    setPlaced((l) => [...l, p]);
    setSelected(p.uid);
  };

  const arrangementBlob = async () => (room ? renderArrangement(room, placed, byId, cals) : null);

  const save = async () => {
    setSaving(true);
    try {
      const b = await arrangementBlob();
      if (b) downloadBlob(b, 'kiramika-in-my-space.jpg');
    } finally {
      setSaving(false);
    }
  };

  const startOver = () => {
    history.forEach((r) => URL.revokeObjectURL(r.src));
    setHistory([]);
    setCals([]);
    setPlaced([]);
    setSelected(null);
    setEditRequests('');
    setStep('photo');
  };

  const stepIdx = STEPS.findIndex((s) => s.id === step);

  return (
    <div className="app">
      <header className="top">
        <div className="mark">KIRAMIKA</div>
        <h1>See it in your space</h1>
        <p>Add a photo of your shelf or table, tidy it up, and place our pieces at their true size. Want help deciding? Book a live consult.</p>
        <ol className="steps" aria-label="Progress">
          {STEPS.map((s, i) => (
            <li key={s.id} className={i === stepIdx ? 'on' : i < stepIdx ? 'done' : ''} aria-current={i === stepIdx ? 'step' : undefined}>
              <button disabled={!room || i > stepIdx || (s.id === 'place' && !cals.length)} onClick={() => setStep(s.id)}>
                {i + 1}. {s.label}
              </button>
            </li>
          ))}
        </ol>
      </header>
      {loadErr && <p className="error">{loadErr}</p>}

      {step === 'photo' || !room ? (
        <Uploader
          onPhoto={(r) => {
            setHistory([r]);
            setStep('touchup');
          }}
        />
      ) : step === 'touchup' ? (
        <TouchUp
          room={room}
          canUndo={history.length > 1}
          onChange={(r) => {
            setHistory((h) => [...h, r]);
            setCals([]); // edited photo may differ in size; re-measure
          }}
          onUndo={() => setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h))}
          editRequests={editRequests}
          setEditRequests={setEditRequests}
          onDone={() => setStep('scale')}
        />
      ) : (
        <main className="wrap">
          <section className="stage">
            <Stage
              room={room}
              mode={step === 'scale' ? 'calibrate' : 'arrange'}
              calibrations={cals}
              pendingInches={pendingInches}
              onAddCalibration={(c) => setCals((l) => [...l, c])}
              placed={placed}
              products={byId}
              aspects={aspects}
              selected={selected}
              onSelect={setSelected}
              onMove={(id, x, y) => setPlaced((l) => l.map((p) => (p.uid === id ? { ...p, x, y } : p)))}
            />
            <div className="hint">
              {step === 'scale'
                ? cals.length < 2
                  ? 'Drag from the top of your object to its bottom.'
                  : 'Scale set. Continue to choose pieces.'
                : placed.length
                  ? 'Drag a piece to move it. Lower in the photo usually means closer.'
                  : 'Add a piece from the list.'}
            </div>
          </section>

          <aside className="side">
            {step === 'scale' ? (
              <CalibratePanel
                calibrations={cals}
                pendingInches={pendingInches}
                setPendingInches={setPendingInches}
                onRemove={(i) => setCals((l) => l.filter((_, j) => j !== i))}
                onDone={() => setStep('place')}
              />
            ) : (
              <>
                <ProductTray
                  products={products}
                  placed={placed}
                  selected={selected}
                  onAdd={addPiece}
                  onRemove={(id) => {
                    setPlaced((l) => l.filter((p) => p.uid !== id));
                    setSelected(null);
                  }}
                  onNudge={(id, n) => setPlaced((l) => l.map((p) => (p.uid === id ? { ...p, nudge: n } : p)))}
                />
                <div className="card">
                  <h2>Like what you see?</h2>
                  <div className="row wrapgap">
                    <button className="btn primary" onClick={() => setConsultOpen(true)}>
                      Request a live consult
                    </button>
                    <button className="btn" disabled={!placed.length || saving} onClick={save}>
                      {saving ? 'Saving…' : 'Save picture'}
                    </button>
                  </div>
                  <div className="row wrapgap" style={{ marginTop: 8 }}>
                    <button className="link" onClick={() => setStep('touchup')}>
                      Edit photo
                    </button>
                    <button className="link" onClick={() => setStep('scale')}>
                      Redo measurement
                    </button>
                    <button className="link" onClick={startOver}>
                      New photo
                    </button>
                  </div>
                </div>
              </>
            )}
          </aside>
        </main>
      )}

      {consultOpen && (
        <ConsultForm pieces={placedProducts} editRequests={editRequests} getImage={arrangementBlob} onClose={() => setConsultOpen(false)} />
      )}
    </div>
  );
}
