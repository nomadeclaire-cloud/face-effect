// Shared code for track.html (Chrome, sees the camera) and overlay.html (Studio link, draws effects only).

// ---------- effects ----------
export const FX = {
  blue:    { src: "effects/blue_heart.webm",    label: "파란 하트" },
  blossom: { src: "effects/blossom_heart.webm", label: "볼 하트" },
  tree:    { src: "effects/twinkle_tree.webm",  label: "트리" },
};
for (const k in FX) {
  const v = document.createElement("video");
  v.src = FX[k].src; v.loop = true; v.muted = true; v.playsInline = true; v.preload = "auto";
  FX[k].video = v; FX[k].until = 0; FX[k].start = 0;
}
export const FX_NAMES = Object.keys(FX);

export function trigger(name, durSec = 8) {
  const fx = FX[name]; if (!fx) return false;
  const now = performance.now();
  if (fx.until < now) { fx.start = now; try { fx.video.currentTime = 0; } catch {} }
  fx.until = now + durSec * 1000;
  fx.video.play().catch(() => {});
  return true;
}

// The six face points we need (MediaPipe face mesh indices) — this is all that travels between pages.
export const KEYS = [10, 152, 234, 454, 50, 280];
export function packFace(lm, w, h) {
  return { w, h, p: KEYS.map(i => [+lm[i].x.toFixed(4), +lm[i].y.toFixed(4)]) };
}
export function unpackFace(msg) {
  const lm = {}; KEYS.forEach((k, i) => (lm[k] = { x: msg.p[i][0], y: msg.p[i][1] })); return lm;
}

// map normalized source coords -> canvas pixels using "cover" fit (Studio's default fill)
export function makeMapper(cv, vw, vh, mirror) {
  vw = vw || 16; vh = vh || 9;
  const scale = Math.max(cv.width / vw, cv.height / vh);
  const dw = vw * scale, dh = vh * scale, ox = (cv.width - dw) / 2, oy = (cv.height - dh) / 2;
  return { dw, dh, ox, oy, pt: (x, y) => ({ x: ox + (mirror ? 1 - x : x) * dw, y: oy + y * dh }) };
}

const S = {};
function smooth(key, x, y, a = 0.45) {
  const p = S[key]; if (!p) return (S[key] = { x, y });
  p.x += (x - p.x) * a; p.y += (y - p.y) * a; return p;
}

function drawFx(ctx, fx, cx, cy, w, angle, alpha) {
  const v = fx.video; if (v.readyState < 2) return;
  const h = w * (v.videoHeight / v.videoWidth);
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(cx, cy); ctx.rotate(angle);
  ctx.drawImage(v, -w / 2, -h / 2, w, h); ctx.restore();
}
const easeOut = t => 1 - Math.pow(1 - t, 3);

