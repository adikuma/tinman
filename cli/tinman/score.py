import json
from functools import cache

import numpy as np

from tinman.models import Score, Segment, Word
from tinman.paths import DATA

FRAME_RATE = 200
LEAD, TAIL = 0.15, 0.25
NOISE_SLOTS = 3
NORMAL_BREATH = 0.10


# the recipe card for every sound
@cache
def sounds() -> dict:
    return json.loads((DATA / "sounds.json").read_text(encoding="utf-8"))


# lays the sounds on a timeline and decides how long each one lasts
def place(words: list[Word], speed: float) -> list[Segment]:
    segments = [Segment(None, 0.0, LEAD)]
    t = LEAD
    for index, word in enumerate(words):
        phrase_end = word.pause > 0 or index == len(words) - 1
        vowels = [i for i, p in enumerate(word.phones) if p.stress is not None]
        last_vowel = vowels[-1] if vowels else len(word.phones)
        word.start = t
        for i, phone in enumerate(word.phones):
            inherent, minimum = sounds()[phone.symbol]["duration"]
            if phone.stress is not None:
                pct = {1: 1.0, 2: 0.8, 0: 0.55}[phone.stress]
                if len(vowels) > 1:
                    pct *= 0.85
            else:
                pct = 0.85
                neighbours = word.phones[max(0, i - 1) : i] + word.phones[i + 1 : i + 2]
                if any(n.stress is None for n in neighbours):
                    pct *= 0.8
            # people slow down at the end of a phrase
            if phrase_end and i >= last_vowel:
                pct *= 1.4
            # start from the shortest length and add a share of the rest
            seconds = (minimum + (inherent - minimum) * pct) / 1000 / speed
            segments.append(Segment(phone, t, seconds))
            t += seconds
        word.end = t
        if word.pause:
            segments.append(Segment(None, t, word.pause / speed))
            t += word.pause / speed
    segments.append(Segment(None, t, TAIL))
    return segments


# looks left or right for the closest vowel without crossing a pause
def nearby_vowel(segments: list[Segment], i: int, step: int) -> dict | None:
    i += step
    while 0 <= i < len(segments) and segments[i].phone:
        info = sounds()[segments[i].symbol]
        if info["kind"] == "vowel":
            return info
        i += step
    return None


# where the mouth should be and when. the gaps are filled in later
def mouth(segments: list[Segment], i: int) -> list[tuple[float, list[float], list[float]]]:
    seg = segments[i]
    info = sounds()[seg.symbol]
    kind, d = info["kind"], seg.duration
    before, after = nearby_vowel(segments, i, -1), nearby_vowel(segments, i, 1)
    if kind == "vowel":
        start, end = info["formants"]
        return [
            (seg.start + 0.25 * d, start, info["bandwidths"]),
            (seg.end - 0.25 * d, end, info["bandwidths"]),
        ]
    if kind == "aspirate":
        vowel = after or before
        if not vowel:
            return []
        return [
            (seg.start, vowel["formants"][0], vowel["bandwidths"]),
            (seg.end, vowel["formants"][0], vowel["bandwidths"]),
        ]
    if kind in ("stop", "affricate"):
        widths = [60, 100, 150]
        release = seg.start + closure(info) * d
        return [
            (seg.start, aim(seg.symbol, before, 1), widths),
            (release, aim(seg.symbol, after, 0), widths),
        ]
    target = info["formants"][0]
    if seg.symbol == "NG" and before:
        f2 = min(2300, before["formants"][1][1] + 300)
        target = [target[0], f2, f2 + 400]
    return [
        (seg.start + 0.3 * d, target, info["bandwidths"]),
        (seg.end - 0.3 * d, target, info["bandwidths"]),
    ]


# where the mouth heads for a stop, which depends on the vowel beside it
def aim(symbol: str, vowel: dict | None, which: int) -> list[float]:
    info = sounds()[symbol]
    f2, f3 = info["locus"]
    if vowel and symbol in ("K", "G"):
        f2 = min(2300, vowel["formants"][which][1] + 300)
        return [250, f2, f2 + 400]
    if vowel:
        k = info["blend"]
        f2 += k * (vowel["formants"][which][1] - f2)
        f3 += k * (vowel["formants"][which][2] - f3)
    return [250, f2, f3]


