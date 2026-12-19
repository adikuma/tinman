import io
import wave
from pathlib import Path

import numpy as np

from tinman.models import Speech


# turns samples between minus one and one
# otherwise they exceed tthe 16bit depth :-0
def to_bytes(speech: Speech) -> bytes:
    pcm = (np.clip(speech.samples, -1.0, 1.0) * 32767).astype("<i2")
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as file:
        # render data
        # mono, 16bit and 24k sample rate
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(speech.sample_rate)
        file.writeframes(pcm.tobytes())
    return buffer.getvalue()


def save(speech: Speech, path: str | Path) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(to_bytes(speech))
    return path
