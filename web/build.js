import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { presets } from "./settings.js"

process.chdir(fileURLToPath(new URL(".", import.meta.url)))
mkdirSync("dist/data", { recursive: true })
for (const item of [
  "index.html",
  "style.css",
  "main.js",
  "settings.js",
  "state.js",
  "session.js",
  "engine",
  "audio",
  "ui",
  "assets",
]) {
  cpSync(item, `dist/${item}`, { recursive: true })
}
for (const name of ["sounds.json", "spelling.json", "CMUDICT_LICENSE"]) {
  cpSync(`../data/${name}`, `dist/data/${name}`)
}
// read the big dictionary once and keep the first pronunciation of each word
const dictionary = new Map()
for (const line of readFileSync("../data/cmudict.dict", "utf8").split(/\r?\n/)) {
  const [word, ...phones] = line.split("#")[0].trim().split(/\s+/)
  if (phones.length && /^[a-z']+$/.test(word) && !dictionary.has(word))
    dictionary.set(word, phones.join(" "))
}
// the few words the page needs straight away
const initial = new Set(
  [...presets, "say oh low"]
    .join(" ")
    .toLowerCase()
    .match(/[a-z']+/g),
)
const entries = [...dictionary]
writeFileSync(
  "dist/data/presets.json",
  JSON.stringify(Object.fromEntries(entries.filter(([word]) => initial.has(word)))),
)
// one file per first letter so a phone only downloads what it needs
for (const [letter, words] of Object.entries(Object.groupBy(entries, ([word]) => word[0]))) {
  if (/[a-z]/.test(letter))
    writeFileSync(`dist/data/${letter}.json`, JSON.stringify(Object.fromEntries(words)))
}
