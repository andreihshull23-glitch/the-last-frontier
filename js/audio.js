import { createMusic } from './music.js';

// Synthesized sound: every effect is built from noise and oscillators, so the
// game ships no audio files. Gunshots feed a short feedback delay for a canyon echo.

const MUTE_KEY = 'lf.muted';

function readMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function createAudio() {
  let ctx = null;
  let master = null;
  let echoSend = null;
  let noise = null;
  let muted = readMuted();
  const amb = { wind: null, windGain: null, drone: null, droneGain: null, filter: null, corruptGain: null };
  let music = null, musicVolume = 0.7;

  function unlock() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
    } catch {
      ctx = null;
      return;
    }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.75;
    master.connect(ctx.destination);

    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.27;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.32;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1500;
    echoSend = ctx.createGain();
    echoSend.gain.value = 0.4;
    echoSend.connect(delay);
    delay.connect(tone);
    tone.connect(feedback);
    feedback.connect(delay);
    tone.connect(master);

    noise = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    music = createMusic(ctx, master, noise);
    music.setVolume(musicVolume);

    // Ambience: wind through a slowly wandering low-pass, plus a drone that rises at night.
    amb.wind = ctx.createBufferSource();
    amb.wind.buffer = noise;
    amb.wind.loop = true;
    amb.filter = ctx.createBiquadFilter();
    amb.filter.type = 'lowpass';
    amb.filter.frequency.value = 420;
    amb.windGain = ctx.createGain();
    amb.windGain.gain.value = 0;
    amb.wind.connect(amb.filter);
    amb.filter.connect(amb.windGain);
    amb.windGain.connect(master);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain);
    lfoGain.connect(amb.filter.frequency);
    lfo.start();
    amb.wind.start();
    amb.droneGain = ctx.createGain();
    amb.droneGain.gain.value = 0;
    amb.droneGain.connect(master);
    for (const f of [55, 82.4, 110.6]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      o.connect(amb.droneGain);
      o.start();
    }
    // The Hollow's corruption: two detuned low tones beating against each other, and a whispering band of
    // noise that swells and fades, under everything while the Hollow is high or a corrupted blackout is on.
    amb.corruptGain = ctx.createGain();
    amb.corruptGain.gain.value = 0;
    amb.corruptGain.connect(master);
    for (const [f, type] of [[46.2, 'triangle'], [47.1, 'triangle'], [138.6, 'sine']]) {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.value = f;
      o.connect(amb.corruptGain); o.start();
    }
    const hiss = ctx.createBufferSource();
    hiss.buffer = noise; hiss.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass'; band.frequency.value = 2400; band.Q.value = 6;
    const swell = ctx.createGain();
    swell.gain.value = 0.25;
    const slfo = ctx.createOscillator(); slfo.frequency.value = 0.19;
    const slfoGain = ctx.createGain(); slfoGain.gain.value = 0.22;
    slfo.connect(slfoGain); slfoGain.connect(swell.gain); slfo.start();
    hiss.connect(band); band.connect(swell); swell.connect(amb.corruptGain); hiss.start();
  }

  function burst({ freq = 1000, q = 1, type = 'bandpass', dur = 0.2, gain = 0.5, attack = 0.002, echo = 0, when = 0, sweepTo }) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    if (echo > 0) {
      const send = ctx.createGain();
      send.gain.value = echo;
      g.connect(send);
      send.connect(echoSend);
    }
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  function tone({ type = 'sine', freq = 440, to, dur = 0.2, gain = 0.2, attack = 0.005, when = 0, echo = 0 }) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(master);
    if (echo > 0) {
      const send = ctx.createGain();
      send.gain.value = echo;
      g.connect(send);
      send.connect(echoSend);
    }
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  const SOUNDS = {
    precise: (v) => {
      burst({ freq: 1500, q: 0.7, dur: 0.24, gain: 0.85 * v, echo: 0.7 });
      tone({ freq: 150, to: 42, dur: 0.17, gain: 0.75 * v });
    },
    fan: (v) => {
      burst({ freq: 1800, q: 0.8, dur: 0.12, gain: 0.55 * v, echo: 0.45 });
      tone({ freq: 130, to: 48, dur: 0.1, gain: 0.45 * v });
    },
    shotgun: (v) => {
      burst({ freq: 850, q: 0.5, dur: 0.32, gain: 0.8 * v, echo: 0.55 * v });
      tone({ freq: 105, to: 38, dur: 0.22, gain: 0.55 * v });
    },
    rifle: (v) => {
      burst({ freq: 2700, q: 1.2, dur: 0.18, gain: 0.7 * v, echo: 0.9 * v });
      tone({ freq: 180, to: 60, dur: 0.1, gain: 0.3 * v });
    },
    smg: (v) => burst({ freq: 1700, q: 0.9, dur: 0.07, gain: 0.42 * v, echo: 0.25 * v }),
    smgShot: (v) => { burst({ freq: 1500, q: 0.8, dur: 0.06, gain: 0.5 * v, echo: 0.2 * v }); tone({ freq: 150, to: 70, dur: 0.05, gain: 0.2 * v }); },
    longShot: (v) => { burst({ freq: 900, q: 0.7, dur: 0.4, gain: 0.95 * v, echo: 1.2 * v }); tone({ freq: 110, to: 35, dur: 0.3, gain: 0.6 * v }); },
    pulse: (v) => tone({ type: 'sawtooth', freq: 1250, to: 380, dur: 0.11, gain: 0.13 * v }),
    pulseShot: (v) => { tone({ type: 'sawtooth', freq: 1500, to: 420, dur: 0.1, gain: 0.12 * v }); tone({ type: 'triangle', freq: 2400, to: 900, dur: 0.07, gain: 0.07 * v }); },
    overcharge: (v) => { tone({ type: 'sawtooth', freq: 300, to: 1800, dur: 0.12, gain: 0.14 * v }); tone({ type: 'sawtooth', freq: 1600, to: 120, dur: 0.45, gain: 0.2 * v }); burst({ freq: 700, q: 0.8, dur: 0.3, gain: 0.5 * v, echo: 0.8 * v }); },
    arcShot: (v) => { burst({ freq: 4200, q: 2.5, dur: 0.22, gain: 0.4 * v }); tone({ type: 'square', freq: 95, to: 60, dur: 0.25, gain: 0.1 * v }); },
    zap: (v) => burst({ freq: 5200, q: 3, dur: 0.1, gain: 0.22 * v }),
    pistol: (v) => burst({ freq: 2000, q: 1, dur: 0.12, gain: 0.45 * v, echo: 0.4 * v }),
    revolver: (v) => {
      burst({ freq: 1300, q: 0.8, dur: 0.18, gain: 0.6 * v, echo: 0.6 * v });
      tone({ freq: 140, to: 50, dur: 0.12, gain: 0.4 * v });
    },
    echoShot: (v) => burst({ freq: 2400, q: 3, dur: 0.22, gain: 0.3 * v, echo: 1.2 }),
    hit: (v) => burst({ freq: 380, q: 1.5, dur: 0.07, gain: 0.5 * v }),
    // the meat of a landed shot: a low thump under a short bright crack; heavier for big hits
    impact: (v, big) => {
      tone({ type: 'sine', freq: big ? 150 : 190, to: 45, dur: big ? 0.14 : 0.09, gain: (big ? 0.5 : 0.34) * v });
      burst({ freq: big ? 2200 : 3200, q: 1.2, dur: 0.035, gain: (big ? 0.42 : 0.3) * v });
    },
    impactBig: (v) => SOUNDS.impact(v, true),
    kill: (v) => {
      burst({ freq: 260, q: 1, dur: 0.16, gain: 0.5 * v });
      tone({ type: 'triangle', freq: 220, to: 110, dur: 0.18, gain: 0.12 * v });
    },
    hurt: () => {
      tone({ type: 'sawtooth', freq: 120, to: 60, dur: 0.2, gain: 0.22 });
      burst({ freq: 600, q: 0.8, dur: 0.12, gain: 0.4 });
    },
    dodge: () => burst({ freq: 700, sweepTo: 2200, q: 1.2, dur: 0.2, gain: 0.22 }),
    graze: () => burst({ freq: 3000, sweepTo: 1200, q: 4, dur: 0.12, gain: 0.15 }),
    reload: () => {
      tone({ type: 'square', freq: 2400, dur: 0.012, gain: 0.06 });
      tone({ type: 'square', freq: 1300, dur: 0.02, gain: 0.05, when: 0.03 });
    },
    dry: () => tone({ type: 'square', freq: 1800, dur: 0.012, gain: 0.07 }),
    loot: () => {
      tone({ freq: 660, dur: 0.1, gain: 0.13 });
      tone({ freq: 990, dur: 0.14, gain: 0.13, when: 0.08 });
    },
    alert: (v) => tone({ type: 'triangle', freq: 520, to: 790, dur: 0.12, gain: 0.12 * v }),
    flare: () => {
      burst({ freq: 900, sweepTo: 3200, q: 0.8, dur: 0.7, gain: 0.3 });
      burst({ freq: 400, q: 0.6, dur: 0.3, gain: 0.35, when: 0.7, echo: 0.8 });
    },
    bell: () => {
      tone({ freq: 880, dur: 1.5, gain: 0.16, attack: 0.002, echo: 0.3 });
      tone({ freq: 1318, dur: 1.1, gain: 0.07, attack: 0.002 });
    },
    extracted: () => [523.3, 659.3, 784, 1046.5].forEach((f, i) => tone({ type: 'triangle', freq: f, dur: 0.6, gain: 0.13, when: i * 0.12, echo: 0.3 })),
    death: () => {
      tone({ type: 'sawtooth', freq: 220, to: 50, dur: 1.8, gain: 0.16 });
      burst({ freq: 300, q: 0.5, dur: 0.9, gain: 0.3, echo: 0.6 });
    },
    clang: () => {
      tone({ type: 'square', freq: 190, to: 165, dur: 0.28, gain: 0.1 });
      burst({ freq: 3300, q: 3, dur: 0.2, gain: 0.32, echo: 0.6 });
    },
    echo: () => {
      tone({ freq: 220, dur: 2.4, gain: 0.07, attack: 0.9 });
      tone({ freq: 223.6, dur: 2.4, gain: 0.07, attack: 0.9 });
    },
    heal: () => tone({ freq: 440, to: 660, dur: 0.3, gain: 0.07 }),
    night: () => tone({ freq: 73.4, dur: 3.5, gain: 0.12, attack: 1.2 }),
    howl: () => tone({ type: 'triangle', freq: 330, to: 520, dur: 1.2, gain: 0.05, attack: 0.4, echo: 1 }),
    rifleShot: (v) => {
      burst({ freq: 2300, q: 0.9, dur: 0.3, gain: 0.9 * v, echo: 1.0 });
      tone({ freq: 190, to: 46, dur: 0.2, gain: 0.7 * v });
    },
    shotgunShot: (v) => {
      burst({ freq: 700, q: 0.4, dur: 0.42, gain: 1.0 * v, echo: 0.7 });
      tone({ freq: 95, to: 32, dur: 0.3, gain: 0.85 * v });
    },
    explosion: (v) => {
      burst({ freq: 240, q: 0.3, type: 'lowpass', dur: 0.9, gain: 1.0 * v, echo: 0.9 * v });
      tone({ freq: 70, to: 24, dur: 0.7, gain: 0.9 * v });
      burst({ freq: 2200, q: 0.6, dur: 0.14, gain: 0.5 * v });
    },
    fuse: (v) => burst({ freq: 5200, q: 2, dur: 0.35, gain: 0.12 * v }),
    throw: () => burst({ freq: 500, sweepTo: 1500, q: 1.4, dur: 0.16, gain: 0.16 }),
    swap: () => {
      tone({ type: 'square', freq: 900, dur: 0.02, gain: 0.05 });
      tone({ type: 'square', freq: 1500, dur: 0.02, gain: 0.05, when: 0.05 });
    },
    charge: (v) => tone({ type: 'sawtooth', freq: 90, to: 160, dur: 0.5, gain: 0.16 * v }),
    wake: (v) => tone({ type: 'triangle', freq: 700, to: 300, dur: 0.5, gain: 0.07 * v, echo: 1 }),
    boss: () => { tone({ type: 'sawtooth', freq: 70, to: 55, dur: 1.2, gain: 0.2, attack: 0.1 }); tone({ type: 'sawtooth', freq: 105, to: 82, dur: 1.2, gain: 0.12, attack: 0.1 }); },
    target: () => { tone({ type: 'triangle', freq: 1320, dur: 0.12, gain: 0.12 }); burst({ freq: 3000, q: 3, dur: 0.08, gain: 0.2 }); },
    step: (v) => burst({ freq: 260, q: 0.9, type: 'lowpass', dur: 0.07, gain: 0.1 * v }),
    door: () => burst({ freq: 300, q: 2, dur: 0.14, gain: 0.12 }),
    chapter: () => [392, 523.3, 659.3].forEach((f, i) => tone({ type: 'triangle', freq: f, dur: 0.9, gain: 0.1, when: i * 0.16, echo: 0.4 })),
    ui: () => tone({ type: 'triangle', freq: 620, dur: 0.05, gain: 0.05 }),
    alarm: (v = 1) => [0, 0.32, 0.64].forEach((w) => tone({ type: 'square', freq: 740, to: 520, dur: 0.24, gain: 0.05 * v, when: w })),
    cash: () => {
      tone({ type: 'triangle', freq: 1046, dur: 0.08, gain: 0.08 });
      tone({ type: 'triangle', freq: 1568, dur: 0.16, gain: 0.08, when: 0.06 });
    },

    // ---- WARDEN: the tower's voice is square waves, clipped and exact
    // surveillance: something has seen Rook. A scanning two-step up, thin and quick.
    detect: (v) => { tone({ type: 'square', freq: 1180, dur: 0.05, gain: 0.04 * v }); tone({ type: 'square', freq: 1770, dur: 0.07, gain: 0.04 * v, when: 0.06 }); },
    // the alert climbs a stage: as many rising pips as the stage, over a low square hum
    alertUp: (v, stage = 1) => {
      for (let i = 0; i <= stage; i++) tone({ type: 'square', freq: 440 * 2 ** (i * 4 / 12), dur: 0.09, gain: 0.05 * v, when: i * 0.1 });
      tone({ type: 'square', freq: 110, dur: 0.5 + stage * 0.12, gain: 0.035 * v, attack: 0.02 });
    },
    // ... and falls: two pips stepping down, softer
    alertDown: (v) => { tone({ type: 'square', freq: 660, dur: 0.08, gain: 0.035 * v }); tone({ type: 'square', freq: 440, dur: 0.12, gain: 0.03 * v, when: 0.1 }); },
    // the lockdown: a slow siren sweep under a held low note
    lockdown: () => {
      for (let i = 0; i < 2; i++) tone({ type: 'sawtooth', freq: 320, to: 520, dur: 0.7, gain: 0.05, when: i * 0.75, attack: 0.1 });
      tone({ type: 'square', freq: 73.4, dur: 1.6, gain: 0.04, attack: 0.2 });
    },
    // a system disrupted: the tower stutters, a bit-crushed fall
    disrupt: (v) => { for (let i = 0; i < 5; i++) tone({ type: 'square', freq: 900 - i * 140, dur: 0.035, gain: 0.05 * v, when: i * 0.045 }); burst({ freq: 180, q: 0.8, type: 'lowpass', dur: 0.3, gain: 0.2 * v, when: 0.2 }); },
    // Override: a fast rising handshake, then an accept chord
    overrideOn: (v) => {
      [523.3, 784, 1046.5, 1568].forEach((f, i) => tone({ type: 'square', freq: f, dur: 0.035, gain: 0.04 * v, when: i * 0.035 }));
      tone({ type: 'triangle', freq: 1318.5, dur: 0.25, gain: 0.06 * v, when: 0.16 }); tone({ type: 'triangle', freq: 1975.5, dur: 0.25, gain: 0.04 * v, when: 0.16 });
    },
    // refused: a low buzz
    denied: () => tone({ type: 'square', freq: 140, to: 120, dur: 0.18, gain: 0.05 }),
    // Overclock: a saw climbing under a doubled heartbeat
    ocRise: () => {
      tone({ type: 'sawtooth', freq: 110, to: 880, dur: 0.6, gain: 0.07, attack: 0.05 });
      for (const w of [0, 0.18]) tone({ type: 'sine', freq: 62, to: 40, dur: 0.12, gain: 0.3, when: 0.5 + w });
    },
    // the overclock is running out: three quick, rising warning pips
    ocWarn: () => [0, 0.16, 0.32].forEach((w, i) => tone({ type: 'square', freq: 1400 + i * 120, dur: 0.06, gain: 0.05, when: w })),
    // the crash: everything winds down
    ocCrash: () => { tone({ type: 'sawtooth', freq: 700, to: 60, dur: 0.9, gain: 0.08 }); burst({ freq: 1200, sweepTo: 200, q: 1, dur: 0.6, gain: 0.12 }); },
    // blackout: a whine falling away, then the thump of the breakers
    powerDown: (v) => { tone({ type: 'sine', freq: 880, to: 55, dur: 1.1, gain: 0.09 * v }); tone({ freq: 60, to: 30, dur: 0.4, gain: 0.35 * v, when: 0.9 }); burst({ freq: 300, q: 0.5, type: 'lowpass', dur: 0.3, gain: 0.3 * v, when: 0.9 }); },
    // power back: a hum coming up to pitch and a click
    powerUp: () => { tone({ type: 'sine', freq: 55, to: 440, dur: 0.7, gain: 0.07 }); tone({ type: 'square', freq: 2400, dur: 0.015, gain: 0.05, when: 0.7 }); },

    // ---- the Hollow: slow, detuned, never quite in tune with itself
    // a corrupted blackout, or something coming up the dead lines: a sour cluster and a breath
    corrupt: () => { for (const f of [207.7, 220, 233.1]) tone({ type: 'triangle', freq: f, to: f * 0.94, dur: 1.6, gain: 0.04, attack: 0.4, echo: 0.6 }); burst({ freq: 1800, q: 4, dur: 1.2, gain: 0.06, attack: 0.5 }); },
    // the echo's motif: three falling notes, the third flat, through the long delay
    echoMotif: (v) => [659.3, 587.3, 466.2].forEach((f, i) => tone({ type: 'sine', freq: f, dur: 0.5, gain: 0.05 * v, when: i * 0.22, attack: 0.04, echo: 1 })),
    // sync: two notes a little apart sliding into one, then a shimmer
    sync: () => {
      tone({ type: 'sine', freq: 392, to: 440, dur: 0.6, gain: 0.07, attack: 0.05 });
      tone({ type: 'sine', freq: 493.9, to: 440, dur: 0.6, gain: 0.07, attack: 0.05 });
      [880, 1318.5, 1760].forEach((f, i) => tone({ type: 'triangle', freq: f, dur: 0.5, gain: 0.035, when: 0.55 + i * 0.05, echo: 0.8 }));
    },
    // the Kickback loop catching a dodged hit
    kick: () => tone({ type: 'triangle', freq: 880, to: 1320, dur: 0.08, gain: 0.05 }),
  };

  return {
    unlock,
    play(name, volume = 1, arg) {
      if (!ctx || muted || volume <= 0.01) return;
      SOUNDS[name]?.(Math.min(1, volume), arg);
    },
    /** `corrupt` 0 to 1: how much of the Hollow's corruption is under the ambience. */
    setAmbience({ on = false, night = 0, hollow = false, corrupt = 0 } = {}) {
      if (!ctx) return;
      const t = ctx.currentTime;
      amb.windGain.gain.setTargetAtTime(on ? 0.05 + (hollow ? 0.02 : 0) : 0.015, t, 0.8);
      amb.droneGain.gain.setTargetAtTime(on ? night * 0.035 + (hollow ? 0.03 : 0) : 0, t, 1.2);
      amb.corruptGain.gain.setTargetAtTime(on ? Math.max(0, Math.min(1, corrupt)) * 0.05 : 0, t, 1.5);
    },
    /** The piece to play ('deck', 'run', 'hollow', 'boss' or null) and how intense. */
    setMusic(name, intensity = 0) { if (music) music.set(name, intensity); },
    setMusicVolume(v) { musicVolume = v; if (music) music.setVolume(v); },
    get muted() {
      return muted;
    },
    setMuted(on) {
      if (Boolean(on) !== muted) this.toggleMute();
    },
    toggleMute() {
      muted = !muted;
      try {
        localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
      } catch {
        // preference only
      }
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.75, ctx.currentTime, 0.05);
      return muted;
    },
  };
}
