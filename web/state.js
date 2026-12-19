import { defaults } from "./settings.js"

// everything that is true right now. every file reads and writes this one object
export const state = {
  settings: { ...defaults },
  hand: { f1: 520, f2: 1400 },
  text: "",
  score: null,
  curve: null,
  idle: null,
  loop: false,
  message: "",
  press: null,
  selectedPoint: -1,
  gesture: [],
  gestureStart: 0,
  gestureDuration: 0,
}
