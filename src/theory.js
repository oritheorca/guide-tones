// Core music theory engine: chord parsing, ii-V-I detection, voice-leading optimisation.
// No dependencies — pure functions so it can be unit-tested in Node and shipped to the browser.

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

// Degree -> semitone interval. Chord "families" keyed by iReal quality suffix.
// The degree labels matter: the voice-leading weights are keyed off them.
const FAMILIES = [
  // order matters — longest / most specific suffixes first
  { m: /^\^7?/, deg: { 1: 0, 3: 4, 5: 7, 7: 11 }, name: 'maj7' },
  { m: /^-\^7?/, deg: { 1: 0, 3: 3, 5: 7, 7: 11 }, name: 'minMaj7' },
  { m: /^-6/, deg: { 1: 0, 3: 3, 5: 7, 6: 9 }, name: 'min6' },
  { m: /^-7?/, deg: { 1: 0, 3: 3, 5: 7, 7: 10 }, name: 'min7' },
  { m: /^h7?/, deg: { 1: 0, 3: 3, 5: 6, 7: 10 }, name: 'min7b5' },
  { m: /^o7?/, deg: { 1: 0, 3: 3, 5: 6, 7: 9 }, name: 'dim7' },
  { m: /^\+/, deg: { 1: 0, 3: 4, 5: 8 }, name: 'aug' },
  { m: /^6/, deg: { 1: 0, 3: 4, 5: 7, 6: 9 }, name: 'maj6' },
  { m: /^7?sus/, deg: { 1: 0, 4: 5, 5: 7, 7: 10 }, name: '7sus' },
  { m: /^7/, deg: { 1: 0, 3: 4, 5: 7, 7: 10 }, name: 'dom7' },
];

const ALTERATIONS = {
  b9: [9, 1], '#9': [9, 3], '#11': [11, 6], b5: [5, 6],
  '#5': [5, 8], b13: [13, 8], 13: [13, 9], 11: [11, 5], 9: [9, 2],
};

/**
 * Parse an iReal chord symbol into root pitch-class + degree map.
 * Returns null for rests / unparseable tokens.
 */
