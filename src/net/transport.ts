// WebRTC data channel between two browsers on one LAN, paired by hand with two short codes
// (docs/05-networking.md). Browser only. No STUN or TURN servers: host candidates only.

import { buildSdp, decodeCode, encodeCode, parseSdp, type SdpRole } from './sdp-codec';

export interface LinkHandlers {
  /** The data channel is open: messages can be sent. Called at most once. */
  onOpen(): void;
  /** One text message from the peer. */
  onMessage(text: string): void;
  /**
   * The link is gone for good. Called exactly once, when: the channel closes, the connection
   * state becomes 'failed' or 'closed', or close() is called locally... except that a local
   * close() does NOT call it. Never called before onOpen unless pairing itself fails
   * (connection state 'failed' before the channel opened).
   */
  onClose(): void;
}

export interface Link {
  /** This device's pairing code (the offer code for a host, the answer code for a guest). */
  readonly code: string;
  /** Send one text message. Silently dropped if the channel is not open. */
  send(text: string): void;
  /** Close the channel and the peer connection. Idempotent. Does not call onClose. */
  close(): void;
}

export interface HostLink extends Link {
  /**
   * Feed the guest's answer code. Rejects with an Error (short readable message) if the code
   * does not decode, is not an answer, or the browser refuses it. May be called again after a
   * rejection. The channel then opens by itself (onOpen).
   */
  acceptAnswer(code: string): Promise<void>;
}

const GATHER_CAP_MS = 3000;
const GATHER_QUIET_MS = 300;

/** Wait for ICE gathering: complete, a null candidate, or 300 ms after the last candidate (3 s cap). */
function waitForGathering(pc: RTCPeerConnection): Promise<void> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') {
      resolve();
      return;
    }
    let quiet: ReturnType<typeof setTimeout> | null = null;
    let cap: ReturnType<typeof setTimeout> | null = null;
    const done = (): void => {
      if (quiet !== null) clearTimeout(quiet);
      if (cap !== null) clearTimeout(cap);
      pc.removeEventListener('icegatheringstatechange', onState);
      pc.removeEventListener('icecandidate', onCandidate);
      resolve();
    };
    const onState = (): void => {
      if (pc.iceGatheringState === 'complete') done();
    };
    const onCandidate = (e: RTCPeerConnectionIceEvent): void => {
      if (!e.candidate) {
        done();
        return;
      }
      if (quiet !== null) clearTimeout(quiet);
      quiet = setTimeout(done, GATHER_QUIET_MS);
    };
    pc.addEventListener('icegatheringstatechange', onState);
    pc.addEventListener('icecandidate', onCandidate);
    cap = setTimeout(done, GATHER_CAP_MS);
  });
}

interface Core {
  readonly pc: RTCPeerConnection;
  /** Wire the data channel (host: created; guest: received). */
  attach(channel: RTCDataChannel): void;
  send(text: string): void;
  close(): void;
}

function makeCore(handlers: LinkHandlers): Core {
  const pc = new RTCPeerConnection({ iceServers: [] });
  let channel: RTCDataChannel | null = null;
  let closedLocally = false;
  let closeReported = false;
  let opened = false;

  const reportClose = (): void => {
    if (closedLocally || closeReported) return;
    closeReported = true;
    handlers.onClose();
  };
  const onState = (): void => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') reportClose();
  };
  pc.addEventListener('connectionstatechange', onState);

  return {
    pc,
    attach(ch) {
      channel = ch;
      ch.onopen = () => {
        if (opened || closedLocally) return;
        opened = true;
        handlers.onOpen();
      };
      ch.onmessage = (e: MessageEvent) => {
        if (closedLocally) return;
        if (typeof e.data === 'string') handlers.onMessage(e.data);
      };
      ch.onclose = reportClose;
      // The channel may already be open (guest side).
      if (ch.readyState === 'open') ch.onopen(new Event('open'));
    },
    send(text) {
      if (channel && channel.readyState === 'open') {
        try {
          channel.send(text);
        } catch {
          // dropped
        }
      }
    },
    close() {
      if (closedLocally) return;
      closedLocally = true;
      pc.removeEventListener('connectionstatechange', onState);
      if (channel) {
        channel.onopen = null;
        channel.onmessage = null;
        channel.onclose = null;
        try {
          channel.close();
        } catch {
          // ignore
        }
      }
      pc.close();
    },
  };
}

function localCode(pc: RTCPeerConnection, role: SdpRole): string {
  const sdp = pc.localDescription?.sdp;
  if (!sdp) throw new Error('Could not prepare the connection');
  return encodeCode(role, parseSdp(sdp));
}

/**
 * Host side: new RTCPeerConnection({ iceServers: [] }), one data channel "game" (reliable,
 * ordered), createOffer, setLocalDescription, wait for ICE gathering (resolve on
 * iceGatheringState 'complete', on a null candidate, or 300 ms after the last candidate,
 * whichever comes first; 3 s cap), then code = encodeCode('offer', parseSdp(localDescription.sdp)).
 */
export async function createHostLink(handlers: LinkHandlers): Promise<HostLink> {
  const core = makeCore(handlers);
  try {
    core.attach(core.pc.createDataChannel('game', { ordered: true }));
    await core.pc.setLocalDescription(await core.pc.createOffer());
    await waitForGathering(core.pc);
    const code = localCode(core.pc, 'offer');
    return {
      code,
      send: (text) => core.send(text),
      close: () => core.close(),
      async acceptAnswer(answerCode: string): Promise<void> {
        let decoded: ReturnType<typeof decodeCode>;
        try {
          decoded = decodeCode(answerCode);
        } catch (e) {
          throw e instanceof Error ? e : new Error('That code is not valid');
        }
        if (decoded.role !== 'answer') throw new Error('That is a host code, not an answer');
        try {
          await core.pc.setRemoteDescription({ type: 'answer', sdp: buildSdp('answer', decoded.info) });
        } catch {
          throw new Error('The browser did not accept that code');
        }
      },
    };
  } catch (e) {
    core.close();
    throw e;
  }
}

/**
 * Guest side: decodeCode(offerCode) (must be an offer), setRemoteDescription(buildSdp(...)),
 * createAnswer, setLocalDescription, wait for gathering as above, code = the answer code.
 * The channel arrives through ondatachannel. Rejects with a readable Error on a bad code.
 */
export async function createGuestLink(offerCode: string, handlers: LinkHandlers): Promise<Link> {
  let decoded: ReturnType<typeof decodeCode>;
  try {
    decoded = decodeCode(offerCode);
  } catch (e) {
    throw e instanceof Error ? e : new Error('That code is not valid');
  }
  if (decoded.role !== 'offer') throw new Error('That is an answer code, not a host code');
  const core = makeCore(handlers);
  try {
    core.pc.addEventListener('datachannel', (e: RTCDataChannelEvent) => core.attach(e.channel));
    try {
      await core.pc.setRemoteDescription({ type: 'offer', sdp: buildSdp('offer', decoded.info) });
    } catch {
      throw new Error('The browser did not accept that code');
    }
    await core.pc.setLocalDescription(await core.pc.createAnswer());
    await waitForGathering(core.pc);
    const code = localCode(core.pc, 'answer');
    return { code, send: (text) => core.send(text), close: () => core.close() };
  } catch (e) {
    core.close();
    throw e;
  }
}
