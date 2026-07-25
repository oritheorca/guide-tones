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

// Preference when a guide tone has to be swapped out to keep the line smooth.
// 3rd and 7th are free; the 6th stands in for a missing 7th, the 4th for a
// missing 3rd. Colour tones are allowed but cost something. Root and 5th are
// last resorts because they say least about the harmony.
const PAIR_COST = { 3: 0, 7: 0, 6: 0.35, 9: 1.1, 13: 1.1, 4: 1.2, 11: 2.0, 5: 2.0, 1: 2.4 };

/**
 * Two smooth guide-tone lines through the changes. Each chord contributes its
 * 3rd and 7th; per chord we pick the octave of each tone, and which voice each
 * tone belongs to, so that neither voice moves more than it has to. This is
 * what makes the display alternate 3-over-7 / 7-over-3 the way a player would.
 */
/** Every playable two-note stacking of a chord inside the staff range. */
function pairStates(chord, lo, hi) {
  const tones = [];
  for (const [deg, semi] of Object.entries(chord.degrees)) {
    const d = Number(deg);
    const cost = PAIR_COST[d] ?? 2.2;
    const pc = (chord.root + semi) % 12;
    for (let midi = lo; midi <= hi; midi++) {
      if (midi % 12 === pc) tones.push({ midi, degree: d, pc, cost, guide: d === 3 || d === 7 });
    }
  }
  const states = [];
  for (const a of tones) {
    for (const b of tones) {
      // Keep the pair between a 2nd and an octave apart: closer reads as a
      // cluster, wider stops looking like one voicing.
      const gap = b.midi - a.midi;
      if (gap < 2 || gap > 12) continue;
      if (a.degree === b.degree) continue;
      states.push({ notes: [a, b], cost: a.cost + b.cost });
    }
  }
  return states;
}

/** Motion penalty. A whole step is free-ish; anything larger is punished hard. */
function stepCost(d) {
  const x = Math.abs(d);
  return x <= 2 ? x * 0.4 : 8 + (x - 2) * 4;
}

export function guideToneVoices(chords, { lo = 55, hi = 79, center = 67 } = {}) {
  const seq = chords.map((c) => c || null);
  const idx = seq.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return seq.map(() => []);

  // Viterbi over stacked pairs. Choosing both notes jointly is what lets the
  // optimiser swap a guide tone for a colour tone when the 3rd and 7th alone
  // would force a leap, and flip the stacking between 3-over-7 and 7-over-3.
  let layer = pairStates(seq[idx[0]], lo, hi).map((s) => ({
    ...s,
    total: s.cost + Math.abs((s.notes[0].midi + s.notes[1].midi) / 2 - center) * 0.12,
    prev: null,
  }));

  for (let k = 1; k < idx.length; k++) {
    const states = pairStates(seq[idx[k]], lo, hi);
    layer = states.map((s) => {
      let best = null;
      for (const p of layer) {
        const move = stepCost(s.notes[0].midi - p.notes[0].midi)
                   + stepCost(s.notes[1].midi - p.notes[1].midi);
        const total = p.total + s.cost + move;
        if (!best || total < best.total) best = { total, prev: p };
      }
      return { ...s, total: best.total, prev: best.prev };
    });
  }

  let node = layer.reduce((a, b) => (a.total <= b.total ? a : b));
  const chain = [];
  while (node) { chain.unshift(node); node = node.prev; }

  const out = seq.map(() => []);
  chain.forEach((s, k) => {
    const chord = seq[idx[k]];
    out[idx[k]] = s.notes.map((n) => ({ ...n, name: midiToName(n.midi, chord) }));
  });
  return out;
}

/**
 * The line to play and highlight, taken from the two guide-tone voices rather
 * than optimised separately. Keeping it inside the displayed pair guarantees
 * the highlight always lands on a note that is actually drawn, and that no
 * third stray notehead appears.
 */
export function guideToneLine(voices) {
  const score = [0, 1].map((v) => voices.reduce((acc, pair) => {
    const n = pair[v];
    if (!n) return acc;
    return acc + (n.guide ? 1 : 0);
  }, 0));
  const pick = score[1] > score[0] ? 1 : 0;
  return voices.map((pair) => {
    const n = pair[pick] ?? pair[0];
    return n ? { midi: n.midi, name: n.name, degree: n.degree } : null;
  });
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
