// Languages supported end to end (Saaras, 105B, Bulbul v3 and voice cloning).
// Speakers follow Sarvam's per-language recommendations for bulbul:v3.
export const LANGUAGES = {
  "hi-IN": { name: "Hindi", native: "हिन्दी", female: "priya", male: "ashutosh" },
  "en-IN": { name: "English", native: "English", female: "ishita", male: "ratan" },
  "bn-IN": { name: "Bengali", native: "বাংলা", female: "roopa", male: "rehan" },
  "gu-IN": { name: "Gujarati", native: "ગુજરાતી", female: "priya", male: "ratan" },
  "kn-IN": { name: "Kannada", native: "ಕನ್ನಡ", female: "neha", male: "shubh" },
  "ml-IN": { name: "Malayalam", native: "മലയാളം", female: "pooja", male: "shubh" },
  "mr-IN": { name: "Marathi", native: "मराठी", female: "priya", male: "ratan" },
  "od-IN": { name: "Odia", native: "ଓଡ଼ିଆ", female: "ritu", male: "shubh" },
  "pa-IN": { name: "Punjabi", native: "ਪੰਜਾਬੀ", female: "roopa", male: "mani" },
  "ta-IN": { name: "Tamil", native: "தமிழ்", female: "ishita", male: "ratan" },
  "te-IN": { name: "Telugu", native: "తెలుగు", female: "neha", male: "ratan" },
};
// How family titles are written in each language. Models otherwise swap them (Nana for Dada)
// or misspell them, which is the one mistake every family notices.
const TITLES = ["Nana", "Nani", "Dada", "Dadi", "Thatha", "Paati"];
const SPELLED = {
  "hi-IN": "नाना नानी दादा दादी ताता पाटी", "mr-IN": "नाना नानी दादा दादी ताता पाटी", "bn-IN": "নানা নানি দাদা দাদি তাতা পাটি",
  "gu-IN": "નાના નાની દાદા દાદી તાતા પાટી", "pa-IN": "ਨਾਨਾ ਨਾਨੀ ਦਾਦਾ ਦਾਦੀ ਤਾਤਾ ਪਾਟੀ", "od-IN": "ନାନା ନାନୀ ଦାଦା ଦାଦୀ ତାତା ପାଟି",
  "ta-IN": "நானா நானி தாதா தாதி தாத்தா பாட்டி", "te-IN": "నానా నానీ దాదా దాదీ తాతా పాటీ", "kn-IN": "ನಾನಾ ನಾನಿ ದಾದಾ ದಾದಿ ತಾತಾ ಪಾಟಿ", "ml-IN": "നാനാ നാനി ദാദാ ദാദി താത്താ പാട്ടി",
};
export const titles = (from, to) => {
  const side = (l) => SPELLED[l]?.split(" ") ?? TITLES, a = side(from), b = side(to);
  return a.map((t, i) => `${t} = ${b[i]}`).join(", ");
};
export const isLang = (l) => Object.hasOwn(LANGUAGES, l);
