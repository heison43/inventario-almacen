import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import jsQR from 'jsqr';
import { parseMaterialQr } from '../lib/materialQr.js';
import { QR_PREVIEW_ZOOM, qrFrameCrop, cameraConstraints, cameraChoices, configureFocus, requestFocus, focusModes } from '../lib/qrCamera.js';

// Retain an explicitly chosen camera for successive scans in this session.
let preferredDevice='';
export default function MaterialQrScanner({ onRead, onClose }) {
  const videoRef = useRef(null);
  const panelRef = useRef(null);
  const callbackRef = useRef(onRead);
  const acceptedRef = useRef(false);
  const [manual, setManual] = useState('');
  const [error, setError] = useState('');
  const [camera, setCamera] = useState(true);
  const [phase, setPhase] = useState('starting');
  const [deviceId,setDeviceId]=useState(preferredDevice);
  const [devices,setDevices]=useState([]);
  const [actualDevice,setActualDevice]=useState('');
  const [focusStatus,setFocusStatus]=useState('');
  const focusAction=useRef(null);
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
    let focusTimer;
    let focusing=false;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    function stop() {
      clearTimeout(timer);
      clearTimeout(focusTimer);
      stream?.getTracks().forEach(track => track.stop());
      if (video?.srcObject === stream) video.srcObject = null;
    }
    function fail(message){
      stop();
      if(!disposed){setError(message);setPhase('error');setCamera(false);}
    }
    async function tuneFocus(manual=false) {
      const track=stream?.getVideoTracks()[0];
      if(!track||disposed||acceptedRef.current||focusing)return;
      focusing=true;
      setFocusStatus('Ajustando enfoque…');
      try {
        // A deliberate retry uses a single autofocus sweep when available.
        if(manual&&focusModes(track).includes('single-shot')){
          await requestFocus(track,'single-shot');
          if(disposed||acceptedRef.current)return;
          await new Promise(resolve=>setTimeout(resolve,600));
          if(disposed||acceptedRef.current)return;
        }
        const mode=await configureFocus(track);
        if(disposed||acceptedRef.current)return;
        setFocusStatus(mode==='continuous'?'Enfoque continuo solicitado y confirmado por la cámara':mode==='single-shot'?'Enfoque automático puntual':'Enfoque predeterminado del dispositivo');
        if(!manual&&mode!=='continuous'){
          focusTimer=setTimeout(()=>{void tuneFocus(true);},2200);
        }
      } finally { focusing=false; }
    }
    focusAction.current=()=>{clearTimeout(focusTimer);void tuneFocus(true);};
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
        setPhase('starting');
        setFocusStatus('');
        try { stream=await navigator.mediaDevices.getUserMedia(cameraConstraints(deviceId)); }
        catch(err){
          if(!deviceId||disposed||!['OverconstrainedError','NotFoundError'].includes(err.name))throw err;
          preferredDevice='';
          stream=await navigator.mediaDevices.getUserMedia(cameraConstraints());
        }
        if (disposed || acceptedRef.current) { stop(); return; }
        video.srcObject = stream;
        await video.play();
        if (disposed || acceptedRef.current) { stop(); return; }
        setPhase('ready');
        const track=stream.getVideoTracks()[0];
        setActualDevice(track.getSettings?.().deviceId||deviceId);
        void tuneFocus();
        frame();
        // Enumerate only after permission; never upload camera identifiers.
        navigator.mediaDevices.enumerateDevices?.().then(list=>{
          if(!disposed&&!acceptedRef.current)setDevices(cameraChoices(list));
        }).catch(()=>{});
      } catch (err) {
        fail('No se pudo abrir la cámara: '+err.message+'. Revisa los permisos o ingresa el código manualmente.');
      }
    }
    start();
    return () => { disposed = true; focusAction.current=null; stop(); };
  }, [camera,deviceId]);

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
        <p className="qr-hint">Centra el QR y mantén una distancia en la que se vea nítido. Lectura automática; no suma cantidades.</p>
        {phase==='ready'&&<div className="qr-hint"><small role="status">{focusStatus}</small><div className="button-row" style={{justifyContent:'center',marginTop:6}}><button type="button" className="secondary-button" onClick={()=>focusAction.current?.()}>Reenfocar</button></div></div>}
        {devices.length>1&&<details className="qr-manual"><summary>Elegir cámara</summary><label>Cámara del dispositivo<select value={actualDevice||deviceId} onChange={e=>{preferredDevice=e.target.value;setDeviceId(e.target.value);setCamera(true);setError('');}}><option value="" disabled>Cámara automática</option>{devices.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}</select></label><small>Si la etiqueta sigue borrosa, prueba otra cámara trasera.</small></details>}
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
