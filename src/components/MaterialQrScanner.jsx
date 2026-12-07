import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import jsQR from 'jsqr';
import { parseMaterialQr } from '../lib/materialQr.js';

export default function MaterialQrScanner({ onRead, onClose }) {
  const videoRef = useRef(null);
  const callbackRef = useRef(onRead);
  const acceptedRef = useRef(false);
  const [manual, setManual] = useState('');
  const [error, setError] = useState('');
  const [camera, setCamera] = useState(false);
  callbackRef.current = onRead;

  function accept(raw) {
    if (acceptedRef.current) return false;
    try {
      const label = parseMaterialQr(raw);
      acceptedRef.current = true;
      callbackRef.current(label);
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  }

  useEffect(() => {
    if (!camera) return;
    let disposed = false;
    let stream;
    let timer;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    function stop() {
      clearTimeout(timer);
      stream?.getTracks().forEach(track => track.stop());
      if (video) video.srcObject = null;
    }
    function frame() {
      if (disposed || acceptedRef.current) { stop(); return; }
      try {
        if (video.readyState >= 2 && video.videoWidth && context) {
          const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
          const width = Math.round(video.videoWidth * scale);
          const height = Math.round(video.videoHeight * scale);
          canvas.width = width;
          canvas.height = height;
          context.drawImage(video, 0, 0, width, height);
          const pixels = context.getImageData(0, 0, width, height);
          const decoded = jsQR(pixels.data, width, height, { inversionAttempts: 'dontInvert' });
          if (decoded?.data && accept(decoded.data)) { stop(); return; }
        }
      } catch (err) {
        if (!disposed) setError('No se pudo leer la cámara. Usa el ingreso manual.');
        stop();
        return;
      }
      timer = setTimeout(frame, 180);
    }
    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Cámara no disponible. Se requiere HTTPS y permisos.');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
        if (disposed) { stop(); return; }
        video.srcObject = stream;
        await video.play();
        if (!disposed) frame();
      } catch (err) {
        stop();
        if (!disposed) setError('No se pudo abrir la cámara: ' + err.message + '. Puedes ingresar el código manualmente.');
      }
    }
    start();
    return () => { disposed = true; stop(); };
  }, [camera]);

  return (
    <section className="found-form" aria-label="Escáner de QR">
      <div className="section-title compact">
        <div><h3>Escanear etiqueta de material</h3><p>Lectura local. No suma cantidades automáticamente.</p></div>
        <button type="button" className="icon-button" aria-label="Cerrar escáner" onClick={onClose}><X size={18}/></button>
      </div>
      {camera ? <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', maxWidth: 480, maxHeight: 300, objectFit: 'contain', background: '#111', borderRadius: 8 }} /> : <button type="button" className="primary-button" onClick={() => { setError(''); setCamera(true); }}><Camera size={18}/> Activar cámara</button>}
      <form onSubmit={event => { event.preventDefault(); accept(manual); }}>
        <label>Código o texto completo de la etiqueta<input value={manual} onChange={event => setManual(event.target.value)} placeholder="Escáner externo o ingreso manual" autoComplete="off" /></label>
        <button type="submit" className="secondary-button" disabled={!manual.trim()}>Buscar material</button>
      </form>
      {error && <p role="alert" className="info-box">{error}</p>}
    </section>
  );
}
