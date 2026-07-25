import { parseChord, findCadences, voiceLead, guideToneVoices } from '../src/theory.js';
import assert from 'node:assert';

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); console.log(`  ok  ${name}`); pass++; }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); fail++; }
};

const seq = (s) => s.split(/\s+/).map(parseChord);

console.log('\nchord parsing');
t('minor 7', () => assert.equal(parseChord('C-7').quality, 'min7'));
t('major 7', () => assert.equal(parseChord('Bb^7').quality, 'maj7'));
t('half dim', () => assert.equal(parseChord('Ah7').quality, 'min7b5'));
t('dom with alt', () => assert.equal(parseChord('D7b9').degrees[9], 1));
t('minor 6', () => assert.equal(parseChord('G-6').quality, 'min6'));
t('sharp 11', () => assert.equal(parseChord('C7#11').degrees[11], 6));
t('flat root', () => assert.equal(parseChord('Eb^7').root, 3));
t('slash bass', () => assert.equal(parseChord('C/G').bass, 7));

console.log('\ncadence detection — Autumn Leaves A section');
{
  const c = seq('C-7 F7 Bb^7 Eb^7 Ah7 D7b9 G-6');
  const cad = findCadences(c);
  t('finds two cadences', () => assert.equal(cad.length, 2));
  t('first is major into Bb', () => {
    assert.equal(cad[0].type, 'major');
    assert.equal(cad[0].key, 10);
  });
  t('second is minor into G', () => {
    assert.equal(cad[1].type, 'minor');
    assert.equal(cad[1].key, 7);
  });
}

console.log('\ncadence detection — Blue Bossa');
{
  const c = seq('C-7 F-7 Dh7 G7b9 C-7 Eb-7 Ab7 Db^7 Dh7 G7b9 C-7');
  const cad = findCadences(c);
  t('finds three cadences', () => assert.equal(cad.length, 3));
  t('includes major ii-V-I into Db', () =>
    assert.ok(cad.some((x) => x.type === 'major' && x.key === 1)));
}

console.log('\ncadence detection — edge cases');
t('unresolved ii-V', () => {
  const cad = findCadences(seq('D-7 G7 Eb^7'));
  assert.equal(cad[0].type, 'unresolved');
});
t('tritone sub', () => {
  const cad = findCadences(seq('D-7 Db7 C^7'));
  assert.ok(cad[0].type.endsWith('tritone'));
});
t('no false positive on random changes', () => {
  assert.equal(findCadences(seq('C^7 Eb^7 Ab^7 Db^7')).length, 0);
});

console.log('\nvoice leading');
{
  const c = seq('C-7 F7 Bb^7 Eb^7 Ah7 D7b9 G-6');
  const line = voiceLead(c);
  t('one note per chord', () => assert.equal(line.length, c.length));
  t('all steps <= whole step', () => {
    for (let i = 1; i < line.length; i++) {
      const d = Math.abs(line[i].midi - line[i - 1].midi);
      assert.ok(d <= 2, `leap of ${d} semitones at chord ${i} (${line[i].chord})`);
    }
  });
  t('prefers guide tones (3rds and 7ths)', () => {
    const guide = line.filter((n) => n.degree === 3 || n.degree === 7).length;
    assert.ok(guide / line.length >= 0.7, `only ${guide}/${line.length} guide tones`);
  });
  console.log('\n  line: ' + line.map((n) => `${n.chord}:${n.name}(${n.degree})`).join('  '));
}


console.log('\nguide-tone voices');
{
  const c = seq('C-7 F7 Bb^7 Eb^7 Ah7 D7b9 G-6');
  const gtv = guideToneVoices(c);
  t('two voices per chord', () => gtv.forEach((p) => assert.equal(p.length, 2)));
  t('each voice moves at most a whole step', () => {
    for (let v = 0; v < 2; v++) {
      for (let i = 1; i < gtv.length; i++) {
        const d = Math.abs(gtv[i][v].midi - gtv[i - 1][v].midi);
        assert.ok(d <= 2, `voice ${v} leaps ${d} semitones at chord ${i} (${c[i].symbol})`);
      }
    }
  });
  t('voices alternate stacking when needed', () => {
    // At least one chord should have the 7th below the 3rd.
    const inverted = gtv.some((p) => p.length === 2 &&
      p[0].degree === 7 && p[1].degree === 3);
    assert.ok(inverted, 'expected some 7-under-3 stackings');
  });
  console.log('  voices: ' + gtv.map((p, i) =>
    `${c[i].symbol}:[${p.map((n) => `${n.name}(${n.degree})`).join(' ')}]`).join(' '));
}

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
