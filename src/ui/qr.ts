// QR codes for pairing: draw one, and scan one with the camera. Browser only.
// Libraries (both loaded with dynamic import() so the hot-seat bundle does not carry them):
// `qrcode-generator` to encode, `jsqr` to decode where BarcodeDetector is missing.

/**
 * Draw `text` as a QR code (byte mode, error correction M) on a new canvas: dark modules
 * #1d2342 on white, a 4-module quiet zone, each module a whole number of pixels, total size
 * at most `sizePx` (CSS pixels; the backing store is not scaled up by devicePixelRatio).
 */
export async function drawQr(text: string, sizePx: number): Promise<HTMLCanvasElement> {
  const qrcode = (await import('qrcode-generator')).default;
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const module = qrModulePx(n, sizePx);
  const side = (n + 8) * module;
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  canvas.style.width = `${side}px`;
  canvas.style.height = `${side}px`;
  canvas.style.imageRendering = 'pixelated';
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, side, side);
  ctx.fillStyle = '#1d2342';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) ctx.fillRect((c + 4) * module, (r + 4) * module, module, module);
    }
  }
  return canvas;
}

/** Pure: whole pixels per module so that (modules + 8 quiet-zone modules) fit in `sizePx`; at least 1. */
export function qrModulePx(moduleCount: number, sizePx: number): number {
  return Math.max(1, Math.floor(sizePx / (moduleCount + 8)));
}
/** Decode a QR code from image pixels (jsqr). Returns its text or null. Used by the scanner and by tests. */
export async function decodeQrPixels(data: Uint8ClampedArray, width: number, height: number): Promise<string | null> {
  const jsQR = (await import('jsqr')).default;
  return jsQR(data, width, height)?.data ?? null;
}
/** The part of the Shape Detection API used here (missing from some DOM typings). */
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<ReadonlyArray<{ rawValue: string }>>;
}
declare const BarcodeDetector: (new (opts: { formats: string[] }) => BarcodeDetectorLike) | undefined;

export interface QrScanner {
  /** Stop the camera and remove the video element. Idempotent. */
  stop(): void;
}

/**
 * Open the camera (getUserMedia video, facingMode 'environment' preferred, falls back to any
 * camera) into a <video> appended to `parent` (playsinline, muted, mirrored only for a
 * front-facing camera is NOT needed), and scan about 8 times a second: BarcodeDetector with
 * formats ['qr_code'] if the browser has it, otherwise decodeQrPixels on a frame drawn to an
 * offscreen canvas (at most 640 px wide). Calls onText for every decoded text (the caller
 * decides whether it is a valid code and calls stop()). Rejects with an Error with a readable
 * message if there is no camera or permission is refused ("No camera found", "Camera
 * permission was refused", or on an insecure page "The camera needs an https page").
 */
export async function startQrScanner(parent: HTMLElement, onText: (text: string) => void): Promise<QrScanner> {
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (!md || typeof md.getUserMedia !== 'function') {
    throw new Error(window.isSecureContext ? 'No camera found' : 'The camera needs an https page');
  }
  let stream: MediaStream;
  try {
    try {
      stream = await md.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch (e) {
      if (isDenied(e)) throw e;
      stream = await md.getUserMedia({ video: true, audio: false });
    }
  } catch (e) {
    throw new Error(cameraErrorMessage(e));
  }

  const video = document.createElement('video');
  video.playsInline = true;
  video.muted = true;
  video.autoplay = true;
  video.setAttribute('playsinline', '');
  video.srcObject = stream;
  parent.appendChild(video);

  let stopped = false;
  let busy = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    if (timer !== null) clearInterval(timer);
    for (const t of stream.getTracks()) t.stop();
    video.srcObject = null;
    video.remove();
  };

  try {
    await video.play();
  } catch {
    // autoplay quirks: frames still arrive once the stream is attached
  }

  // Some browsers have BarcodeDetector without QR support (it throws or rejects): fall back to jsqr then.
  let detector: BarcodeDetectorLike | null = null;
  try {
    detector = typeof BarcodeDetector !== 'undefined' ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
  } catch {
    detector = null;
  }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const scan = async (): Promise<void> => {
    if (stopped || busy || video.readyState < 2 || video.videoWidth === 0) return;
    busy = true;
    try {
      let text: string | null = null;
      if (detector) {
        try {
          const found = await detector.detect(video);
          text = found[0]?.rawValue ?? null;
        } catch {
          detector = null; // not supported here: use jsqr from the next frame on
        }
      } else if (ctx) {
        const w = Math.min(640, video.videoWidth);
        const h = Math.max(1, Math.round((video.videoHeight * w) / video.videoWidth));
        canvas.width = w;
        canvas.height = h;
        ctx.drawImage(video, 0, 0, w, h);
        const img = ctx.getImageData(0, 0, w, h);
        text = await decodeQrPixels(img.data, w, h);
      }
      if (text !== null && text !== '' && !stopped) onText(text);
    } catch {
      // a bad frame: try the next one
    } finally {
      busy = false;
    }
  };
  timer = setInterval(() => void scan(), 125);
  return { stop };
}

function isDenied(e: unknown): boolean {
  const name = e instanceof DOMException ? e.name : '';
  return name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError';
}

function cameraErrorMessage(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return 'Camera permission was refused';
  if (name === 'SecurityError') return 'The camera needs an https page';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'No camera found';
  return 'No camera found';
}