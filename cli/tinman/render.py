import numpy as np
from scipy.signal import butter, sosfilt

from tinman.filters import AntiResonator, Resonator
from tinman.models import Score
from tinman.score import NOISE_SLOTS, sounds
from tinman.source import buzz, chord, noise, notes
from tinman.vocoder import vocode

SAMPLE_RATE = 24000
VOICE, BREATH, HISS = 1.0, 0.25, 0.18


def length(score: Score) -> int:
    return score.frames * (SAMPLE_RATE // score.frame_rate)


# stretches a lane from one value every 5 ms to one per sample
def stretch(score: Score, values: np.ndarray) -> np.ndarray:
    frame_times = np.arange(score.frames) / score.frame_rate
    sample_times = np.arange(length(score)) / SAMPLE_RATE
    return np.interp(sample_times, frame_times, values)


def lane(score: Score, name: str) -> np.ndarray:
    return stretch(score, score.lanes[name])


# plays the score through the sources and the mouth
def render(score: Score, seed: int = 7, *, size: float = 1.0, vocoder: bool = False) -> np.ndarray:
    lanes, hop, n = score.lanes, SAMPLE_RATE // score.frame_rate, length(score)
    voice = buzz(lane(score, "f0"), SAMPLE_RATE) * lane(score, "av") * VOICE
    breath = noise(n, seed) * lane(score, "ah") * BREATH
    hiss = noise(n, seed + 1) * lane(score, "af") * HISS

    fixed = sounds()["fixed"]
    nasal_pole, nasal_zero = Resonator(SAMPLE_RATE), AntiResonator(SAMPLE_RATE)
    cascade = [Resonator(SAMPLE_RATE) for k in range(5)]
    bands = [Resonator(SAMPLE_RATE, peak=True) for k in range(NOISE_SLOTS)]
    mouth, air = np.zeros(n), np.zeros(n)

    for f in range(score.frames):
        block = slice(f * hop, (f + 1) * hop)

        # path one. buzz and breath go through the nose and then five peaks in a row
        x = voice[block] + breath[block]
        x = nasal_pole.run(x, fixed["nasal_pole"], fixed["nasal_pole_width"])
        zero = fixed["nasal_pole"] + lanes["nasal"][f] * (fixed["nasal_zero"] - fixed["nasal_pole"])
        x = nasal_zero.run(x, zero, fixed["nasal_zero_width"])
        x = cascade[4].run(x, fixed["f5"] / size, fixed["b5"])
        x = cascade[3].run(x, fixed["f4"] / size, fixed["b4"])
        for j in (2, 1, 0):
            x = cascade[j].run(x, lanes[f"f{j + 1}"][f], lanes[f"b{j + 1}"][f])

        # path two. hiss skips the mouth and uses its own filters side by side
        y = hiss[block] * lanes["bypass"][f]
        for k, band in enumerate(bands):
            shaped = band.run(hiss[block], lanes[f"nf{k}"][f], lanes[f"nw{k}"][f])
            y = y + shaped * lanes[f"ng{k}"][f]

        mouth[block], air[block] = x, y

    # swap the voice for the synth chord
    if vocoder:
        synth = chord(stretch(score, notes(lanes["f0"])), SAMPLE_RATE)
        mouth = vocode(mouth, synth, SAMPLE_RATE)
    return finish(mouth + air)


# cuts low rumble then sets the level and softens the peaks
def finish(x: np.ndarray) -> np.ndarray:
    x = sosfilt(butter(2, 70, "highpass", fs=SAMPLE_RATE, output="sos"), x)
    peak = np.max(np.abs(x)) or 1.0
    return np.tanh(1.2 * x / peak) / np.tanh(1.2) * 0.9
