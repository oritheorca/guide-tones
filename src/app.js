import { parseChord, findCadences, voiceLead, transposeChord, keyDistance,
         midiToName, chordVoicing, guideToneVoices, guideToneLine } from './theory.js';

const KEYS = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
const PER_ROW = 4;                 // measures per line, like a printed chart
const $ = (id) => document.getElementById(id);

let songs = [];
let state = { song: null, shift: 0, chords: [], line: [], cadences: [], rows: [] };
let playing = false;
let view = 'notes';   // 'notes' | 'symbols'

/* ------------------------------------------------------------------ data */

async function boot() {
  songs = await (await fetch('src/songs.json')).json();
  $('song').innerHTML = songs.map((s, i) => `<option value="${i}">${s.title}</option>`).join('');
  $('key').innerHTML = KEYS.map((k) => `<option value="${k}">${k}</option>`).join('');

  $('song').onchange = () => load(+$('song').value);
  $('key').onchange = () => { state.shift = keyDistance(state.song.key, $('key').value); render(); };
  $('showUnresolved').onchange = render;
  $('showAllTones').onchange = render;
  $('play').onclick = togglePlay;
  $('viewNotes').onclick = () => setView('notes');
  $('viewSymbols').onclick = () => setView('symbols');

  load(0);
}

function setView(v) {
  view = v;
  $('viewNotes').classList.toggle('on', v === 'notes');
  $('viewSymbols').classList.toggle('on', v === 'symbols');
  $('staff').hidden = v !== 'notes';
  $('chart').hidden = v !== 'symbols';
  $('hintNotes').hidden = v !== 'notes';
  $('hintSymbols').hidden = v !== 'symbols';
  // The staff needs a real width to lay out, so redraw when it becomes visible.
  if (v === 'notes' && state.chords.length) {
    drawStaff(state.chords, state.line, state.rows, state.byBar, state.voices);
  }
}

