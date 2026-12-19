import argparse
import re
import sys
import time
from pathlib import Path

import sounddevice
from rich.console import Console
from rich.live import Live
from rich.padding import Padding
from rich.text import Text

from display import AMBER, DIM, SOFT, sound_map, stage, steps, strips
from tinman import speak
from tinman.models import Speech
from tinman.phonemes import phrase_error
from tinman.wav import save

OUTPUTS = Path(__file__).parent / "outputs"
DEFAULTS = {"pitch": 110.0, "speed": 1.0, "breath": 10.0, "size": 1.0}
# lowest, highest, unit and meaning. help, checks and flags all read this
DIALS = {
    "pitch": (60, 260, " hz", "how high the voice sounds"),
    "speed": (0.5, 2, "x", "how fast the words pass"),
    "breath": (0, 100, "%", "air mixed into the buzz"),
    "size": (0.7, 1.45, "x", "a longer mouth sounds bigger"),
}


def dial_error(name: str, value: float) -> str:
    low, high, unit, what = DIALS[name]
    return "" if low <= value <= high else f"{name} goes from {low}{unit} to {high}{unit}"


# remembers your settings and the last line while the app is open
class Session:
    def __init__(self, console: Console, play: bool, dials: dict[str, float], vocoder: bool):
        self.console = console
        self.play = play
        self.dials = dials
        self.vocoder = vocoder
        self.last: Speech | None = None

    def header(self) -> None:
        self.console.print()
        self.console.print(Text("  tinman", style=f"bold {AMBER}"))
        self.console.print(Text("  a computer that talks", style=SOFT))
        self.console.print(Text("  type up to 5 words and press enter.  /help for more", style=DIM))
        self.console.print()

    def help(self) -> None:
        rows = [
            (f"/{name} {DEFAULTS[name]:g}", f"{what}, {low} to {high}{unit}")
            for name, (low, high, unit, what) in DIALS.items()
        ]
        rows += [
            ("/vocoder", "the voice plays a synth chord, on or off"),
            ("/reset", "put every setting back"),
            ("/again", "say the last line again"),
            ("/quit", "leave"),
        ]
        for command, what in rows:
            self.console.print(Text.assemble(("  " + command.ljust(14), AMBER), (what, SOFT)))
        self.console.print()

    # handles anything that starts with a slash. false means quit
    def command(self, line: str) -> bool:
        name, *rest = line[1:].lower().split() or [""]
        if name in ("quit", "exit", "q"):
            return False
        if name == "help":
            self.help()
        elif name in DIALS:
            self.turn(name, rest[0] if rest else "")
        elif name == "vocoder":
            self.vocoder = not self.vocoder
            self.note(f"vocoder is {'on' if self.vocoder else 'off'}")
        elif name == "reset":
            self.dials, self.vocoder = dict(DEFAULTS), False
            self.note("everything is back to normal")
        elif name == "again" and self.last:
            self.say(self.last.text)
        elif name == "again":
            self.fail("nothing to repeat yet")
        else:
            self.fail(f"there is no /{name}, try /help")
        return True

    # reads or changes one dial
    def turn(self, name: str, text: str) -> None:
        unit = DIALS[name][2]
        if not text:
            self.note(f"{name} is {self.dials[name]:g}{unit}")
            return
        try:
            value = float(text)
        except ValueError:
            self.fail(f"{name} needs a number, like /{name} {DEFAULTS[name]:g}")
            return
        error = dial_error(name, value)
        if error:
            self.fail(error)
            return
        self.dials[name] = value
        self.note(f"{name} is {value:g}{unit}")

    def note(self, message: str) -> None:
        self.console.print(Text("  " + message, style=DIM))
        self.console.print()

    def fail(self, message: str) -> None:
        self.console.print(Text("  ✗ " + message, style="#EC4A28"))
        self.console.print()

    # checks the line, makes the speech and performs it
    def say(self, line: str) -> bool:
        error = phrase_error(line)
        if error:
            self.fail(error)
            return False
        speech = speak(
            line,
            self.dials["pitch"],
            self.dials["speed"],
            breath=self.dials["breath"] / 100,
            size=self.dials["size"],
            vocoder=self.vocoder,
        )
        self.last = speech
        self.console.print()
        self.console.print(Padding(sound_map(speech), (0, 2)))
        self.console.print()
        self.console.print(steps(speech, self.vocoder))
        self.console.print()
        self.perform(speech)
        return True

    # saves the wav, plays it and redraws the screen while it plays
    def perform(self, speech: Speech) -> None:
        path = save(speech, OUTPUTS / f"{slug(speech.text)}.wav")
        width = max(20, min(self.console.width - 12, 72))
        wave, pitch = strips(speech, width)
        playing = self.play and self.start(speech)
        clock = time.perf_counter()
        with Live(
            stage(speech, wave, pitch, 0.0), console=self.console, refresh_per_second=30
        ) as live:
            while playing:
                elapsed = time.perf_counter() - clock
                if elapsed > speech.duration:
                    break
                live.update(stage(speech, wave, pitch, elapsed))
                time.sleep(1 / 60)
            saved = path.relative_to(Path(__file__).parent).as_posix()
            live.update(stage(speech, wave, pitch, speech.duration, saved=saved))
        self.console.print()

    def start(self, speech: Speech) -> bool:
        try:
            sounddevice.play(speech.samples, speech.sample_rate)
            return True
        except sounddevice.PortAudioError:
            self.fail("no speakers found, so the sound was only saved")
            return False


def slug(text: str) -> str:
    return "-".join(re.findall(r"[a-z]+", text.lower()))


# reads the flags you typed after cli.py
def options() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="tinman, a computer that talks")
    parser.add_argument("text", nargs="*", help="say this once and exit, up to 5 words")
    for name, (low, high, unit, what) in DIALS.items():
        parser.add_argument(
            f"--{name}",
            type=float,
            default=DEFAULTS[name],
            help=f"{what}, {low} to {high}{unit}".replace("%", "%%"),
        )
    parser.add_argument("--vocoder", action="store_true", help="the voice plays a synth chord")
    parser.add_argument("--silent", action="store_true", help="save the wav without playing it")
    args = parser.parse_args()
    for name in DIALS:
        error = dial_error(name, getattr(args, name))
        if error:
            parser.error(error)
    return args


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    args = options()
    console = Console(highlight=False, legacy_windows=False)
    dials = {name: getattr(args, name) for name in DIALS}
    session = Session(console, not args.silent, dials, args.vocoder)
    if args.text:
        sys.exit(0 if session.say(" ".join(args.text)) else 1)

    session.header()
    while True:
        try:
            line = console.input(f"[{AMBER}]  › [/]").strip()
        except (KeyboardInterrupt, EOFError):
            console.print()
            break
        try:
            if line.startswith("/"):
                if not session.command(line):
                    break
            elif line:
                session.say(line)
        except KeyboardInterrupt:
            sounddevice.stop()
            console.print()


if __name__ == "__main__":
    main()
