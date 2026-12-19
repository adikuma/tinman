import numpy as np
from scipy.signal import lfilter


# turns a peak and its width into the three numbers a filter needs
def coefficients(freq: float, width: float, sample_rate: int) -> tuple[float, float, float]:
    c = -np.exp(-2 * np.pi * width / sample_rate)
    b = 2 * np.exp(-np.pi * width / sample_rate) * np.cos(2 * np.pi * freq / sample_rate)
    return 1 - b - c, b, c


# one peak of the mouth. state is its memory between blocks
class Resonator:
    def __init__(self, sample_rate: int, peak: bool = False):
        self.sample_rate = sample_rate
        self.peak = peak
        self.state = np.zeros(2)

    def run(self, x: np.ndarray, freq: float, width: float) -> np.ndarray:
        a, b, c = coefficients(freq, width, self.sample_rate)
        if self.peak:
            w = np.exp(-2j * np.pi * freq / self.sample_rate)
            a /= abs(a / (1 - b * w - c * w * w))
        y, self.state = lfilter([a], [1, -b, -c], x, zi=self.state)
        return y


# the opposite, a dip. the nose makes one for m and n
class AntiResonator:
    def __init__(self, sample_rate: int):
        self.sample_rate = sample_rate
        self.state = np.zeros(2)

    def run(self, x: np.ndarray, freq: float, width: float) -> np.ndarray:
        a, b, c = coefficients(freq, width, self.sample_rate)
        y, self.state = lfilter([1 / a, -b / a, -c / a], [1], x, zi=self.state)
        return y
