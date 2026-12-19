const PAUSES = { ",": 0.2, ";": 0.25, ":": 0.25, ".": 0.4, "!": 0.4, "?": 0.4 }
export const data = { sounds: {}, spelling: {}, dictionary: {} }

// cuts text into words and punctuation
export function tokens(text) {
  return (
    text
      .toLowerCase()
      .replaceAll("’", "'")
      .match(/[a-z]+(?:'[a-z]+)*|[.,!?;:]/g) ?? []
  )
}

// returns what is wrong with a line or an empty string when it is fine
export function phraseError(text) {
  if (/[^a-zA-Z '’.,!?;:]/.test(text)) return "English letters only"
  if (text.length > 24 || tokens(text).filter((token) => !PAUSES[token]).length > 5)
    return "Max 5 words · 24 characters"
  return ""
}

// guesses the sounds of a word the dictionary does not know
function spell(word) {
  word = word.replaceAll("'", "").replace(/(.)\1+/g, "$1")
  if (word.length > 3 && word.endsWith("e") && !"aeiou".includes(word.at(-2)))
    word = word.slice(0, -1)
  const out = []
  let stressed = false,
    i = 0
  while (i < word.length) {
    let pattern, result
    if (word[i] === "c" && "eiy".includes(word[i + 1] || "-")) [pattern, result] = ["c", "S"]
    else if (word[i] === "y" && i === 0) [pattern, result] = ["y", "Y"]
    else {
      pattern = Object.keys(data.spelling).find((p) => word.startsWith(p, i)) || word[i]
      result = data.spelling[pattern] || ""
    }
    for (let sound of result.split(" ").filter(Boolean)) {
      if (/\d$/.test(sound)) {
        sound = sound.slice(0, -1) + (stressed ? "0" : "1")
        stressed = true
      }
      out.push(sound)
    }
    i += pattern.length
  }
  return out
}

// splits IH1 into the sound IH and its stress 1
function toPhones(list) {
  return list.map((sound) => {
    const symbol = sound.replace(/[012]+$/, ""),
      stress = /\d$/.test(sound) ? +sound.at(-1) : null
    if (stress === 0 && symbol === "AH") return { symbol: "AX", stress }
    if (stress === 0 && symbol === "ER") return { symbol: "AXR", stress }
    return { symbol, stress }
  })
}

function lookup(token) {
  return Object.hasOwn(data.dictionary, token) ? data.dictionary[token].split(" ") : null
}

// text goes in and words made of sounds come out
export function toWords(text) {
  if (phraseError(text)) return []
  const words = []
  for (const token of tokens(text)) {
    if (PAUSES[token]) {
      const last = words.at(-1)
      if (last) {
        last.pause = Math.max(last.pause, PAUSES[token])
        last.question = token === "?"
      }
    } else {
      const list = lookup(token) ?? spell(token)
      if (list.length)
        words.push({ text: token, phones: toPhones(list), pause: 0, question: false })
    }
  }
  return words
}