# the colour of the pop. k and g change with the vowel after them
def burst(segments: list[Segment], i: int) -> dict:
    info = sounds()[segments[i].symbol]
    vowel = nearby_vowel(segments, i, 1)
    if segments[i].symbol not in ("K", "G") or not vowel:
        return info["burst"]
    peak = min(3200, max(1300, 1.1 * vowel["formants"][0][1] + 250))
    return {"bands": [[peak, 400, 1.0], [peak * 1.5, 700, 0.35]], "bypass": 0.0}


# how much of a stop is silence before the pop
def closure(info: dict) -> float:
    if info["kind"] == "affricate":
        return 0.35
    return 0.7 if info["voiced"] else 0.55


# turns words into a timeline and every automation lane
def build(
    words: list[Word], pitch: float = 110.0, speed: float = 1.0
) -> tuple[list[Segment], Score]:
    segments = place(words, speed)
    total = segments[-1].end
    n = int(np.ceil(total * FRAME_RATE)) + 1
    times = np.arange(n) / FRAME_RATE
    lanes = {name: np.zeros(n) for name in ("av", "ah", "af", "nasal", "bypass")}
    for k in range(NOISE_SLOTS):
        lanes[f"nf{k}"] = np.full(n, 1000.0)
        lanes[f"nw{k}"] = np.full(n, 500.0)
        lanes[f"ng{k}"] = np.zeros(n)

    # draws a flat block on one lane between two times
    def put(lane: str, t0: float, t1: float, value: float) -> None:
        lanes[lane][int(round(t0 * FRAME_RATE)) : int(round(t1 * FRAME_RATE))] = value

    # turns the noise on and sets its colour
    def hiss(t0: float, t1: float, spectrum: dict, level: float) -> None:
        put("af", t0, t1, level)
        put("bypass", t0, t1, spectrum["bypass"])
        for k in range(NOISE_SLOTS):
            freq, width, gain = (
                spectrum["bands"][k] if k < len(spectrum["bands"]) else (1000, 500, 0.0)
            )
            put(f"nf{k}", t0, t1, freq)
            put(f"nw{k}", t0, t1, width)
            put(f"ng{k}", t0, t1, gain)

    keys: list[tuple[float, list[float], list[float]]] = []
    breaths: list[tuple[int, float]] = []
    # draw each sound onto the lanes according to its kind
    for i, seg in enumerate(segments):
        if not seg.phone:
            continue
        info = sounds()[seg.symbol]
        kind, s, e = info["kind"], seg.start, seg.end
        keys += mouth(segments, i)
        if kind == "vowel":
            put("av", s, e, 1.0 if seg.phone.stress else 0.75)
            put("ah", s, e, 0.03)
        elif kind in ("glide", "nasal"):
            put("av", s, e, info["voice"])
            if kind == "nasal":
                put("nasal", s, e, 1.0)
        elif kind == "fricative":
            hiss(s, e, info["noise"], 0.7 if info["voiced"] else 1.0)
            if info["voiced"]:
                put("av", s, e, 0.45)
        elif kind == "aspirate":
            put("ah", s, e, 0.6)
        elif kind in ("stop", "affricate"):
            release = s + closure(info) * seg.duration
            pop = min(e, release + info["burst_ms"] / 1000)
            if info["voiced"]:
                put("av", s, release, 0.12)
            hiss(release, pop, burst(segments, i), 1.0)
            if kind == "affricate":
                hiss(pop, e, info["noise"], 1.0)
                if info["voiced"]:
                    put("av", pop, e, 0.3)
            elif info["voiced"]:
                put("av", pop, e, 0.7)
            else:
                put("ah", pop, e, 0.5)
                breaths.append((i, pop))

    # after p t and k the next vowel starts with breath and no buzz
    for i, pop in breaths:
        info, before = sounds()[segments[i].symbol], segments[i - 1].symbol
        nxt = segments[i + 1] if i + 1 < len(segments) else None
        if before == "S" or not nxt or not nxt.phone:
            continue
        if sounds()[nxt.symbol]["kind"] not in ("vowel", "glide"):
            continue
        until = pop + info["breath_ms"] / 1000
        put("av", pop, until, 0.0)
        put("ah", pop, until, 0.5)

    # join the mouth targets so it glides from one to the next
    keys.sort(key=lambda key: key[0])
    key_times = np.array([key[0] for key in keys])
    for j in range(3):
        lanes[f"f{j + 1}"] = np.interp(times, key_times, [key[1][j] for key in keys])
        lanes[f"b{j + 1}"] = np.interp(times, key_times, [key[2][j] for key in keys])

    # round off the hard edges so nothing clicks
    soft = np.ones(3) / 3
    for lane in ("av", "ah", "nasal"):
        lanes[lane] = np.convolve(lanes[lane], soft, mode="same")
    lanes["af"] = np.convolve(lanes["af"], [0.25, 0.5, 0.25], mode="same")

    lanes["f0"] = melody(words, segments, times, pitch)
    return segments, Score(FRAME_RATE, lanes)


