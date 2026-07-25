#!/usr/bin/env python3
"""Extract an iReal Pro playlist URL into structured JSON.

Usage:  python3 tools/extract.py playlist.txt > src/songs.json
        python3 tools/extract.py playlist.txt --only "On A Slow Boat"
"""

import json
import re
import sys
from urllib.parse import unquote

PREFIX = "1r34LbKcu7"

# iReal markup tokens that are not chords.
TIME_SIG = re.compile(r"T(\d)(\d)")
# No leading ^ anchor: .match(s, pos) already anchors at pos, whereas ^ would
# still mean start-of-string and only ever match at index 0.
CHORD = re.compile(
    r"([A-G][b#]?"                      # root
    r"(?:\^|-|h|o|\+|sus|alt|[0-9#b])*" # quality / extensions
    r"(?:/[A-G][b#]?)?)"                # optional slash bass
)


def _obfusc50(block):
    r = list(block)
    for i in range(5):
        r[i], r[49 - i] = block[49 - i], block[i]
    for i in range(10, 24):
        r[i], r[49 - i] = block[49 - i], block[i]
    return "".join(r)


def _unscramble(s):
    out = ""
    while len(s) > 50:
        block, s = s[:50], s[50:]
        out += block if len(s) < 2 else _obfusc50(block)
    return out + s


def tokenize(raw):
    """Walk the unscrambled body, emitting bars of chord symbols.

    iReal packs markup and chords into one stream. We consume tokens
    left to right and flush a bar whenever we hit a barline.
    """
    bars, bar, i = [], [], 0
    meta = {"time": None, "sections": []}

    def flush():
        nonlocal bar
        if bar:
            bars.append(bar)
        bar = []

    while i < len(raw):
        ch = raw[i]

        # --- markup we care about -------------------------------------
        m = TIME_SIG.match(raw, i)
        if m:
            meta["time"] = f"{m.group(1)}/{m.group(2)}"
            i = m.end()
            continue
        if ch == "*" and i + 1 < len(raw):                 # section marker
            meta["sections"].append({"label": raw[i + 1], "bar": len(bars)})
            i += 2
            continue
        if raw.startswith("XyQ", i):                       # blank cell
            i += 3
            continue
        if raw.startswith("Kcl", i):                       # one-bar repeat
            # It is its own measure, so close the current bar first. Merging it
            # into the previous bar silently shortens sections by a measure.
            flush()
            bars.append(["%"])
            i += 3
            continue
        if raw.startswith("LZ", i):                        # double barline
            flush()
            i += 2
            continue
        if raw.startswith("N", i) and i + 1 < len(raw) and raw[i + 1].isdigit():
            i += 2                                          # 1st/2nd ending
            continue

        # --- barlines --------------------------------------------------
        if ch in "|[]{}Z":
            flush()
            i += 1
            continue

        # --- chords ----------------------------------------------------
        m = CHORD.match(raw, i)
        if m:
            bar.append(m.group(1))
            i = m.end()
            continue

        if ch == "n":                                       # N.C.
            bar.append("N.C.")
            i += 1
            continue
        if ch == "p":                                       # repeat prev chord
            bar.append("%")
            i += 1
            continue

        i += 1  # skip anything else (spacing, rehearsal glyphs, comments)

    flush()
    return [b for b in bars if b], meta


def parse(url, only=None):
    body = re.sub(r"^irealb(ook)?://", "", unquote(url))
    songs = []
    for chunk in body.split("==="):
        if PREFIX not in chunk:
            continue
        parts = re.split(r"=+", chunk)
        if len(parts) < 5:
            continue
        title = parts[0].strip()
        if only and only.lower() not in title.lower():
            continue
        bars, meta = tokenize(_unscramble(parts[4].split(PREFIX, 1)[1]))
        songs.append({
            "title": title,
            "composer": parts[1].strip(),
            "style": parts[2].strip(),
            "key": parts[3].strip(),
            "time": meta["time"] or "4/4",
            "sections": meta["sections"],
            "bars": bars,
        })
    return songs


if __name__ == "__main__":
    only = None
    if "--only" in sys.argv:
        only = sys.argv[sys.argv.index("--only") + 1]
    songs = parse(open(sys.argv[1]).read().strip(), only)
    print(json.dumps(songs, indent=2, ensure_ascii=False))
    print(f"[{len(songs)} songs]", file=sys.stderr)
