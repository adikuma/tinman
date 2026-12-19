import numpy as np
from rich.columns import Columns
from rich.console import Group
from rich.text import Text

from tinman.models import Speech
from tinman.score import sounds

AMBER, BLUE, DIM, SOFT = "#F7A73A", "#5B6CF0", "grey42", "grey62"
BLOCKS = " ▁▂▃▄▅▆▇█"
KINDS = {
    "vowel": "the buzz through an open mouth",
    "glide": "the buzz, the tongue gliding",
    "nasal": "a hum through the nose",
    "fricative": "a hiss of air",
    "aspirate": "a breath",
    "stop": "the mouth closes, then pops",
    "affricate": "a pop that turns into a hiss",
}


# each word with its sounds underneath
def sound_map(speech: Speech) -> Columns:
    cells = []
    for word in speech.words:
        sounds_line = Text()
        for i, phone in enumerate(word.phones):
            if i:
                sounds_line.append(" ")
            if phone.stress == 1:
                sounds_line.append(phone.symbol, style=f"bold {AMBER}")
            elif phone.stress is not None:
                sounds_line.append(phone.symbol, style=AMBER)
            else:
                sounds_line.append(phone.symbol, style=SOFT)
        cells.append(Group(Text(word.text, style="bold white"), sounds_line))
    return Columns(cells, padding=(0, 3))


# the three steps and how long each took
def steps(speech: Speech, vocoder: bool) -> Group:
    source = "buzz through five formants" + (", then a vocoder" if vocoder else "")
    phones = sum(len(w.phones) for w in speech.words)
    t = speech.timings
    rows = [
        ("sounds", f"{len(speech.words)} words, {phones} sounds", t["phonemes"]),
        (
            "score",
            f"{speech.duration:.2f} s of automation, {speech.score.frames} frames",
            t["score"],
        ),
        (
            "render",
            f"{speech.sample_rate // 1000} khz, {source}",
            t["render"],
        ),
    ]
    return Group(
        *[
            Text.assemble(
                ("  ✓ ", AMBER),
                (name.ljust(8), "white"),
                (what.ljust(48), SOFT),
                (f"{seconds * 1000:5.0f} ms", DIM),
            )
            for name, what, seconds in rows
        ]
    )


# squeezes the audio and the pitch into one value per column
def strips(speech: Speech, width: int) -> tuple[np.ndarray, np.ndarray]:
    chunks = np.array_split(np.abs(speech.samples), width)
    wave = np.array([c.max() if len(c) else 0.0 for c in chunks])
    wave = wave / (wave.max() or 1.0)
    lanes = speech.score.lanes
    voiced = lanes["av"] > 0.3
    f0 = np.where(voiced, lanes["f0"], np.nan)
    columns = np.array_split(f0, width)
    pitch = np.array([np.nanmean(c) if np.any(~np.isnan(c)) else np.nan for c in columns])
    return wave, pitch


# what the screen should look like at time t
def stage(speech: Speech, wave: np.ndarray, pitch: np.ndarray, t: float, saved: str = "") -> Group:
    done = bool(saved)
    width = len(wave)
    head = int(width * min(1.0, t / speech.duration))
    wave_line = Text("  wave   ", style=DIM)
    for i, v in enumerate(wave):
        wave_line.append(BLOCKS[int(round(v * 8))], style=AMBER if i < head else "grey30")
    pitch_line = Text("  pitch  ", style=DIM)
    finite = pitch[~np.isnan(pitch)]
    low, high = (finite.min(), finite.max()) if len(finite) else (0, 1)
    for i, v in enumerate(pitch):
        if np.isnan(v):
            pitch_line.append(" ")
            continue
        level = 1 + int(round((v - low) / max(1e-6, high - low) * 7))
        pitch_line.append(BLOCKS[level], style=BLUE if i < head else "grey30")

    words = Text("  ")
    for word in speech.words:
        said = done or t >= word.start
        now = not done and word.start <= t < word.end
        style = f"bold {AMBER}" if now else ("bold white" if said else "grey35")
        words.append(word.text + " ", style=style)

    segment = next((s for s in speech.segments if s.phone and s.start <= t < s.end), None)
    if done or not segment:
        detail = Text("  ", style=DIM)
        detail.append(f"{speech.duration:.2f} s", style=SOFT)
        if saved:
            detail.append(f"   saved {saved}", style=DIM)
    else:
        frame = min(speech.score.frames - 1, int(t * speech.score.frame_rate))
        lanes = speech.score.lanes
        info = sounds()[segment.symbol]
        detail = Text.assemble(
            ("  ", ""),
            (segment.symbol.ljust(4), f"bold {AMBER}"),
            (f"as in {info['example']}".ljust(16), "white"),
            (KINDS[info["kind"]].ljust(34), SOFT),
            (f"{lanes['f0'][frame]:4.0f} hz", BLUE),
            (f"   f1 {lanes['f1'][frame]:4.0f}  f2 {lanes['f2'][frame]:4.0f}", DIM),
        )
    return Group(words, Text(""), wave_line, pitch_line, Text(""), detail)