export function parseChord(symbol) {
  if (!symbol) return null;
  const m = /^([A-G])([b#]?)(.*)$/.exec(symbol.trim());
  if (!m) return null;

  const [, letter, accidental, rest] = m;
  let root = PC[letter];
  if (accidental === 'b') root = (root + 11) % 12;
  if (accidental === '#') root = (root + 1) % 12;

  // Split off any slash bass before quality matching.
  const [qualityRaw, bassRaw] = rest.split('/');
  let quality = qualityRaw;

  let family = FAMILIES.find((f) => f.m.test(quality));
  // A bare root (e.g. "C") is a major triad.
  if (!family) family = { deg: { 1: 0, 3: 4, 5: 7 }, name: 'maj' };
  else quality = quality.replace(family.m, '');

  const degrees = { ...family.deg };

  // Apply alterations / extensions, longest token first so "#11" beats "11".
  const tokens = Object.keys(ALTERATIONS).sort((a, b) => b.length - a.length);
  let remaining = quality;
  for (const tok of tokens) {
    if (remaining.includes(tok)) {
      const [deg, semi] = ALTERATIONS[tok];
      degrees[deg] = semi;
      remaining = remaining.replace(tok, '');
    }
  }
  if (/alt/.test(remaining)) {
    Object.assign(degrees, { 9: 1, 11: 6, 13: 8 });
  }

  let bass = null;
  if (bassRaw) {
    const bm = /^([A-G])([b#]?)/.exec(bassRaw);
    if (bm) {
      bass = PC[bm[1]];
      if (bm[2] === 'b') bass = (bass + 11) % 12;
      if (bm[2] === '#') bass = (bass + 1) % 12;
    }
  }

  return { symbol, root, quality: family.name, degrees, bass };
}

const isMinor7 = (c) => c && c.quality === 'min7';
const isHalfDim = (c) => c && c.quality === 'min7b5';
const isDom = (c) => c && (c.quality === 'dom7' || c.quality === '7sus');
const isMajorTonic = (c) => c && (c.quality === 'maj7' || c.quality === 'maj6' || c.quality === 'maj');
const isMinorTonic = (c) => c && ['min7', 'min6', 'minMaj7', 'min'].includes(c.quality);

const up = (a, b, n) => (a + n) % 12 === b; // is b `n` semitones above a?

/**
 * Find ii-V-I cadences in a chord sequence.
 * Detects major and minor cadences, unresolved ii-Vs, and tritone-sub Vs.
 * Returns [{ start, end, type, key }] with indices into `chords`.
 */
// Unresolved ii-Vs are on by default: jazz is dense with them and seeing them
// is the point. The overlap dedupe below still stops one span reporting twice.
export function findCadences(chords, { includeUnresolved = true } = {}) {
  const found = [];

  for (let i = 0; i < chords.length - 1; i++) {
    const [ii, V, I] = [chords[i], chords[i + 1], chords[i + 2]];
    if (!ii || !V) continue;

    const twoFive = (isMinor7(ii) || isHalfDim(ii)) && isDom(V);
    if (!twoFive) continue;

    // V may be a normal fifth-down, or a tritone substitution (bII of target).
    const normal = up(ii.root, V.root, 5);
    const tritone = up(ii.root, V.root, 11);
    if (!normal && !tritone) continue;

    const target = normal ? (V.root + 5) % 12 : (V.root + 11) % 12;
    const resolves = I && I.root === target && (isMajorTonic(I) || isMinorTonic(I));
    if (!resolves && !includeUnresolved) continue;

    let type;
    if (resolves) type = isMinorTonic(I) && isHalfDim(ii) ? 'minor' : 'major';
    else type = 'unresolved';
    if (tritone) type += '-tritone';

    found.push({
      start: i,
      end: resolves ? i + 2 : i + 1,
      type,
      key: target,
      // Resolved cadences outrank bare ii-Vs; plain V outranks a tritone reading
      // of the same span, so we don't report both for one pair of chords.
      score: (resolves ? 10 : 0) + (normal ? 1 : 0),
    });
  }

  // Greedily keep the highest-scoring cadences, dropping any that overlap one
  // already kept. Without this, a single span reports as both major and
  // major-tritone, and every descending-fourth pair lights up as a ii-V.
  found.sort((a, b) => b.score - a.score || a.start - b.start);
  const kept = [];
  const taken = new Set();
  for (const c of found) {
    let clash = false;
    for (let k = c.start; k <= c.end; k++) if (taken.has(k)) clash = true;
    if (clash) continue;
    for (let k = c.start; k <= c.end; k++) taken.add(k);
    kept.push(c);
  }
  return kept.sort((a, b) => a.start - b.start).map(({ score, ...c }) => c);
}

/** The midi note with pitch class `pc` nearest to `ref`. */
function nearestMidi(pc, ref) {
  let best = null;
  for (const cand of [ref - (((ref % 12) - pc + 12) % 12),
                      ref + ((pc - (ref % 12) + 12) % 12)]) {
    if (best == null || Math.abs(cand - ref) < Math.abs(best - ref)) best = cand;
  }
  return best;
}

/** The two guide tones of a chord, with fallbacks for triads/6ths/sus. */
function guidePair(chord) {
  const v = chordVoicing(chord);
  let g = v.filter((x) => x.guide);
  if (g.length < 2) {
    // The 6th stands in for a missing 7th (6 chords), the 4th for a missing
    // 3rd (sus chords); the 5th is a last resort. Order matters: falling back
    // to the 5th when a 6th exists breaks the stepwise motion of the line.
    const extra = [6, 4, 5]
      .map((d) => v.find((x) => !x.guide && x.degree === d))
      .filter(Boolean);
    g = g.concat(extra).slice(0, 2);
  }
  return g;
}

/**
 * Two smooth guide-tone lines through the changes. Each chord contributes its
 * 3rd and 7th; per chord we pick the octave of each tone, and which voice each
 * tone belongs to, so that neither voice moves more than it has to. This is
 * what makes the display alternate 3-over-7 / 7-over-3 the way a player would.
 */
export function guideToneVoices(chords) {
  const out = [];
  let prev = null;

  for (const chord of chords) {
    if (!chord) { out.push([]); continue; }
    const pair = guidePair(chord);
    if (!pair.length) { out.push([]); prev = null; continue; }

    let placed;
    if (pair.length === 1) {
      const ref = prev ? prev[0].midi : 64;
      placed = [{ ...pair[0], midi: nearestMidi(pair[0].pc, ref) }];
    } else if (!prev || prev.length < 2) {
      // Seed both voices near the middle of the staff.
      const options = [[0, 1], [1, 0]].map(([a, b]) => {
        const lo = nearestMidi(pair[a].pc, 62);
        let hi = nearestMidi(pair[b].pc, 67);
        if (hi <= lo) hi += 12;
        return { cost: Math.abs(lo - 62) + Math.abs(hi - 67),
                 placed: [{ ...pair[a], midi: lo }, { ...pair[b], midi: hi }] };
      });
      placed = options.sort((x, y) => x.cost - y.cost)[0].placed;
    } else {
      // Try both tone-to-voice assignments and keep the smoother one.
      const options = [[0, 1], [1, 0]].map(([a, b]) => {
        const m1 = nearestMidi(pair[a].pc, prev[0].midi);
        const m2 = nearestMidi(pair[b].pc, prev[1].midi);
        return { cost: Math.abs(m1 - prev[0].midi) + Math.abs(m2 - prev[1].midi),
                 placed: [{ ...pair[a], midi: m1 }, { ...pair[b], midi: m2 }] };
      });
      placed = options.sort((x, y) => x.cost - y.cost)[0].placed;
      if (placed.length === 2 && placed[0].midi === placed[1].midi) placed[1].midi += 12;
    }

    prev = placed;
    out.push(placed.map((p) => ({ ...p, name: midiToName(p.midi, chord) })));
  }
  return out;
}

/** Transpose a parsed chord by `n` semitones. Roots are pitch classes, so this is cheap. */
export function transposeChord(chord, n) {
  if (!chord) return chord;
  return {
    ...chord,
    root: (((chord.root + n) % 12) + 12) % 12,
    bass: chord.bass == null ? null : (((chord.bass + n) % 12) + 12) % 12,
  };
}

const NAME_TO_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** Semitone distance from a written key (e.g. "Bb", "G-") to a target key. */
export function keyDistance(fromKey, toKey) {
  const pc = (k) => {
    const m = /^([A-G])([b#]?)/.exec(k.trim());
    if (!m) return 0;
    let v = NAME_TO_PC[m[1]];
    if (m[2] === 'b') v = (v + 11) % 12;
    if (m[2] === '#') v = (v + 1) % 12;
    return v;
  };
  return (((pc(toKey) - pc(fromKey)) % 12) + 12) % 12;
}

// Voice-leading preference: guide tones (3rd, 7th) are free; colour tones cost a
// little; root and 5th cost most because they say least about the harmony.
const DEGREE_COST = { 3: 0, 7: 0, 6: 0.5, 9: 1.5, 13: 1.5, 11: 2.5, 5: 2.5, 1: 3, 4: 1.5 };

function candidates(chord, lo, hi) {
  const out = [];
  for (const [deg, semi] of Object.entries(chord.degrees)) {
    const cost = DEGREE_COST[deg] ?? 2;
    const pc = (chord.root + semi) % 12;
    for (let midi = lo; midi <= hi; midi++) {
      if (midi % 12 === pc) out.push({ midi, degree: Number(deg), toneCost: cost });
    }
  }
  return out;
}

/** Movement penalty: stepwise or common-tone is ideal, leaps get expensive fast. */
function moveCost(a, b) {
  const d = Math.abs(a - b);
  return d <= 2 ? d * 0.5 : 3 + (d - 2) * 1.5;
}

/**
 * Optimal single-line voice leading through a chord sequence (Viterbi DP).
 * Returns one note per chord: { midi, name, degree, chord }.
 */
export function voiceLead(chords, { lo = 59, hi = 79, center = 69 } = {}) {
  const seq = chords.filter(Boolean);
  if (!seq.length) return [];

  // Without this the line ratchets downward: movement cost alone gives it no
  // reason to climb back, so it settles at the bottom of the range on ledger
  // lines. A gentle pull toward the middle keeps it singable and readable
  // without overriding the voice-leading decisions.
  const regCost = (midi) => Math.abs(midi - center) * 0.10;

  let layer = candidates(seq[0], lo, hi).map((c) => ({
    ...c, cost: c.toneCost + regCost(c.midi), prev: null,
  }));

  for (let i = 1; i < seq.length; i++) {
    const next = candidates(seq[i], lo, hi).map((c) => {
      let best = null;
      for (const p of layer) {
        const cost = p.cost + c.toneCost + regCost(c.midi) + moveCost(p.midi, c.midi);
        if (!best || cost < best.cost) best = { cost, prev: p };
      }
      return { ...c, cost: best.cost, prev: best.prev };
    });
    layer = next;
  }

  let node = layer.reduce((a, b) => (a.cost <= b.cost ? a : b));
  const path = [];
  while (node) {
    path.unshift(node);
    node = node.prev;
  }

  return path.map((n, i) => ({
    midi: n.midi,
    name: midiToName(n.midi, seq[i]),
    degree: n.degree,
    chord: seq[i].symbol,
  }));
}

/**
 * Every note of the chord as a close voicing, ascending from `lo`.
 * Each note is tagged so the staff can highlight the guide tones (3rd and 7th).
 */
export function chordVoicing(chord, { lo = 52 } = {}) {
  if (!chord) return [];
  const notes = Object.entries(chord.degrees).map(([deg, semi]) => ({
    degree: Number(deg),
    pc: (chord.root + semi) % 12,
    guide: Number(deg) === 3 || Number(deg) === 7,
  }));
  // Stack in degree order (1,3,5,7,9...) so it reads as a chord, not a cluster.
  notes.sort((a, b) => a.degree - b.degree);

  let midi = lo + ((notes[0].pc - lo) % 12 + 12) % 12;
  return notes.map((n, i) => {
    if (i > 0) {
      midi += ((n.pc - midi) % 12 + 12) % 12;
      if (midi === notes[i - 1].midi) midi += 12;
    }
    n.midi = midi;
    return { ...n, midi, name: midiToName(midi, chord) };
  });
}

export function midiToName(midi, chord) {
  // Spell flat unless the chord's root is a sharp key — keeps Eb7 reading as Db, not C#.
  const useSharp = chord && [1, 3, 6, 8, 10].includes(chord.root) === false
    && SHARP[chord.root % 12].includes('#');
  const table = useSharp ? SHARP : FLAT;
  return `${table[midi % 12]}${Math.floor(midi / 12) - 1}`;
}
