/** Seasonal wave and wind estimates at Phuket piers. */
import type { Lang, LatLngTuple } from "@shared/types";
import { text } from "./i18n";

export type MaritimeFlag = "green" | "yellow" | "red";

export interface PierMaritimeStatus {
  pierId: string;
  nameEn: string;
  nameTh: string;
  coordinates: LatLngTuple;
  destinations: string[];
  flag: MaritimeFlag;
  waveHeightM: number;
  windSpeedKph: number;
  statusLabelEn: string;
  statusLabelTh: string;
  advisoryEn: string;
  advisoryTh: string;
  updatedAt: string;
}

export interface MaritimeOverview {
  flag: MaritimeFlag;
  waveHeightM: number;
  windSpeedKph: number;
  modelSummary: {
    en: string;
    th: string;
  };
  piers: PierMaritimeStatus[];
  openSeaExposure: "sheltered" | "moderate" | "rough" | "dangerous";
  updatedAt: string;
}

export const PHUKET_PIERS: {
  id: string;
  nameEn: string;
  nameTh: string;
  coordinates: LatLngTuple;
  destinations: string[];
  exposure: "open_sea" | "partially_sheltered" | "sheltered_bay";
}[] = [
  {
    id: "rassada",
    nameEn: "Rassada Pier",
    nameTh: "ท่าเรือรัษฎา",
    coordinates: [7.87287, 98.41478],
    destinations: ["Koh Phi Phi", "Ao Nang", "Railay Beach", "Koh Lanta"],
    exposure: "open_sea", // Crosses open Andaman Sea to Phi Phi
  },
  {
    id: "chalong",
    nameEn: "Chalong Pier",
    nameTh: "ท่าเรือฉลอง",
    coordinates: [7.81939, 98.35099],
    destinations: ["Coral Island (Koh Hey)", "Koh Racha Yai", "Racha Noi"],
    exposure: "open_sea", // Direct south Andaman swell
  },
  {
    id: "bang-rong",
    nameEn: "Bang Rong Pier",
    nameTh: "ท่าเรือบางโรง",
    coordinates: [8.04927, 98.41591],
    destinations: ["Koh Yao Noi", "Koh Yao Yai", "Phang Nga"],
    exposure: "sheltered_bay", // Sheltered inside Phang Nga Bay
  },
  {
    id: "ao-po",
    nameEn: "Ao Po Grand Marina",
    nameTh: "อ่าวปอ แกรนด์ มารีน่า",
    coordinates: [8.0672, 98.4419],
    destinations: ["Phang Nga Bay", "James Bond Island", "Krabi Yacht Charter"],
    exposure: "partially_sheltered",
  },
];

const waveLabel = text(
  "Modelled waves", "ความสูงคลื่นจำลอง", "模拟浪高", "모델 파고",
  "Modellierte Wellenhöhe", "Houle modélisée", "Oleaje modelado"
);

export function modelledWaveLabel(height: number | undefined, lang: Lang = "en"): string {
  const value = height != null && Number.isFinite(height) && height >= 0
    ? new Intl.NumberFormat(lang, { style: "unit", unit: "meter", unitDisplay: "short" }).format(height)
    : "—";
  return `${waveLabel[lang]} ${value}`;
}

/** Classify seasonal model conditions for display on the map. */
export function evaluateMaritimeSafety(
  waveHeightM: number,
  windSpeedKph: number,
  isMonsoonSquall = false
): {
  flag: MaritimeFlag;
  statusLabelEn: string;
  statusLabelTh: string;
  modelSummary: { en: string; th: string };
} {
  if (waveHeightM >= 2.0 || windSpeedKph >= 42 || isMonsoonSquall) {
    return {
      flag: "red",
      statusLabelEn: "High modelled sea risk",
      statusLabelTh: "แบบจำลองประเมินความเสี่ยงทางทะเลสูง",
      modelSummary: {
        en: "The seasonal model indicates rough conditions. Check sailings with the operator.",
        th: "แบบจำลองประเมินว่าทะเลมีคลื่นลมแรง โปรดตรวจสอบเที่ยวเรือกับผู้ให้บริการ",
      },
    };
  }

  // Yellow Flag: Waves 1.4m–2.0m OR Wind 28–42 km/h
  if (waveHeightM >= 1.4 || windSpeedKph >= 28) {
    return {
      flag: "yellow",
      statusLabelEn: "Elevated modelled sea risk",
      statusLabelTh: "แบบจำลองประเมินความเสี่ยงทางทะเลสูงขึ้น",
      modelSummary: {
        en: "The seasonal model indicates elevated waves or wind.",
        th: "แบบจำลองประเมินว่าคลื่นสูงขึ้นหรือลมแรงขึ้น",
      },
    };
  }

  // Green Flag: Waves < 1.4m AND Wind < 28 km/h
  return {
    flag: "green",
    statusLabelEn: "Low modelled sea risk",
    statusLabelTh: "แบบจำลองประเมินความเสี่ยงทางทะเลต่ำ",
    modelSummary: {
      en: "The seasonal model indicates lower waves and wind.",
      th: "แบบจำลองประเมินว่าคลื่นและลมอยู่ในระดับต่ำ",
    },
  };
}

/**
 * Get comprehensive maritime overview across all 4 Phuket tourist piers.
 */
export function getMaritimeOverview(
  baseWaveM: number,
  baseWindKph: number,
  isMonsoon = false,
  now = new Date()
): MaritimeOverview {
  const overall = evaluateMaritimeSafety(baseWaveM, baseWindKph, isMonsoon && baseWaveM >= 1.8);

  const piers: PierMaritimeStatus[] = PHUKET_PIERS.map((p) => {
    // Open sea piers (Rassada & Chalong) get full swell; sheltered bay gets dampened waves
    const waveMod =
      p.exposure === "open_sea"
        ? 1.0
        : p.exposure === "partially_sheltered"
          ? 0.8
          : 0.6;

    const pierWave = Math.round(baseWaveM * waveMod * 10) / 10;
    const pierSafety = evaluateMaritimeSafety(pierWave, baseWindKph);

    return {
      pierId: p.id,
      nameEn: p.nameEn,
      nameTh: p.nameTh,
      coordinates: p.coordinates,
      destinations: p.destinations,
      flag: pierSafety.flag,
      waveHeightM: pierWave,
      windSpeedKph: Math.round(baseWindKph),
      statusLabelEn: pierSafety.statusLabelEn,
      statusLabelTh: pierSafety.statusLabelTh,
      advisoryEn: pierSafety.modelSummary.en,
      advisoryTh: pierSafety.modelSummary.th,
      updatedAt: now.toISOString(),
    };
  });

  const exposure: MaritimeOverview["openSeaExposure"] =
    baseWaveM >= 3.0 ? "dangerous" : baseWaveM >= 2.0 ? "rough" : baseWaveM >= 1.4 ? "moderate" : "sheltered";

  return {
    flag: overall.flag,
    waveHeightM: baseWaveM,
    windSpeedKph: baseWindKph,
    modelSummary: overall.modelSummary,
    piers,
    openSeaExposure: exposure,
    updatedAt: now.toISOString(),
  };
}
