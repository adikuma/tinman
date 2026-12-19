import numpy as np
from scipy.signal import lfilter


# the vocal folds. they open for part of each cycle and then snap shut
def buzz(f0: np.ndarray, sample_rate: int, open_quotient: float = 0.6) -> np.ndarray:
    phase = np.cumsum(f0 / sample_rate) % 1.0
    x = phase / open_quotient
    pulse = np.where(phase < open_quotient, 2 * x - 3 * x**2, 0.0)
    return lfilter([0.75], [1, -0.25], pulse)


# a  saw wave with its sharp corner softer
def saw(f0: np.ndarray, sample_rate: int) -> np.ndarray:
    step = f0 / sample_rate
    phase = np.cumsum(step) % 1.0
    after, before = phase / step, (phase - 1) / step
    wave = 2 * phase - 1
    wave -= np.where(phase < step, 2 * after - after**2 - 1, 0.0)
    wave -= np.where(phase > 1 - step, before**2 + 2 * before + 1, 0.0)
    return wave


# snap the melody to notes
def notes(f0: np.ndarray) -> np.ndarray:
    out = np.empty(len(f0))
    held = None
    for i, f in enumerate(f0):
        m = 69 + 12 * np.log2(f / 440)
        if held is None or abs(m - held) > 0.7:
            held = np.floor(m + 0.5)
        out[i] = 440 * 2 ** ((held - 69) / 12)
    return out


# the synth chord. root fifth and octave
def chord(f0: np.ndarray, sample_rate: int) -> np.ndarray:
    wave = np.zeros(len(f0))
    for ratio, level in ((1, 0.5), (2 ** (7 / 12), 0.35), (2, 0.3)):
        for cents in (-7, 7):
            wave += level * saw(f0 * ratio * 2 ** (cents / 1200), sample_rate)
    return wave


# air. the same seed always gives the same noise
def noise(n: int, seed: int) -> np.ndarray:
    return np.random.default_rng(seed).uniform(-1.0, 1.0, n)
