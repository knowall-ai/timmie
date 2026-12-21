import { publicAiDisabled, publicLiveConfig } from '@/services/public-timmie/config';
import { globalLimit, guard, jsonError, logEvent, readJson } from '@/services/public-timmie/guard';
import {
  LiveError,
  createLiveCall,
  isAudioOnlyOffer,
  superviseLiveCall,
} from '@/services/public-timmie/live';
import { verifyPass, refundVoicePass, spendPass } from '@/services/public-timmie/pass';
import { registerCall } from '@/services/public-timmie/live-calls';
import { limiters, voiceCalls } from '@/services/public-timmie/rate-limit';
import { PASS_HEADER, PUBLIC_LIMITS } from '@/services/public-timmie/shared';

export const dynamic = 'force-dynamic';

/**
 * Starts a voice call with Ask Timmie on GPT-Live. The browser sends an audio-only WebRTC
 * offer (a data channel or video is refused, so it can send the session nothing but
 * microphone audio); the server creates the session with the fixed configuration and
 * returns only the SDP answer and an opaque call key for captions. The server watches the
 * call over the sideband and hangs up after five minutes, on anything unexpected, or when
 * the visitor goes. One call per IP, five at once.
 */
export async function POST(request: Request) {
  const checked = guard(request);
  if (!checked.ok) return checked.response;
  const pass = verifyPass(request.headers.get(PASS_HEADER), checked.ip, checked.userAgent);
  if (pass?.purpose !== 'voice') return jsonError(401, 'Please verify and try again.');
  const body = (await readJson(request, 24 * 1024)) as
    | { sdp?: unknown; greet?: unknown }
    | undefined;
  if (!isAudioOnlyOffer(body?.sdp)) return jsonError(400, 'Invalid request.');
  const sdp = body.sdp as string;

  const config = publicLiveConfig();
  if (publicAiDisabled() || !config) {
    return jsonError(503, "Timmie's voice isn't available on this site just now.");
  }
  const slot = voiceCalls.tryStart(checked.ip);
  if (slot === 'ip') {
    return jsonError(429, 'You already have a call with Timmie open. End it to start another.');
  }
  if (slot === 'global') {
    return jsonError(503, 'Timmie is on other calls. Please try again shortly, or type instead.');
  }
  const started = Date.now();
  if (pass.expires <= started || !spendPass(pass, 'voice', started)) {
    voiceCalls.end(checked.ip);
    return jsonError(401, 'Please verify and try again.');
  }
  const reservation = limiters.voice.hit(checked.ip, started);
  if (!reservation.ok) {
    refundVoicePass(pass);
    voiceCalls.end(checked.ip);
    return jsonError(429, 'Please try again later.', {
      'Retry-After': String(Math.ceil(reservation.retryAfterMs / 1000)),
    });
  }
  function refund() {
    if (checked.ok && pass) {
      refundVoicePass(pass);
      limiters.voice.refund(checked.ip, started);
    }
  }
  const busy = globalLimit(limiters.voiceGlobal);
  if (busy) {
    refund();
    voiceCalls.end(checked.ip);
    return busy;
  }

  let created = false;
  try {
    const { sessionId, answerSdp } = await createLiveCall(config, sdp);
    created = true;
    let end: (reason: string) => void = () => undefined;
    const call = registerCall(checked.ip, (reason) => end(reason));
    const supervised = superviseLiveCall(config, sessionId, {
      greet: body.greet !== false,
      onUpdate: call.publish,
    });
    end = supervised.end;
    logEvent({ kind: 'voice', ok: true, active: voiceCalls.active });
    void supervised.done.then((reason) => {
      voiceCalls.end(checked.ip);
      logEvent({ kind: 'voice-end', reason, seconds: Math.round((Date.now() - started) / 1000) });
    });
    return Response.json(
      { sdp: answerSdp, call: call.key, maxSeconds: PUBLIC_LIMITS.voiceMaxSeconds },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    // Keep the global attempt cap even if the upstream service fails.
    if (!created) refund();
    voiceCalls.end(checked.ip);
    logEvent({
      kind: 'voice',
      ok: false,
      status: err instanceof LiveError ? err.status : undefined,
    });
    return jsonError(502, 'Timmie could not pick up. Please try again, or type instead.');
  }
}
