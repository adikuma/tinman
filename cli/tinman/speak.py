from time import perf_counter

from tinman.models import Speech
from tinman.phonemes import to_words
from tinman.render import SAMPLE_RATE, render
from tinman.score import (
    NORMAL_BREATH,
    apply_breath,
    apply_pitch_curve,
    build,
    scale_formants,
)


# refuse bad settings before doing any work
def check(breath: float, size: float, vocoder: bool) -> None:
    if isinstance(breath, bool) or not 0.0 <= breath <= 1.0:
        raise ValueError("breath must be between 0 and 1")
    if isinstance(size, bool) or not 0.5 <= size <= 2.0:
        raise ValueError("size must be between 0.5 and 2")
    if not isinstance(vocoder, bool):
        raise ValueError("vocoder must be True or False")


# the main runner function
def speak(
    text: str,
    pitch: float = 110.0,
    speed: float = 1.0,
    *,
    breath: float = NORMAL_BREATH,
    size: float = 1.0,
    vocoder: bool = False,
    pitch_curve: list[tuple[float, float]] | None = None,
) -> Speech:
    # val check
    check(breath, size, vocoder)
    marks = [perf_counter()]
    words = to_words(text)
    if not words:
        raise ValueError("there are no words to say")
    marks.append(perf_counter())
    # segments is the schedule timing for each phoneme
    # score is knobs that should be at each segment
    segments, score = build(words, pitch, speed)
    if pitch_curve is not None:
        apply_pitch_curve(score, segments, pitch, pitch_curve)
    if breath != NORMAL_BREATH:
        apply_breath(score, breath)
    if size != 1.0:
        scale_formants(score, size)
    marks.append(perf_counter())
    # make the freakign sound
    samples = render(score, size=size, vocoder=vocoder)
    marks.append(perf_counter())
    steps = ("phonemes", "score", "render")
    timings = {step: marks[i + 1] - marks[i] for i, step in enumerate(steps)}
    # creates one object containing everything
    return Speech(text, samples, SAMPLE_RATE, words, segments, score, timings)
