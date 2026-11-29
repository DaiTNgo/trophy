import { describe, expect, it } from "vite-plus/test";
import { matchesSearch, normalizeSearchText } from "./search-text";

describe("accent-insensitive search", () => {
  it("strips Vietnamese diacritics including đ", () => {
    expect(normalizeSearchText("Phường  Ba Đình")).toBe("phuong ba dinh");
  });

  it("matches a ward typed without accents", () => {
    expect(matchesSearch("Phường Ba Đình", "ba dinh")).toBe(true);
    expect(matchesSearch("Đặc khu Cô Tô", "co to")).toBe(true);
  });

  it("matches words in any order and ignores the ward prefix", () => {
    expect(matchesSearch("Thành phố Hồ Chí Minh", "minh ho")).toBe(true);
  });

  it("rejects labels missing a word", () => {
    expect(matchesSearch("Phường Ba Đình", "ba vi")).toBe(false);
  });

  it("matches everything for an empty query", () => {
    expect(matchesSearch("Xã Sóc Sơn", "  ")).toBe(true);
  });
});
