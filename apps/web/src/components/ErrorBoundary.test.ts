import { describe, expect, it } from "vitest";
import { isChunkLoadError } from "./ErrorBoundary";

describe("isChunkLoadError", () => {
  it("reconhece chunk antigo/cache", () => {
    expect(isChunkLoadError(new Error("Failed to fetch dynamically imported module"))).toBe(true);
    expect(isChunkLoadError(new Error("Loading chunk 42 failed"))).toBe(true);
  });
  it("não trata erro comum como chunk", () => {
    expect(isChunkLoadError(new Error("Algo deu errado"))).toBe(false);
  });
});
