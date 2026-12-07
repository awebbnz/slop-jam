// QR codes for pairing: draw one, and scan one with the camera. Browser only.
// INTERFACE (director). Implementation: sub-agent task N4.
// Libraries (both loaded with dynamic import() so the hot-seat bundle does not carry them):
// `qrcode-generator` to encode, `jsqr` to decode where BarcodeDetector is missing.

/**
 * Draw `text` as a QR code (byte mode, error correction M) on a new canvas: dark modules
 * #1d2342 on white, a 4-module quiet zone, each module a whole number of pixels, total size
 * at most `sizePx` (CSS pixels; the backing store is not scaled up by devicePixelRatio).
 */
export function drawQr(text: string, sizePx: number): Promise<HTMLCanvasElement> {
  void text;
  void sizePx;
  throw new Error('not implemented');
}

/** Decode a QR code from image pixels (jsqr). Returns its text or null. Used by the scanner and by tests. */
export function decodeQrPixels(data: Uint8ClampedArray, width: number, height: number): Promise<string | null> {
  void data;
  void width;
  void height;
  throw new Error('not implemented');
}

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
export function startQrScanner(parent: HTMLElement, onText: (text: string) => void): Promise<QrScanner> {
  void parent;
  void onText;
  throw new Error('not implemented');
}
