import numpy as np
from scipy.signal import lfilter

# 18 bands from low to high
BANDS = np.geomspace(120, 7000, 18)
WIDTH = 3.0
FOLLOW = 40


# lets one band through
def bandpass(freq: float, sample_rate: int) -> tuple[np.ndarray, np.ndarray]:
    w = 2 * np.pi * freq / sample_rate
    alpha = np.sin(w) / (2 * WIDTH)
    b = np.array([alpha, 0.0, -alpha])
    a = np.array([1 + alpha, -2 * np.cos(w), 1 - alpha])
    return b / a[0], a / a[0]


# one band of the sound
def band(x: np.ndarray, freq: float, sample_rate: int) -> np.ndarray:
    b, a = bandpass(freq, sample_rate)
    return lfilter(b, a, lfilter(b, a, x))


# how loud a band is right now
def follow(x: np.ndarray, sample_rate: int) -> np.ndarray:
    k = np.exp(-2 * np.pi * FOLLOW / sample_rate)
    level = lfilter([1 - k], [1, -k], np.abs(x))
    return lfilter([1 - k], [1, -k], level)


# make each synth band as loud as the voice band
def vocode(voice: np.ndarray, synth: np.ndarray, sample_rate: int) -> np.ndarray:
    out = np.zeros(len(voice))
    for freq in BANDS:
        v, s = band(voice, freq, sample_rate), band(synth, freq, sample_rate)
        out += s * follow(v, sample_rate) / (follow(s, sample_rate) + 1e-4)
    # same loudness as the voice
    loud = np.sqrt(np.mean(out**2)) or 1.0
    return out * np.sqrt(np.mean(voice**2)) / loud
