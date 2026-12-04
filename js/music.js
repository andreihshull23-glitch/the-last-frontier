// Synthesized music: a small step sequencer playing oscillators and noise, so the
// game ships no audio files. Four original pieces:
//   deck    Mercy Deck between runs: late-night jazz noir. Swung ride and brushes, a walking upright bass,
//           electric-piano stabs, a muted horn that wanders in every few bars, and a little record crackle.
//   run     districts and the Descent: a dark pulse that grows drums as a fight builds.
//   hollow  the Hollow: a drone, scattered chimes, a heartbeat when things come close.
//   boss    a floor boss or a chapter's target: fast, full drums, a lead line.
// `intensity` (0..1) adds layers; switching pieces waits for the next bar and crossfades.

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

// Chords are MIDI notes; the first is the root. Patterns are 16 steps per bar.
const TRACKS = {
  deck: {
    bpm: 92, swing: 0.34,   // offbeat eighths land a third of a sixteenth late: a lazy swing
    // Am9 | D9 | Fmaj7#11 | E7b9: voicings without roots (the bass has the root)
    chords: [[45, 60, 64, 67, 71], [50, 54, 57, 60, 64], [41, 57, 60, 64, 71], [40, 56, 59, 62, 65]],
    // a walking bass: four quarter notes a bar, the last one leaning into the next root
    walk: { notes: [[45, 48, 52, 51], [50, 54, 57, 42], [41, 45, 48, 39], [40, 44, 47, 44]], gain: 0.15, len: 0.42 },
    // ride: ding, ding-da, ding, ding-da (the "da" is a swung offbeat)
    ride: { steps: [0, 4, 6, 8, 12, 14], accent: [4, 12], gain: 0.016 },
    brush: { steps: [4, 12], gain: 0.028 },
    feather: { steps: [0, 8], gain: 0.05 },
    // electric-piano stabs on the offbeats, a different rhythm each bar
    comp: { patterns: [[6, 14], [2, 10, 11], [6], [3, 10]], gain: 0.03, len: 0.5 },
    // the horn: a muted trumpet that plays a phrase every other bar (steps, A-minor notes, lengths in sixteenths)
    horn: {
      every: 2, gain: 0.05,
      phrases: [
        [[0, 76, 3], [4, 74, 2], [6, 72, 2], [8, 69, 6]],
        [[2, 72, 2], [4, 74, 2], [6, 76, 2], [8, 79, 3], [12, 76, 4]],
        [[0, 81, 4], [6, 79, 2], [8, 76, 2], [10, 74, 6]],
        [[4, 68, 2], [6, 71, 2], [8, 74, 2], [10, 77, 4], [14, 76, 2]],
      ],
    },
    crackle: 0.012,
  },
  run: {
    bpm: 108,
    chords: [[50, 53, 57], [46, 50, 53], [43, 46, 50], [45, 49, 52]],   // Dm  Bb  Gm  A
    pad: 0.045, padCut: 700,
    bass: { steps: [0, 2, 4, 6, 8, 10, 12, 14], octs: [0, 0, 12, 0, 0, 12, 0, 12], oct: -24, gain: 0.11, len: 0.18, cut: [380, 1500] },
    arp: { from: 0.35, steps: [0, 3, 6, 9, 12, 14], order: [0, 1, 2, 1, 2, 0], oct: 12, gain: 0.026, type: 'square', len: 0.09 },
    kick: { from: 0.3, steps: [0, 8], full: [0, 4, 8, 12], fullFrom: 0.6, gain: 0.32 },
    snare: { from: 0.6, steps: [4, 12], gain: 0.11 },
    hats: { from: 0.45, steps: [2, 6, 10, 14], full: [0, 2, 4, 6, 8, 10, 12, 14], fullFrom: 0.75, gain: 0.02 },
  },
  hollow: {
    bpm: 68,
    chords: [[49, 52, 56, 61], [48, 52, 55, 60], [49, 53, 56, 60], [47, 51, 54, 59]],
    pad: 0.06, padCut: 520, padDetune: 22,
    bells: { steps: [0, 7, 11], scale: [61, 64, 66, 68, 71, 73], gain: 0.035 },
    kick: { from: 0.35, steps: [0, 3], gain: 0.22, soft: true },
  },
  boss: {
    bpm: 132,
    chords: [[52, 55, 59], [48, 52, 55], [50, 54, 57], [47, 51, 54]],   // Em  C  D  B
    pad: 0.04, padCut: 1200,
    bass: { steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], octs: [0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0, 0, 12, 0, 12], oct: -24, gain: 0.1, len: 0.1, cut: [600, 2200] },
    lead: { steps: [0, 3, 6, 8, 10, 12, 14], notes: [[0, 7, 12, 10, 7, 5, 3], [0, 4, 7, 12, 11, 7, 4], [2, 5, 9, 7, 5, 2, 0], [3, 6, 10, 15, 13, 10, 6]], oct: 12, gain: 0.045, len: 0.16 },
    kick: { from: 0, steps: [0, 4, 8, 12], gain: 0.36 },
    snare: { from: 0, steps: [4, 12], gain: 0.13 },
    hats: { from: 0, steps: [0, 2, 4, 6, 8, 10, 12, 14], full: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], fullFrom: 0.5, gain: 0.02 },
  },
};

