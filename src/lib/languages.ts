/** The languages the free checks can find in a posting, by their English names. Used by server and client parts alike. */
export const LANGUAGES = [
  "Arabic", "Bulgarian", "Catalan", "Chinese", "Croatian", "Czech", "Danish", "Dutch", "English", "Estonian", "Finnish", "French", "German", "Greek",
  "Hebrew", "Hindi", "Hungarian", "Icelandic", "Italian", "Japanese", "Korean", "Latvian", "Lithuanian", "Luxembourgish", "Norwegian", "Persian",
  "Polish", "Portuguese", "Romanian", "Russian", "Serbian", "Slovak", "Slovenian", "Spanish", "Swedish", "Turkish", "Ukrainian", "Urdu",
] as const;
export type Language = (typeof LANGUAGES)[number];

/** "work": good enough to work in. "some": you speak it, below the level most jobs ask. */
export const LANGUAGE_LEVELS = ["work", "some"] as const;
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];

/** The languages the app writes letters, answers and messages in, by the code of a posting's language. The PDF's fonts print them all. */
export const WRITABLE: Record<string, Language> = {
  en: "English", de: "German", nl: "Dutch", fr: "French", es: "Spanish", it: "Italian", pt: "Portuguese", sv: "Swedish", da: "Danish", no: "Norwegian", fi: "Finnish", pl: "Polish",
};
