/**
 * Factors the console's figures share: CO₂, the usual trip's length, the taxi
 * fare a rider saves, and what a bus costs a year. Each names its source.
 * What one trip costs is in tripCost.ts.
 */

export const ROI_CONSTANTS = {
  // Daily arriving passengers, weighted average of peak (~6,500) and
  // off-peak (~2,400) days. Source: Phuket International Airport
  // arrivals statistics 2024 (peak-day-flights.json fixture).
  avgArrivingPaxPerDay: 4350,

  // Annual operating cost per bus: fuel + driver salary + insurance +
  // maintenance + depreciation. Source: PKSB 2024 statement +
  // Bangkok Mass Transit Authority cost benchmarks.
  // Fuel:        ~฿340k  (35,000 km × 9 km/L × ฿29/L diesel)
  // Driver:      ~฿310k  (1.5 drivers × ฿165k base + benefits)
  // Maintenance: ~฿80k   (parts + service contracts)
  // Insurance:   ~฿70k   (commercial policy)
  // Total:       ~฿800k
  operatingCostPerBusYear: 800_000,

  // Per-bus capex for telemetry hardware + dispatch software seat.
  // Source: GoSwift commercial transit telemetry quote 2024.
  // GPS tracker:        ฿18k
  // Tablet + dock:      ฿42k
  // Camera (optional):  ฿35k
  // Software seat:      ฿120k/3yr amortized
  // Installation:       ฿35k
  // Total:              ~฿250k
  systemCapexPerBus: 250_000,

  // CO₂ emissions per passenger-km. Source: APTA "Public Transportation's
  // Role in Responding to Climate Change" 2018 update.
  co2KgPerPaxKmCar: 0.21,
  co2KgPerPaxKmBus: 0.06,

  // Average trip distance, weighted across the four destination clusters
  // (Patong, Karon/Kata, Phuket Town, Kamala/Surin, Rawai, Laguna).
  avgTripKm: 28,

  // Average Grab fare markup over a ฿100 bus fare on the airport corridor.
  // Source: in-app Grab quotes at randomly sampled times Q3 2024.
  // Patong:    ฿800–1,000 (markup ~฿700–900)
  // Old Town:  ฿400–700   (markup ~฿300–600)
  // Kata:      ฿500–900   (markup ~฿400–800)
  // Weighted: ~฿620.
  grabMarkupOverBus: 620
} as const;