// draw every active effect around the face `lm` (object keyed by mesh index)
export function drawEffects(ctx, lm, m, now) {
  const top = lm[10], chin = lm[152], L = lm[234], R = lm[454], lc = lm[50], rc = lm[280];
  const pL = m.pt(L.x, L.y), pR = m.pt(R.x, R.y);
  const faceW = Math.hypot(pR.x - pL.x, pR.y - pL.y);
  let angle = Math.atan2(pR.y - pL.y, pR.x - pL.x);
  if (pR.x < pL.x) angle += Math.PI;
  const A0 = smooth("ang", angle, 0, 0.35).x;
  const rt = { x: Math.cos(A0), y: Math.sin(A0) };
  const up = { x: Math.sin(A0), y: -Math.cos(A0) };
  const pTop = m.pt(top.x, top.y);
  const T = smooth("top", pTop.x, pTop.y);
  const FW = smooth("fw", faceW, 0).x;
  for (const k in FX) {
    const fx = FX[k]; if (fx.until < now) { if (!fx.video.paused) fx.video.pause(); continue; }
    const tIn = Math.min(1, (now - fx.start) / 300), tOut = Math.min(1, (fx.until - now) / 500);
    const a = Math.min(tIn, tOut), pop = 0.7 + 0.3 * easeOut(tIn);
    if (k === "blue") {
      const w = FW * 0.85 * pop, d = FW * 0.42;
      drawFx(ctx, fx, T.x + up.x * d, Math.max(T.y + up.y * d, w * 0.5), w, A0, a); // keep the whole heart on screen
    } else if (k === "blossom") {
      const pl = m.pt(lc.x, lc.y), pr = m.pt(rc.x, rc.y);
      const P = smooth("c1", pl.x, pl.y), Q = smooth("c2", pr.x, pr.y);
      const [lft, rgt] = (P.x - Q.x) * rt.x + (P.y - Q.y) * rt.y < 0 ? [P, Q] : [Q, P];
      const w = FW * 0.4 * pop, o = FW * 0.06;
      drawFx(ctx, fx, lft.x - rt.x * o, lft.y - rt.y * o, w, A0 - 0.25, a);
      drawFx(ctx, fx, rgt.x + rt.x * o, rgt.y + rt.y * o, w, A0 + 0.25, a);
    } else if (k === "tree") {
      const pc = m.pt(chin.x, chin.y); const C = smooth("chin", pc.x, pc.y);
      const cx = (T.x + C.x) / 2, cy = (T.y + C.y) / 2, w = FW * 0.85 * pop;
      drawFx(ctx, fx, cx + rt.x * FW * 1.05, cy + rt.y * FW * 1.05 + FW * 0.1, w, A0, a);
    }
  }
}

// ---------- room ----------
export function getRoom(params, create) {
  let room = (params.get("room") || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 24);
  if (room || !create) return room;
  try { room = localStorage.getItem("fx-room") || ""; } catch {}
  if (!room) {
    const a = "abcdefghjkmnpqrstuvwxyz23456789";
    room = Array.from(crypto.getRandomValues(new Uint8Array(10)), b => a[b % a.length]).join("");
    try { localStorage.setItem("fx-room", room); } catch {}
  }
  return room;
}

// ---------- link between the two pages ----------
// Prototype relay: a public MQTT broker over secure WebSocket (only 6 face points + gift names travel).
// BroadcastChannel also runs so two tabs of the same browser connect without the internet.
const BROKERS = ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt"];
export function connectLink(room, onMsg, onState = () => {}) {
  const base = "nomadfx/v1/" + room + "/";
  const bc = "BroadcastChannel" in window ? new BroadcastChannel("nomadfx-" + room) : null;
  if (bc) bc.onmessage = e => onMsg(e.data.t, e.data.d);
  const list = new URLSearchParams(location.search).get("broker") ? [new URLSearchParams(location.search).get("broker")] : BROKERS;
  let client = null, idx = 0, connected = false;
  function start() {
    if (!window.mqtt) { onState("nolib"); return; }
    const url = list[idx % list.length];
    onState("connecting");
    client = window.mqtt.connect(url, {
      clientId: "fx_" + Math.random().toString(36).slice(2, 10), clean: true,
      connectTimeout: 6000, reconnectPeriod: 0, keepalive: 20,
    });
    client.on("connect", () => { connected = true; onState("online"); client.subscribe(base + "#"); });
    client.on("message", (topic, buf) => {
      try { onMsg(topic.slice(base.length), JSON.parse(buf.toString())); } catch {}
    });
    const retry = () => {
      if (!client) return;
      const c = client; client = null; connected = false; try { c.end(true); } catch {}
      onState("offline"); idx++; setTimeout(start, 1500);
    };
    client.on("close", retry); client.on("error", retry);
  }
  start();
  return {
    send(t, d) {
      if (bc) bc.postMessage({ t, d });
      if (client && connected) client.publish(base + t, JSON.stringify(d), { qos: 0, retain: false });
    },
    get online() { return connected; },
  };
}
