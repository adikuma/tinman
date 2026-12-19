// a short name for finding things on the page
export const $ = (selector) => document.querySelector(selector)
export const input = $(".preset input"),
  pad = $(".mouth"),
  roll = $(".roll"),
  mode = $(".mode")