function load(i) {
  state.song = songs[i];
  state.shift = 0;
  const root = /^([A-G][b#]?)/.exec(state.song.key)?.[1] ?? 'C';
  $('key').value = KEYS.includes(root) ? root : 'C';
  render();
}

/** Flatten to a chord sequence, keeping the bar each chord belongs to. */
function flatten(song, shift) {
  const out = [];
  song.bars.forEach((bar, bi) => {
    let slot = 0;
    bar.forEach((sym) => {
      if (sym === '%' || sym === 'N.C.') return;
      const c = parseChord(sym);
      if (c) out.push({ ...transposeChord(c, shift), bar: bi, first: slot++ === 0 });
    });
  });
  return out;
}

/**
 * Group measures into rows of four, breaking early at every section start so
 * each new section (A, A, B, A) begins at the left edge.
 */
function buildRows(song) {
  const startsSection = new Map(song.sections.map((s) => [s.bar, s.label]));
  const rows = [];
  let row = [];
  song.bars.forEach((_, bi) => {
    if (row.length === PER_ROW || (startsSection.has(bi) && row.length)) {
      rows.push(row); row = [];
    }
    row.push(bi);
  });
  if (row.length) rows.push(row);
  return { rows, startsSection };
}

/* --------------------------------------------------------------- display */

function symbolFor(chord) {
  if (!state.shift) return chord.symbol;
  const name = midiToName(60 + chord.root, chord).replace(/-?\d+$/, '');
  const tail = chord.symbol.replace(/^[A-G][b#]?/, '').replace(/\/[A-G][b#]?/, '');
  const bass = chord.bass == null ? ''
    : '/' + midiToName(60 + chord.bass, chord).replace(/-?\d+$/, '');
  return name + tail + bass;
}

const SUPER = { 0:'⁰',1:'¹',2:'²',3:'³',4:'⁴',5:'⁵',6:'⁶',7:'⁷',8:'⁸',9:'⁹',
                b:'♭', '#':'♯' };

/** Split a symbol into root, quality and the extension tail. */
function splitSymbol(sym) {
  const m = /^([A-G])([b#]?)(.*)$/.exec(sym);
  if (!m) return null;
  const [, letter, acc, rest] = m;
  const [qual, bass] = rest.split('/');
  // Quality first: minor as m, major7 as △, half-dim as ø, dim as °.
  let q = qual
    .replace(/^-\^/, '△m').replace(/^\^/, '△')
    .replace(/^-/, 'm').replace(/^h/, 'ø').replace(/^o/, '°');
  const head = /^(△m|△|m|ø|°|\+|sus)?/.exec(q)[0];
  return { root: letter + (acc ? SUPER[acc] : ''), head, tail: q.slice(head.length),
           bass: bass ? bass.replace(/([b#])/, (c) => SUPER[c]) : null };
}

/** Plain-text form with unicode superscripts, for the staff annotations. */
function plainSymbol(sym) {
  const s = splitSymbol(sym);
  if (!s) return sym;
  const tail = s.tail.replace(/[0-9b#]/g, (c) => SUPER[c]);
  return s.root + s.head + tail + (s.bass ? '/' + s.bass : '');
}

/** HTML form using real <sup> so extensions sit properly on the chart. */
function prettySymbol(sym) {
  const s = splitSymbol(sym);
  if (!s) return sym;
  const tail = s.tail.replace(/b/g, '♭').replace(/#/g, '♯');
  return `${s.root}${s.head}${tail ? `<sup>${tail}</sup>` : ''}` +
         (s.bass ? `<span class="slash">/${s.bass}</span>` : '');
}

function render() {
  const { song, shift } = state;
  const chords = flatten(song, shift);
  const cadences = findCadences(chords, { includeUnresolved: $('showUnresolved').checked });
  const voices = guideToneVoices(chords);
  const line = guideToneLine(voices);
  const { rows, startsSection } = buildRows(song);

  Object.assign(state, { chords, line, cadences, rows });

  const inCad = new Set();
  cadences.forEach((c) => { for (let k = c.start; k <= c.end; k++) inCad.add(k); });

  // chord index lookup per bar
  const byBar = new Map();
  chords.forEach((c, i) => {
    if (!byBar.has(c.bar)) byBar.set(c.bar, []);
    byBar.get(c.bar).push(i);
  });

  $('chart').innerHTML = rows.map((row) => {
    const label = startsSection.get(row[0]);
    return `<div class="row">
      <span class="rowtag">${label ? label : ''}</span>
      <div class="measures">${row.map((bi) => {
        const idxs = byBar.get(bi) ?? [];
        const cad = idxs.some((i) => inCad.has(i));
        const cells = idxs.length ? idxs.map((i) => {
          const c = chords[i], n = line[i];
          return `<div class="cell" data-i="${i}">
            <span class="sym">${prettySymbol(symbolFor(c))}</span>
            ${n ? `<span class="vnote${n.degree === 3 || n.degree === 7 ? '' : ' colour'}"
                  >${n.name}<span class="deg">${n.degree}</span></span>` : ''}
          </div>`;
        }).join('') : `<div class="cell rest"><span class="sym">%</span></div>`;
        return `<div class="measure${cad ? ' cad' : ''}${idxs.length > 1 ? ' split' : ''}">
                  <span class="num">${bi + 1}</span>${cells}
                </div>`;
      }).join('')}</div>
    </div>`;
  }).join('');

  state.byBar = byBar; state.voices = voices;
  if (view === 'notes') drawStaff(chords, line, rows, byBar, voices);

  $('tuneTitle').textContent = song.title;

  const guides = line.filter((n) => n.degree === 3 || n.degree === 7).length;
  $('stats').textContent =
    `${song.composer} · ${chords.length} chords · ${cadences.length} ii-V · ` +
    `${Math.round((100 * guides) / (line.length || 1))}% guide tones`;
}

/* ----------------------------------------------------------------- staff */

function toVexKey(name) {
  const m = /^([A-G])([b#]?)(-?\d+)$/.exec(name);
  if (!m) return { key: 'c/4', acc: null };
  return { key: `${m[1].toLowerCase()}/${m[3]}`, acc: m[2] || null };
}

/**
 * Which notes of the chord to draw. By default just the two guide tones; the
 * note actually used by the voice-leading line is always included even when it
 * is a colour tone, otherwise the highlight would have nothing to land on.
 */
function staffNotes(chord, vlMidi, showAll, voices) {
  if (showAll) return chordVoicing(chord);
  // `voices` comes from guideToneVoices: already octave-placed so each of the
  // two lines moves at most a whole step, which is why the stacking flips
  // between 3-over-7 and 7-over-3 as the changes move.
  // The played line is one of these two voices, so there is nothing to append.
  return (voices ?? []).slice().sort((a, b) => a.midi - b.midi);
}

// Beat split for measures holding more than one chord.
const DURATIONS = { 1: ['w'], 2: ['h', 'h'], 3: ['h', 'q', 'q'], 4: ['q', 'q', 'q', 'q'] };

const CLEF_W = 44;   // space reserved for the clef in every row's first measure
const NOTE_PAD = 10; // fixed gap from barline to first notehead

function drawStaff(chords, line, rows, byBar, voices) {
  const host = $('staff');
  host.innerHTML = '';
  if (!chords.length) return;

  const { Renderer, Stave, StaveNote, Voice, Formatter, Accidental, Annotation, Barline }
    = Vex.Flow;
  const showAll = $('showAllTones').checked;

  const total = Math.max((host.clientWidth || 900) - 16, 520);
  const left = 8;
  const measW = (total - left * 2 - CLEF_W) / PER_ROW;
  const rowH = 120;

  const renderer = new Renderer(host, Renderer.Backends.SVG);
  renderer.resize(total, rows.length * rowH + 28);
  const ctx = renderer.getContext();

  rows.forEach((row, r) => {
    const y = r * rowH + 6;

    row.forEach((bi, m) => {
      // Every row spans the same x range so the staff is one fixed length with
      // or without the clef. Clef space is reserved in the first measure of
      // *every* row, drawn only on the first, so barlines line up down the page.
      const first = m === 0;
      const x = left + m * measW + (first ? 0 : CLEF_W);
      const w = measW + (first ? CLEF_W : 0);

      const stave = new Stave(x, y, w);
      if (r === 0 && first) stave.addClef('treble');
      stave.setBegBarType(first ? Barline.type.SINGLE : Barline.type.NONE);
      stave.setEndBarType(Barline.type.SINGLE);
      // Pin where notes begin rather than letting the formatter decide. Without
      // this the offset drifts with each measure's accidentals and labels, so
      // the first chord of a measure never lines up with the one above it.
      stave.setNoteStartX(x + (first ? CLEF_W : 0) + NOTE_PAD);
      stave.setContext(ctx).draw();

      const idxs = byBar.get(bi) ?? [];
      let notes;

      if (!idxs.length) {
        // A repeat measure: no new harmony, so nothing to draw but a rest.
        notes = [new StaveNote({ keys: ['b/4'], duration: 'wr' })];
      } else {
        const durs = DURATIONS[Math.min(idxs.length, 4)] ?? ['w'];
        notes = idxs.slice(0, 4).map((i, k) => {
          const chord = chords[i];
          const vlMidi = line[i]?.midi ?? null;
          const shown = staffNotes(chord, vlMidi, showAll, voices[i]);

          const sn = new StaveNote({
            keys: shown.map((v) => toVexKey(v.name).key),
            duration: durs[k] ?? 'q',
          });
          shown.forEach((v, j) => {
            const { acc } = toVexKey(v.name);
            if (acc) sn.addModifier(new Accidental(acc), j);
            const isVL = vlMidi != null && v.midi % 12 === vlMidi % 12;
            sn.setKeyStyle(j, { fillStyle: isVL ? '#c73a15' : '#141210' });
          });
          // Set the style explicitly: without it the annotation inherits
          // whichever notehead style was applied last and turns amber.
          const label = new Annotation(plainSymbol(symbolFor(chord)))
            .setFont('Inter, system-ui, sans-serif', 12, 'bold')
            .setVerticalJustification(Annotation.VerticalJustify.TOP);
          label.setStyle({ fillStyle: '#141210', strokeStyle: '#141210' });
          sn.addModifier(label, 0);
          sn.setAttribute('id', `vf-${i}`);
          sn.__idx = i;
          return sn;
        });
      }

      const voice = new Voice({ num_beats: 4, beat_value: 4 });
      voice.addTickables(notes);
      // Format against the space after the pinned note start, so a lone whole
      // note and the first of two half notes both begin at the same offset.
      const usable = stave.getX() + w - stave.getNoteStartX() - 12;
      new Formatter().joinVoices([voice]).format([voice], Math.max(usable, 24));
      voice.draw(ctx, stave);

      notes.forEach((sn) => {
        const el = sn.getSVGElement?.();
        if (el && sn.__idx != null) { el.classList.add('vf-note'); el.dataset.i = sn.__idx; }
      });
    });
  });
}

/* -------------------------------------------------------------- playback */

let piano = null;

function highlight(i) {
  document.querySelectorAll('.cell.live, .vf-note.live')
    .forEach((el) => el.classList.remove('live'));
  if (i < 0) return;
  document.querySelector(`.cell[data-i="${i}"]`)?.classList.add('live');
  document.querySelector(`.vf-note[data-i="${i}"]`)?.classList.add('live');
  document.querySelector(`.cell[data-i="${i}"]`)
    ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/** Salamander grand piano samples, the standard Tone.js piano set. */
function loadPiano() {
  return new Promise((resolve) => {
    piano = new Tone.Sampler({
      urls: {
        A1: 'A1.mp3', C2: 'C2.mp3', 'D#2': 'Ds2.mp3', 'F#2': 'Fs2.mp3',
        A2: 'A2.mp3', C3: 'C3.mp3', 'D#3': 'Ds3.mp3', 'F#3': 'Fs3.mp3',
        A3: 'A3.mp3', C4: 'C4.mp3', 'D#4': 'Ds4.mp3', 'F#4': 'Fs4.mp3',
        A4: 'A4.mp3', C5: 'C5.mp3', 'D#5': 'Ds5.mp3', 'F#5': 'Fs5.mp3',
        A5: 'A5.mp3',
      },
      release: 1.4,
      baseUrl: 'https://tonejs.github.io/audio/salamander/',
      onload: resolve,
    }).toDestination();
    piano.volume.value = -5;
  });
}

async function togglePlay() {
  if (playing) return stop();
  await Tone.start();

  if (!piano) {
    $('play').querySelector('.label').textContent = 'Loading';
    await loadPiano();
  }

  playing = true;
  $('play').classList.add('on');
  $('play').querySelector('.label').textContent = 'Stop';
  $('play').querySelector('.glyph').textContent = '■';

  const beat = 1.5;
  Tone.Transport.cancel();
  Tone.Transport.stop();

  state.line.forEach((n, i) => {
    Tone.Transport.schedule((t) => {
      piano.triggerAttackRelease(n.name, beat * 0.95, t);
      Tone.Draw.schedule(() => highlight(i), t);
    }, i * beat);
  });
  Tone.Transport.schedule((t) => Tone.Draw.schedule(() => stop(), t),
                          state.line.length * beat);
  Tone.Transport.start();
}

function stop() {
  playing = false;
  Tone.Transport.stop();
  Tone.Transport.cancel();
  piano?.releaseAll?.();
  highlight(-1);
  $('play').classList.remove('on');
  $('play').querySelector('.label').textContent = 'Play Line';
  $('play').querySelector('.glyph').textContent = '▶';
}

window.addEventListener('resize', () => {
  if (view === 'notes' && state.chords.length)
    drawStaff(state.chords, state.line, state.rows, state.byBar, state.voices);
});
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // Relative path so it registers correctly under a GitHub Pages subpath.
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

boot();
