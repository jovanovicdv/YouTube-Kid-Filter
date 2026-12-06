// Shared default settings (used by background.js and options.html)
var YKF_DEFAULTS = {
  enabled: true,
  serverUrl: "http://localhost:1234",
  apiKey: "",
  model: "",
  childAge: 7,
  useThumbnails: true,
  concurrency: 2,
  allowedChannels: [],
  blockedWords: [
    "skibidi", "brainrot", "horror", "scary", "creepy", "jumpscare",
    "3am", "3 am", "backrooms", "huggy wuggy", "siren head", "gone wrong",
    "prank", "murder", "killer", "blood", "exe",
    // Serbian (write in Latin; Cyrillic and š/č/ž/ć/đ are matched automatically; * = any ending)
    "horor*", "strasn*", "najstrasn*", "jeziv*", "najjeziv*", "zastrasujuc*", "ubic*", "ubist*", "krv*", "cudoviste*",
    "duh", "duhovi", "zombi*", "prank*", "psovk*"
  ],
  extraRules: ""
};
