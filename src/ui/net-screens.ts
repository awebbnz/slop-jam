// Two-device mode screens: the pairing wizard, "waiting for the other player" cards, notices
// and the connection chip. Dumb DOM views in the style of src/ui/screens.ts: they render what
// they are given and report through callbacks. No WebRTC here: the app passes functions in.
// INTERFACE (director). Implementation: sub-agent task N4.
import type { Role } from '../net/protocol';

export interface PairingOptions {
  readonly role: Role;
  /** Nickname to prefill. */
  readonly name: string;
  /** Guest only: an offer code that came with a join link; the wizard starts at "show the answer". */
  readonly offerCode: string | null;
  /** True when re-pairing a match in progress (changes the heading only). */
  readonly resume: boolean;
  /** `${joinUrlBase}${code}` is the join link the host's QR code holds (ends with JOIN_HASH). */
  readonly joinUrlBase: string;
}

export interface PairingCallbacks {
  /** Host: make the offer code (called once when the wizard opens). */
  createOffer(): Promise<string>;
  /** Host: the guest's answer was scanned or pasted. Rejects with a readable Error if it is bad. */
  acceptAnswer(code: string): Promise<void>;
  /** Guest: the host's offer was scanned, pasted or came with the link. Resolves to the answer code. */
  acceptOffer(code: string): Promise<string>;
  /** The nickname field changed (trimmed, at most 16 chars). */
  onName(name: string): void;
  /** Back button or Esc. */
  onCancel(): void;
}

export interface NoticeButton {
  readonly label: string;
  readonly primary?: boolean;
  onClick(): void;
}

export interface NetScreens {
  /**
   * Full-screen pairing wizard (hides any other net screen).
   * Host: nickname field; step 1 "Show this to the other device": the QR of the join link, the
   *   link in a read-only field with Copy link, the bare code with Copy code; step 2 "Then
   *   scan their answer": Scan with camera, or a paste field with Connect. A status line shows
   *   progress and errors ("Connecting...", the Error message of a rejected acceptAnswer).
   * Guest: nickname field; step 1 (skipped when offerCode is given): Scan with camera, or a
   *   paste field with Join; step 2 "Show this to the host": the QR of the answer code, the code
   *   with Copy code, and the status "Waiting for the host to scan it...".
   * The app calls hide() when the channel opens.
   * Test hooks (data-net attributes): "name" (input), "code" (the read-only field holding this
   * device's bare code), "paste" (the input for the other device's code), "go" (Connect / Join),
   * "scan" (the camera button), "status" (the status line), "cancel".
   */
  showPairing(opts: PairingOptions, cb: PairingCallbacks): void;
  /** A small centred card over the board with a spinner: e.g. "Waiting for Bob", "They are still setting up". */
  showWaiting(title: string, detail?: string): void;
  /** A centred card with a heading, text and buttons (connection lost, opponent left, errors). */
  showNotice(title: string, text: string, buttons: readonly NoticeButton[]): void;
  /** Hide the wizard, waiting card or notice (not the chip). Stops a running camera. */
  hide(): void;
  /**
   * The connection chip, top centre below the top bar area (data-net="chip"): null hides it.
   * state 'ok' green dot, 'weak' yellow dot (no answer for a few seconds), 'down' red dot.
   */
  setChip(chip: { readonly text: string; readonly state: 'ok' | 'weak' | 'down' } | null): void;
  /** True while the wizard, a waiting card or a notice is shown. */
  readonly visible: boolean;
  dispose(): void;
}

export function createNetScreens(root: HTMLElement): NetScreens {
  void root;
  throw new Error('not implemented');
}
