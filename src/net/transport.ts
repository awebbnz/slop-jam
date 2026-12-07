// WebRTC data channel between two browsers on one LAN, paired by hand with two short codes
// (docs/05-networking.md). Browser only. No STUN or TURN servers: host candidates only.
// INTERFACE (director). Implementation: sub-agent task N4.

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

/**
 * Host side: new RTCPeerConnection({ iceServers: [] }), one data channel "game" (reliable,
 * ordered), createOffer, setLocalDescription, wait for ICE gathering (resolve on
 * iceGatheringState 'complete', on a null candidate, or 300 ms after the last candidate,
 * whichever comes first; 3 s cap), then code = encodeCode('offer', parseSdp(localDescription.sdp)).
 */
export function createHostLink(handlers: LinkHandlers): Promise<HostLink> {
  void handlers;
  throw new Error('not implemented');
}

/**
 * Guest side: decodeCode(offerCode) (must be an offer), setRemoteDescription(buildSdp(...)),
 * createAnswer, setLocalDescription, wait for gathering as above, code = the answer code.
 * The channel arrives through ondatachannel. Rejects with a readable Error on a bad code.
 */
export function createGuestLink(offerCode: string, handlers: LinkHandlers): Promise<Link> {
  void offerCode;
  void handlers;
  throw new Error('not implemented');
}
