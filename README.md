# Guide Tones

Guide-tone voice leading for jazz standards. Shows the changes, draws the two
guide tones (3rd and 7th) of each chord on a staff, marks ii-V-I motion, and
plays the resulting line.

## How it works

- `tools/extract.py` decodes an iReal Pro playlist URL into `src/songs.json`
- `src/theory.js` is the music engine: chord parsing, cadence detection,
  guide-tone voicing, and the voice-leading optimiser
- `src/app.js` renders the chart and staff and drives playback

Chord progressions are functional harmonic data and are not themselves
copyrightable; this repo contains no melodies or lyrics.

## Develop

```
python3 -m http.server 5173
npm test
```

## Add more tunes

Export a playlist from iReal Pro as an `irealb://` link, save it to a file, then:

```
python3 tools/extract.py playlist.txt > src/songs.json
```
