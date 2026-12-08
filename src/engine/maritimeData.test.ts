import { describe, it, expect } from "vitest";
import { evaluateMaritimeSafety, modelledWaveLabel, getMaritimeOverview, PHUKET_PIERS } from "./maritimeData";

describe("maritimeData", () => {
  it("classifies lower modelled waves and wind", () => {
    const safety = evaluateMaritimeSafety(0.8, 15);
    expect(safety.flag).toBe("green");
    expect(safety).not.toHaveProperty("smallBoatsAllowed");
    expect(safety).not.toHaveProperty("ferriesAllowed");
    expect(safety.statusLabelEn).toContain("Low modelled");
  });

  it("issues YELLOW flag caution for waves between 1.4m and 2.0m", () => {
    const safety = evaluateMaritimeSafety(1.6, 25);
    expect(safety.flag).toBe("yellow");
    expect(safety).not.toHaveProperty("smallBoatsAllowed");
    expect(safety).not.toHaveProperty("ferriesAllowed");
    expect(safety.statusLabelEn).toContain("Elevated modelled");
  });

  it("describes rough conditions without assigning sailing permission", () => {
    const safety = evaluateMaritimeSafety(2.4, 30);
    expect(safety.flag).toBe("red");
    expect(safety).not.toHaveProperty("smallBoatsAllowed");
    expect(safety.statusLabelEn).toContain("High modelled");
    expect(safety.statusLabelTh).toContain("แบบจำลอง");
  });

  it("triggers RED flag when wind gusts exceed 42 km/h even if waves are moderate", () => {
    const safety = evaluateMaritimeSafety(1.2, 45);
    expect(safety.flag).toBe("red");
    expect(safety).not.toHaveProperty("smallBoatsAllowed");
  });

  it("distinguishes modelled calm water from missing wave data in rider labels", () => {
    expect(modelledWaveLabel(0)).toContain("0 m");
    expect(modelledWaveLabel(undefined)).toBe("Modelled waves —");
    expect(modelledWaveLabel(2.7, "th")).toContain("ความสูงคลื่นจำลอง");
  });

  it("computes pier statuses correctly across Phuket's 4 major tourist piers", () => {
    const overview = getMaritimeOverview(2.2, 35, true);
    expect(overview.piers.length).toBe(4);
    expect(overview.flag).toBe("red");
    expect(overview).not.toHaveProperty("smallBoatsAllowed");

    // Open sea piers like Rassada should have higher swell than sheltered bay like Bang Rong
    const rassada = overview.piers.find((p) => p.pierId === "rassada")!;
    const bangRong = overview.piers.find((p) => p.pierId === "bang-rong")!;
    expect(rassada.waveHeightM).toBeGreaterThan(bangRong.waveHeightM);
  });
});
