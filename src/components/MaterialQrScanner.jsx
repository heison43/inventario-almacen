import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import jsQR from 'jsqr';
import { parseMaterialQr } from '../lib/materialQr.js';
import { QR_PREVIEW_ZOOM, qrFrameCrop, preferContinuousFocus } from '../lib/qrCamera.js';

export default function MaterialQrScanner({ onRead, onClose }) {
  const videoRef = useRef(null);
  const panelRef = useRef(null);
  const callbackRef = useRef(onRead);
  const acceptedRef = useRef(false);
  const [manual, setManual] = useState('');
  const [error, setError] = useState('');
  const [camera, setCamera] = useState(true);
  const [phase, setPhase] = useState('starting');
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
    panelRef.current?.scrollIntoView({block:'start',behavior:'instant'});
  }, []);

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
      if (video?.srcObject === stream) video.srcObject = null;
    }
    function fail(message){
      stop();
      if(!disposed){setError(message);setPhase('error');setCamera(false);}
    }
    function frame() {
      if (disposed || acceptedRef.current) { stop(); return; }
      try {
        if (video.readyState >= 2 && context) {
          const crop=qrFrameCrop(video.videoWidth,video.videoHeight);
          if(crop){
            if(canvas.width!==crop.size||canvas.height!==crop.size){canvas.width=crop.size;canvas.height=crop.size;}
            context.drawImage(video,crop.x,crop.y,crop.side,crop.side,0,0,crop.size,crop.size);
            const pixels=context.getImageData(0,0,crop.size,crop.size);
            const decoded=jsQR(pixels.data,crop.size,crop.size,{inversionAttempts:'dontInvert'});
            if(decoded?.data&&accept(decoded.data)){stop();return;}
          }
        }
      } catch {
        fail('No se pudo leer la cámara. Puedes reintentar o ingresar el código manualmente.');
        return;
      }
      timer = setTimeout(frame, 180);
    }
    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Cámara no disponible. Se requiere HTTPS y permisos.');
        if(!context)throw new Error('Lectura de imagen no disponible.');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (disposed || acceptedRef.current) { stop(); return; }
        video.srcObject = stream;
        await video.play();
        if (disposed || acceptedRef.current) { stop(); return; }
        setPhase('ready');
        void preferContinuousFocus(stream.getVideoTracks()[0]);
        frame();
      } catch (err) {
        fail('No se pudo abrir la cámara: '+err.message+'. Revisa los permisos o ingresa el código manualmente.');
      }
    }
    start();
    return () => { disposed = true; stop(); };
  }, [camera]);

  return (
    <section ref={panelRef} className="found-form qr-scanner" aria-label="Escáner de QR">
      <div className="qr-scanner-heading">
        <div><h3>Escanear etiqueta QR</h3><p>Centra un solo código dentro del recuadro.</p></div>
        <button type="button" className="icon-button qr-close" aria-label="Cerrar escáner" onClick={onClose}><X size={22}/></button>
      </div>
      {camera ? <>
        <div className="qr-preview">
          <video ref={videoRef} autoPlay playsInline muted style={{transform:'scale('+QR_PREVIEW_ZOOM+')'}}/>
          <div className="qr-guide" aria-hidden="true"><i/><i/><i/><i/></div>
          {phase==='starting'&&<div className="qr-starting" role="status">Abriendo cámara…</div>}
        </div>
        <p className="qr-hint">Acerca la etiqueta hasta que el QR se vea nítido. Lectura automática; no suma cantidades.</p>
      </> : <button type="button" className="primary-button" onClick={() => { setError('');setPhase('starting');setCamera(true); }}><Camera size={18}/> Reintentar cámara</button>}
      {error && <p role="alert" className="info-box">{error}</p>}
      <details className="qr-manual">
        <summary>Ingreso manual / escáner externo</summary>
        <form onSubmit={event => { event.preventDefault(); accept(manual); }}>
          <label>Código o texto completo de la etiqueta<input value={manual} onChange={event => setManual(event.target.value)} placeholder="Escáner externo o ingreso manual" autoComplete="off" /></label>
          <button type="submit" className="secondary-button" disabled={!manual.trim()}>Buscar material</button>
        </form>
      </details>
    </section>
  );
}