# the pitch line. it falls for a statement and rises for a question
def melody(
    words: list[Word], segments: list[Segment], times: np.ndarray, pitch: float
) -> np.ndarray:
    marks: list[tuple[float, float]] = [(0.0, pitch * 1.08)]
    phrase_start = None
    for word in words:
        if phrase_start is None:
            phrase_start = word.start
            marks.append((word.start, pitch * 1.08))
        if word.pause > 0 or word is words[-1]:
            if word.question:
                marks += [
                    (max(phrase_start, word.end - 0.3), pitch * 0.95),
                    (word.end, pitch * 1.35),
                ]
            else:
                marks.append((word.end, pitch * 0.82))
            phrase_start = None
    marks.append((times[-1], marks[-1][1]))
    line = np.interp(times, [m[0] for m in marks], [m[1] for m in marks])

    # lift the pitch on every stressed vowel and most on the first one
    first = True
    for seg in segments:
        if not seg.phone:
            first = True
            continue
        if seg.phone.stress == 1:
            centre, width = seg.start + seg.duration * 0.4, max(0.04, seg.duration * 0.5)
            line += pitch * (0.16 if first else 0.09) * np.exp(-(((times - centre) / width) ** 2))
            first = False

    # a little wobble so it never sits perfectly still
    line *= 1 + 0.006 * np.sin(2 * np.pi * 5.2 * times) + 0.01 * np.sin(2 * np.pi * 0.7 * times)
    return line


# checks a drawn pitch curve before it is used
def curve_points(pitch_curve: list[tuple[float, float]]) -> tuple[np.ndarray, np.ndarray]:
    try:
        points = np.array([[float(time), float(offset)] for time, offset in pitch_curve])
    except (TypeError, ValueError):
        raise ValueError("pitch_curve must be a list of (time, octaves) pairs") from None
    if len(points) < 2 or not np.isfinite(points).all():
        raise ValueError("pitch_curve needs at least two finite points")
    times, offsets = points.T
    if times[0] != 0 or times[-1] != 1 or not (np.diff(times) > 0).all():
        raise ValueError("pitch_curve times must rise from 0 to 1")
    if np.abs(offsets).max() > 2:
        raise ValueError("pitch_curve offsets must stay within 2 octaves")
    return times, offsets


# swaps the automatic melody for one you drew. points are in octaves
def apply_pitch_curve(
    score: Score,
    segments: list[Segment],
    pitch: float,
    pitch_curve: list[tuple[float, float]],
) -> None:
    times, offsets = curve_points(pitch_curve)
    spoken = [s for s in segments if s.phone]
    start, end = spoken[0].start, spoken[-1].end
    frames = np.arange(score.frames) / score.frame_rate
    at = np.clip((frames - start) / (end - start), 0.0, 1.0)
    i = np.clip(np.searchsorted(times, at, side="right") - 1, 0, len(times) - 2)
    u = (at - times[i]) / (times[i + 1] - times[i])
    bend = offsets[i] + (offsets[i + 1] - offsets[i]) * u * u * (3 - 2 * u)
    score.lanes["f0"] = pitch * 2**bend


# adds air only where there is buzz so consonants stay crisp
def apply_breath(score: Score, breath: float) -> None:
    air = score.lanes["ah"] + (breath - NORMAL_BREATH) * 0.6 * score.lanes["av"]
    score.lanes["ah"] = np.maximum(0.0, air)


# a bigger head has lower peaks
def scale_formants(score: Score, size: float) -> None:
    for name in ("f1", "f2", "f3"):
        score.lanes[name] = score.lanes[name] / size
