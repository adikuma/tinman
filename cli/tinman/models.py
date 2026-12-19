from dataclasses import dataclass, field

import numpy as np


# one sound. stress is 0 1 or 2 for vowels and none for consonants
@dataclass
class Phone:
    symbol: str
    stress: int | None


# a written word and the sounds it is made of
@dataclass
class Word:
    text: str
    phones: list[Phone]
    pause: float = 0.0
    question: bool = False
    start: float = 0.0
    end: float = 0.0


# a sound placed on the timeline. no phone means silence
@dataclass
class Segment:
    phone: Phone | None
    start: float
    duration: float

    @property
    def end(self) -> float:
        return self.start + self.duration

    @property
    def symbol(self) -> str:
        return self.phone.symbol if self.phone else "_"


# the automation lanes with one value every 5 ms
@dataclass
class Score:
    frame_rate: int
    lanes: dict[str, np.ndarray]

    @property
    def frames(self) -> int:
        return len(self.lanes["f0"])


# everything speak gives back
@dataclass
class Speech:
    text: str
    samples: np.ndarray
    sample_rate: int
    words: list[Word]
    segments: list[Segment]
    score: Score
    timings: dict[str, float] = field(default_factory=dict)

    @property
    def duration(self) -> float:
        return len(self.samples) / self.sample_rate
