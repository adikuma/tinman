import json
import re
from functools import cache

from tinman.models import Phone, Word
from tinman.paths import DATA

# how long to rest after each mark in seconds
PAUSES = {",": 0.2, ";": 0.25, ":": 0.25, ".": 0.4, "!": 0.4, "?": 0.4}
ONES = (
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen "
    "fifteen sixteen seventeen eighteen nineteen"
).split()
MAX_LETTERS, MAX_WORDS = 24, 5
TENS = "- - twenty thirty forty fifty sixty seventy eighty ninety".split()


# returns what is wrong with a line or an empty string when it is fine
def phrase_error(text: str) -> str:
    if re.search(r"[^a-zA-Z '’.,!?;:]", text):
        return "English letters only"
    words = re.findall(r"[a-z]+(?:'[a-z]+)*", text.lower().replace("’", "'"))
    if len(text) > MAX_LETTERS or len(words) > MAX_WORDS:
        return f"Max {MAX_WORDS} words · {MAX_LETTERS} characters"
    return "" if words else "Type a word to begin"


# every word and its sounds. the cache means the file is only read once
@cache
def dictionary() -> dict[str, list[str]]:
    entries: dict[str, list[str]] = {}
    for line in (DATA / "cmudict.dict").read_text(encoding="utf-8").splitlines():
        parts = line.split("#")[0].split()
        if parts and "(" not in parts[0]:
            entries.setdefault(parts[0], parts[1:])
    return entries


@cache
def spelling() -> dict[str, str]:
    return json.loads((DATA / "spelling.json").read_text(encoding="utf-8"))


# 305 becomes three hundred five
def number_words(n: int) -> str:
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + ("" if n % 10 == 0 else " " + ONES[n % 10])
    if n < 1000:
        rest = "" if n % 100 == 0 else " " + number_words(n % 100)
        return ONES[n // 100] + " hundred" + rest
    if n < 1_000_000:
        rest = "" if n % 1000 == 0 else " " + number_words(n % 1000)
        return number_words(n // 1000) + " thousand" + rest
    return " ".join(ONES[int(d)] for d in str(n))


# guesses the sounds of a word the dictionary does not know
def spell(word: str) -> list[str]:
    word = re.sub(r"(.)\1+", r"\1", word.replace("'", ""))
    if len(word) > 3 and word.endswith("e") and word[-2] not in "aeiou":
        word = word[:-1]
    sounds: list[str] = []
    stressed = False
    i = 0
    while i < len(word):
        if word[i] == "c" and word[i + 1 : i + 2] in ("e", "i", "y"):
            pattern, result = "c", "S"
        elif word[i] == "y" and i == 0:
            pattern, result = "y", "Y"
        else:
            pattern = next((p for p in spelling() if word.startswith(p, i)), word[i])
            result = spelling().get(pattern, "")
        for sound in result.split():
            if sound[-1].isdigit():
                sound = sound[:-1] + ("0" if stressed else "1")
                stressed = True
            sounds.append(sound)
        i += len(pattern)
    return sounds


# splits IH1 into the sound IH and its stress 1
def to_phones(sounds: list[str]) -> list[Phone]:
    phones = []
    for sound in sounds:
        symbol, stress = sound.rstrip("012"), sound[-1]
        if not stress.isdigit():
            phones.append(Phone(symbol, None))
        elif stress == "0" and symbol in ("AH", "ER"):
            phones.append(Phone("AX" if symbol == "AH" else "AXR", 0))
        else:
            phones.append(Phone(symbol, int(stress)))
    return phones


# text goes in and words made of sounds come out
def to_words(text: str) -> list[Word]:
    text = text.lower().replace("’", "'").replace("&", " and ").replace("%", " percent")
    text = re.sub(r"\d+", lambda m: " " + number_words(int(m.group())) + " ", text)
    words: list[Word] = []
    for token in re.findall(r"[a-z']+|[.,!?;:]", text):
        # punctuation is not a sound so it gives the word before it a pause
        if token in PAUSES:
            if words:
                words[-1].pause = max(words[-1].pause, PAUSES[token])
                words[-1].question = token == "?"
            continue
        token = token.strip("'")
        sounds = (dictionary().get(token) or spell(token)) if token else []
        if sounds:
            words.append(Word(token, to_phones(sounds)))
    return words
