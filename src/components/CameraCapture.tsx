import { useEffect, useRef, useState } from 'react';

interface Props {
  onCapture: (file: File) => void;
  onClose: () => void;
  /** Called when the live camera can't be used (no camera, permission denied, blocked in an iframe). */
  onUnavailable: (reason: string) => void;
}

/**
 * Live camera for desktops and laptops (webcam) and for phones where the native
 * camera picker isn't used. Prefers the back camera and the highest resolution offered.
 */
export function CameraCapture({ onCapture, onClose, onUnavailable }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [ready, setReady] = useState(false);
  const [canFlip, setCanFlip] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        onUnavailable("This browser can't open the camera here. Please choose a photo instead.");
        return;
      }
      try {
        stream.current?.getTracks().forEach((t) => t.stop());
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: facing }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        });
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (video.current) {
          video.current.srcObject = s;
          await video.current.play().catch(() => undefined);
        }
        const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        setCanFlip(cams.length > 1);
        setReady(true);
      } catch (e) {
        const name = (e as DOMException)?.name;
        onUnavailable(
          name === 'NotAllowedError'
            ? 'Camera access was blocked. You can allow it in your browser settings, or choose a photo instead.'
            : name === 'NotFoundError'
              ? "We couldn't find a camera. Please choose a photo instead."
              : "The camera couldn't start. Please choose a photo instead.",
        );
      }
    })();
    return () => {
      cancelled = true;
      stream.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facing]);

  const snap = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    c.toBlob(
      (b) => {
        if (!b) return;
        stream.current?.getTracks().forEach((t) => t.stop());
        onCapture(new File([b], 'room-photo.jpg', { type: 'image/jpeg' }));
      },
      'image/jpeg',
      0.92,
    );
  };

  return (
    <div className="modal camera" role="dialog" aria-modal="true" aria-label="Take a photo of your space">
      <div className="camera-card">
        <video ref={video} playsInline muted className="camera-video" />
        {!ready && <p className="camera-wait">Starting camera…</p>}
        <p className="camera-tip">Step back so the whole shelf or table is in frame. Hold the camera level.</p>
        <div className="camera-bar">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="shutter" onClick={snap} disabled={!ready} aria-label="Take photo" />
          {canFlip ? (
            <button className="btn" onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}>
              Flip
            </button>
          ) : (
            <span style={{ width: 72 }} />
          )}
        </div>
      </div>
    </div>
  );
}
