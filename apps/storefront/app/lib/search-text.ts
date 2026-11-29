/** Lowercase, strip Vietnamese diacritics (incl. đ) and collapse spaces for accent-insensitive search. */
export function normalizeSearchText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** True when every word of the query appears in the label ("ba dinh" matches "Phường Ba Đình"). */
export function matchesSearch(label: string, query: string) {
  const words = normalizeSearchText(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalizeSearchText(label);
  return words.every((word) => haystack.includes(word));
}