export function createMusic(ctx, out, noise) {
  const bus = ctx.createGain();
  bus.gain.value = 0.8;
  bus.connect(out);
  // a dotted-eighth echo gives the arpeggios their space
  const delay = ctx.createDelay(1.5), fb = ctx.createGain(), wet = ctx.createGain(), dl = ctx.createBiquadFilter();
  dl.type = 'lowpass'; dl.frequency.value = 2400;
  fb.gain.value = 0.38; wet.gain.value = 0.32;
  delay.connect(dl); dl.connect(fb); fb.connect(delay); dl.connect(wet); wet.connect(bus);

  const voices = { current: null };   // { name, gain, bar, step, next }
  let want = null, intensity = 0, timer = null, pick = 1;
  const rand = () => { pick = (pick * 16807) % 2147483647; return pick / 2147483647; };

  function voiceGain() { const g = ctx.createGain(); g.gain.value = 0; g.connect(bus); return g; }

  function osc(dest, type, f, t, len, gain, { attack = 0.01, release = 0.12, detune = 0, cut = null, cutEnd = null, send = 0 } = {}) {
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = f; o.detune.value = detune;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.setValueAtTime(gain, t + Math.max(attack, len - release));
    g.gain.linearRampToValueAtTime(0, t + len);
    let node = o;
    if (cut) {
      const f2 = ctx.createBiquadFilter();
      f2.type = 'lowpass'; f2.Q.value = 4;
      f2.frequency.setValueAtTime(cut, t);
      if (cutEnd) f2.frequency.exponentialRampToValueAtTime(cutEnd, t + len);
      o.connect(f2); node = f2;
    }
    node.connect(g); g.connect(dest);
    if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s); s.connect(delay); }
    o.start(t); o.stop(t + len + 0.05);
  }
  function hit(dest, t, kind, gain) {
    if (kind === 'kick' || kind === 'softkick') {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(kind === 'softkick' ? 90 : 150, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
      g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + (kind === 'softkick' ? 0.5 : 0.32));
      o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.55);
      return;
    }
    const src = ctx.createBufferSource(); src.buffer = noise;
    const f = ctx.createBiquadFilter(), g = ctx.createGain();
    if (kind === 'hat') { f.type = 'highpass'; f.frequency.value = 7500; }
    else if (kind === 'ride') { f.type = 'bandpass'; f.frequency.value = 6200; f.Q.value = 1.4; }
    else if (kind === 'brush') { f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 0.5; }
    else if (kind === 'crackle') { f.type = 'highpass'; f.frequency.value = 2500; }
    else { f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.8; }
    const len = { hat: 0.045, ride: 0.42, brush: 0.26, crackle: 0.008 }[kind] ?? 0.16;
    if (kind === 'brush') { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.05); g.gain.exponentialRampToValueAtTime(0.001, t + len); }
    else { g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); }
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, Math.random() * 1.2, len + 0.02);
    if (kind === 'snare') osc(dest, 'triangle', 190, t, 0.09, gain * 0.6, { attack: 0.002, release: 0.08 });
    if (kind === 'ride') osc(dest, 'sine', 3150, t, 0.5, gain * 0.35, { attack: 0.001, release: 0.48 });   // the bell in the ride
  }
  /** A muted trumpet: a sawtooth through a narrow band, a soft swell and a slow vibrato that opens late in the note. */
  function horn(dest, f, t, len, gain) {
    const o = ctx.createOscillator(), lfo = ctx.createOscillator(), depth = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = f;
    lfo.frequency.value = 5.2; depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(f * 0.006, t + Math.min(len, 0.6));
    lfo.connect(depth); depth.connect(o.frequency);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1150; bp.Q.value = 2.2;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(1400, t); lp.frequency.linearRampToValueAtTime(2600, t + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.06); g.gain.setValueAtTime(gain * 0.85, t + Math.max(0.07, len - 0.12)); g.gain.linearRampToValueAtTime(0, t + len);
    o.connect(bp); bp.connect(lp); lp.connect(g); g.connect(dest);
    const s = ctx.createGain(); s.gain.value = 0.45; g.connect(s); s.connect(delay);
    o.start(t); lfo.start(t); o.stop(t + len + 0.05); lfo.stop(t + len + 0.05);
  }
  const has = (layer, step) => layer && intensity >= (layer.from ?? 0) && (layer.full && intensity >= layer.fullFrom ? layer.full : layer.steps).includes(step);

  /** Play one sixteenth of a piece at time t. */
  function step(v, t) {
    const tr = TRACKS[v.name], sixteenth = 60 / tr.bpm / 4, bar = sixteenth * 16;
    const chord = tr.chords[v.bar % tr.chords.length], root = chord[0];
    const dest = v.gain, s = v.step;
    if (tr.swing && s % 4 === 2) t += sixteenth * tr.swing;
    if (tr.walk && s % 4 === 0) {
      const n = tr.walk.notes[v.bar % tr.walk.notes.length][s / 4];
      // an upright bass: a soft triangle with a sine an octave down, plucked (fast attack, a slow fall)
      osc(dest, 'triangle', midi(n), t, tr.walk.len, tr.walk.gain, { attack: 0.006, release: 0.3, cut: 900, cutEnd: 300 });
      osc(dest, 'sine', midi(n - 12), t, tr.walk.len, tr.walk.gain * 0.6, { attack: 0.006, release: 0.3 });
    }
    if (tr.ride && tr.ride.steps.includes(s)) hit(dest, t, 'ride', tr.ride.gain * (tr.ride.accent.includes(s) ? 1.35 : 1));
    if (tr.brush && tr.brush.steps.includes(s)) hit(dest, t, 'brush', tr.brush.gain);
    if (tr.feather && tr.feather.steps.includes(s)) hit(dest, t, 'softkick', tr.feather.gain);
    if (tr.comp && tr.comp.patterns[v.bar % tr.comp.patterns.length].includes(s)) {
      // electric piano: a sine with a quiet bell overtone, each note of the voicing a hair apart
      chord.slice(1).forEach((n, i) => {
        osc(dest, 'sine', midi(n), t + i * 0.008, tr.comp.len, tr.comp.gain, { attack: 0.004, release: 0.4, send: 0.25 });
        osc(dest, 'sine', midi(n + 19), t + i * 0.008, 0.18, tr.comp.gain * 0.18, { attack: 0.002, release: 0.15 });
      });
    }
    if (tr.horn && v.bar % tr.horn.every === tr.horn.every - 1) {
      const ph = tr.horn.phrases[Math.floor(v.bar / tr.horn.every) % tr.horn.phrases.length];
      for (const [at, n, len] of ph) if (at === s) horn(dest, midi(n), t, len * sixteenth * 1.05, tr.horn.gain);
    }
    if (tr.crackle && rand() < 0.35) hit(dest, t + rand() * sixteenth, 'crackle', tr.crackle * (0.4 + rand()));
    if (s === 0 && tr.pad) {
      const open = tr.padCut * (1 + intensity * 0.8);
      for (const n of chord) for (const d of [-(tr.padDetune || 9), tr.padDetune || 9]) {
        osc(dest, 'sawtooth', midi(n), t, bar * 1.02, tr.pad / chord.length, { attack: bar * 0.3, release: bar * 0.35, detune: d, cut: open, cutEnd: open * 0.7 });
      }
    }
    if (tr.bass && tr.bass.steps.includes(s)) {
      const i = tr.bass.steps.indexOf(s), up = tr.bass.octs ? tr.bass.octs[i % tr.bass.octs.length] : 0;
      const [c0, c1] = tr.bass.cut || [500, 500];
      const len = tr.bass.len;
      osc(dest, 'sawtooth', midi(root + tr.bass.oct + up), t, len, tr.bass.gain, { attack: 0.005, release: 0.05, cut: c0 + (c1 - c0) * intensity, cutEnd: 160 });
    }
    if (tr.arp && intensity >= (tr.arp.from ?? 0) && tr.arp.steps.includes(s)) {
      const i = tr.arp.steps.indexOf(s), n = chord[tr.arp.order[i % tr.arp.order.length] % chord.length] + tr.arp.oct;
      osc(dest, tr.arp.type, midi(n), t, tr.arp.len, tr.arp.gain * (0.7 + intensity * 0.5), { attack: 0.004, release: 0.06, send: 0.6 });
    }
    if (tr.lead && tr.lead.steps.includes(s)) {
      const i = tr.lead.steps.indexOf(s), line = tr.lead.notes[v.bar % tr.lead.notes.length];
      osc(dest, 'sawtooth', midi(root + tr.lead.oct + line[i % line.length]), t, tr.lead.len, tr.lead.gain, { attack: 0.01, release: 0.05, cut: 2600, cutEnd: 1200, send: 0.35 });
    }
    if (tr.bells && tr.bells.steps.includes(s) && rand() < 0.7) {
      const n = tr.bells.scale[Math.floor(rand() * tr.bells.scale.length)];
      osc(dest, 'sine', midi(n + 12), t, 2.4, tr.bells.gain, { attack: 0.004, release: 2.2, send: 0.9 });
    }
    if (has(tr.kick, s)) hit(dest, t, tr.kick.soft ? 'softkick' : 'kick', tr.kick.gain);
    if (has(tr.snare, s)) hit(dest, t, 'snare', tr.snare.gain);
    if (has(tr.hats, s)) hit(dest, t, 'hat', tr.hats.gain * (0.6 + intensity * 0.6));
  }

  function tick() {
    const ahead = ctx.currentTime + 0.18;
    const v = voices.current;
    if (!v) {
      if (want) { voices.current = { name: want, gain: voiceGain(), bar: 0, step: 0, next: ctx.currentTime + 0.05 }; voices.current.gain.gain.setTargetAtTime(1, ctx.currentTime, 0.6); }
      return;
    }
    while (v.next < ahead) {
      // a change of piece waits for the end of a bar, then crossfades
      if (v.step === 0 && want !== v.name) {
        const old = v.gain;
        old.gain.setTargetAtTime(0, v.next, 0.5);
        setTimeout(() => old.disconnect(), 4000);
        if (!want) { voices.current = null; return; }
        v.name = want; v.gain = voiceGain(); v.bar = 0;
        v.gain.gain.setTargetAtTime(1, v.next, 0.5);
      }
      step(v, v.next);
      v.next += 60 / TRACKS[v.name].bpm / 4;
      v.step = (v.step + 1) % 16;
      if (v.step === 0) v.bar++;
    }
  }

  return {
    /** Which piece should play (null for silence), and how hard. */
    set(name, level = 0) {
      want = name && TRACKS[name] ? name : null;
      intensity += (Math.max(0, Math.min(1, level)) - intensity) * 0.35;
      if (!timer && want) timer = setInterval(tick, 50);
    },
    setVolume(v) { bus.gain.setTargetAtTime(Math.max(0, Math.min(1, v)) * 0.8, ctx.currentTime, 0.1); },
    stop() { want = null; },
    /** Schedule `seconds` of a piece from now, all at once (for tests with an OfflineAudioContext). */
    prerender(name, level, seconds) {
      intensity = level;
      const v = { name, gain: voiceGain(), bar: 0, step: 0, next: ctx.currentTime };
      v.gain.gain.value = 1;
      while (v.next < ctx.currentTime + seconds) {
        step(v, v.next);
        v.next += 60 / TRACKS[name].bpm / 4;
        v.step = (v.step + 1) % 16;
        if (v.step === 0) v.bar++;
      }
    },
  };
}
