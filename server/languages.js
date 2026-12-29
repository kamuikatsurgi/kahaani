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
export const isLang = (l) => Object.hasOwn(LANGUAGES, l);
