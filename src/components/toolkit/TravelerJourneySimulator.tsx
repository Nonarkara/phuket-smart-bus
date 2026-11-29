/**
 * TravelerJourneySimulator — playable tourist experience simulator.
 *
 * Turns abstract demographic and travel behavior models into an interactive,
 * empathetic experience. A reader picks a traveler persona, selects their
 * transport mode (Smart Bus vs Grab vs Minivan), and watches their journey,
 * costs, delays, and friction play out in real time.
 */

import { useState } from "react";
import { FARE_THB } from "../../engine/demandSupplyEngine";
import { getPublishedCorridorLeg } from "../../engine/riderDeparture";

interface Persona {
  id: string;
  name: string;
  badge: string;
  origin: string;
  flightTime: string;
  readyMin: number;
  deadlineMin?: number;
  board: string;
  alight: string;
  destination: string;
  taxi: { fare: number; ride: number };
  vanRide: number;
  paxCount: number;
  luggage: string;
  budgetThb: number;
  motivation: string;
}

const PERSONAS: Persona[] = [
  {
    id: "elena",
    name: "Elena",
    badge: "Backpacker",
    origin: "Berlin (via Singapore)",
    flightTime: "21:30 (Late Night)",
    readyMin: 22 * 60 + 10,
    board: "Phuket Airport",
    alight: "PEA Patong",
    destination: "Patong Beach (Hostel)",
    taxi: { fare: 750, ride: 45 },
    vanRide: 75,
    paxCount: 1,
    luggage: "15 kg backpack",
    budgetThb: 500,
    motivation: "Wants affordable, safe transit without getting scammed by unmetered taxis."
  },
  {
    id: "somchai",
    name: "Somchai",
    badge: "Family",
    origin: "Bangkok (Suvarnabhumi)",
    flightTime: "11:15 (Mid-day)",
    readyMin: 11 * 60 + 40,
    board: "Phuket Airport",
    alight: "Kata Palm",
    destination: "Kata Beach (Resort)",
    taxi: { fare: 850, ride: 60 },
    vanRide: 90,
    paxCount: 4,
    luggage: "3 large suitcases + stroller",
    budgetThb: 1500,
    motivation: "Values convenience and luggage space for young kids and elderly parents."
  },
  {
    id: "chen",
    name: "Chen",
    badge: "Couple",
    origin: "Chengdu (Direct Charter)",
    flightTime: "14:20 (Peak Afternoon)",
    readyMin: 15 * 60,
    board: "Phuket Airport",
    alight: "Phuket Old Town",
    destination: "Phuket Old Town",
    taxi: { fare: 550, ride: 35 },
    vanRide: 90,
    paxCount: 2,
    luggage: "2 carry-on bags",
    budgetThb: 800,
    motivation: "First time in Thailand; wants easy English/Chinese signage and electronic payment."
  },
  {
    id: "liam",
    name: "Liam",
    badge: "Remote worker",
    origin: "Living in Rawai",
    flightTime: "08:30 (Morning Departure)",
    readyMin: 5 * 60 + 30,
    deadlineMin: 7 * 60,
    board: "Rawai Beach",
    alight: "Phuket Airport",
    destination: "Phuket Airport (HKT)",
    taxi: { fare: 850, ride: 60 },
    vanRide: 90,
    paxCount: 1,
    luggage: "1 cabin roller + laptop bag",
    budgetThb: 400,
    motivation: "Frequent flyer doing a visa run; needs predictable arrival time."
  }
];

type TransportMode = "bus" | "grab" | "minivan";
const VAN_FARE = 200;
const MODE_LABELS: { id: TransportMode; label: string }[] = [
  { id: "bus", label: "Smart Bus" },
  { id: "grab", label: "Taxi / Grab" },
  { id: "minivan", label: "Shared van" },
];
const baht = (amount: number) => `฿${amount.toLocaleString("en-US")}`;
function clock(minute: number) {
  const hh = String(Math.floor(minute / 60) % 24).padStart(2, "0");
  const mm = String(minute % 60).padStart(2, "0");
  return `${hh}:${mm}${minute >= 1440 ? " next day" : ""}`;
}

function getOutcome(p: Persona, mode: TransportMode) {
  const bus = mode === "bus" ? getPublishedCorridorLeg(p.board, p.alight, p.deadlineMin === undefined ? "fwd" : "rev", p.readyMin) : null;
  if (mode === "bus" && !bus) return null;
  const waitMin = bus ? bus.departureMin - p.readyMin : mode === "grab" ? 4 : 30;
  const travelMin = bus ? bus.arrivalMin - bus.departureMin : mode === "grab" ? p.taxi.ride : p.vanRide;
  const fareTotal = mode === "bus" ? p.paxCount * FARE_THB : mode === "grab" ? p.taxi.fare : p.paxCount * VAN_FARE;
  const totalTime = waitMin + travelMin;
  return {
    fareTotal,
    farePerPerson: fareTotal / p.paxCount,
    waitMin,
    travelMin,
    totalTime,
    isWithinBudget: fareTotal <= p.budgetThb,
    co2Kg: mode === "bus" ? 1.2 * p.paxCount : mode === "grab" ? 6.8 : 3.5,
    summary: bus
      ? `Board at ${p.board} at ${clock(bus.departureMin)}. The timetable puts you at ${p.alight} at ${clock(bus.arrivalMin)}. Allow extra time to reach your door.`
      : mode === "grab"
        ? `A private ride at a sample fare of ${baht(fareTotal)} for the party. Dispatch time and traffic are assumptions, not a quote.`
        : "This example allows 30 minutes to fill seats and extra time for shared drop-offs. Confirm a van serves this trip before relying on it.",
  };
}

export function TravelerJourneySimulator() {
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>("elena");
  const [selectedMode, setSelectedMode] = useState<TransportMode>("bus");

  const persona = PERSONAS.find((p) => p.id === selectedPersonaId) ?? PERSONAS[0];

  const outcome = getOutcome(persona, selectedMode);
  const arrivesBy = persona.deadlineMin === undefined || !outcome ? null : persona.readyMin + outcome.totalTime <= persona.deadlineMin;

  return (
    <section className="tjs-container" aria-labelledby="tjs-title">
      <header className="tjs-head">
        <span className="tk-kicker">Interactive experiment · Phuket</span>
        <h2 id="tjs-title">Same island, different trip</h2>
        <p className="tjs-subtitle">
          Pick a fictional traveller and compare the wait, the fare and whether the trip works.
        </p>
      </header>

      {/* Persona Selector */}
      <div className="tjs-personas" role="group" aria-label="Select traveller">
        {PERSONAS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={selectedPersonaId === p.id}
            className={`tjs-persona-card ${selectedPersonaId === p.id ? "is-selected" : ""}`}
            onClick={() => setSelectedPersonaId(p.id)}
          >
            <span className="tjs-persona-badge">{p.badge}</span>
            <div className="tjs-persona-meta">
              <strong>{p.name}</strong>
              <small>{p.destination}</small>
            </div>
          </button>
        ))}
      </div>

      {/* Selected Persona Brief */}
      <div className="tjs-brief">
        <div className="tjs-brief__item">
          <span className="tjs-brief__label">Origin & Flight</span>
          <strong>{persona.origin} · flight {persona.flightTime} · ready {clock(persona.readyMin)}</strong>
        </div>
        <div className="tjs-brief__item">
          <span className="tjs-brief__label">Party Size & Bags</span>
          <strong>{persona.paxCount} pax · {persona.luggage}</strong>
        </div>
        <div className="tjs-brief__item">
          <span className="tjs-brief__label">Party budget</span>
          <strong>{baht(persona.budgetThb)}{persona.deadlineMin !== undefined ? ` · airport target ${clock(persona.deadlineMin)}` : ""}</strong>
        </div>
        <div className="tjs-brief__item">
          <span className="tjs-brief__label">Primary Goal</span>
          <em>{persona.motivation}</em>
        </div>
      </div>

      {/* Mode Selector */}
      <div className="tjs-modes">
        <div className="tjs-modes__group" role="group" aria-label="Select transport mode">
          {MODE_LABELS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={selectedMode === id}
              className={`tjs-mode-btn ${selectedMode === id ? "is-active" : ""}`}
              onClick={() => setSelectedMode(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Outcome Dashboard */}
      <div className="tjs-results" role="region" aria-label="Trip outcome">
        {outcome ? <>
        <div className="tjs-results__scorecard">
          <div className="tjs-metric">
            <span className="tjs-metric__label">Total Cost</span>
            <strong className={`tjs-metric__value ${outcome.isWithinBudget ? "is-good" : "is-warn"}`}>
              {baht(outcome.fareTotal)}
            </strong>
            <small className="tjs-metric__sub">
              {baht(outcome.farePerPerson)} / person
              {outcome.isWithinBudget ? " · within budget" : " · OVER budget"}
            </small>
          </div>

          <div className="tjs-metric">
            <span className="tjs-metric__label">Wait at Curb</span>
            <strong className="tjs-metric__value">
              {outcome.waitMin} min
            </strong>
            <small className="tjs-metric__sub">
              {selectedMode === "bus" ? "published timetable" : selectedMode === "grab" ? "sample dispatch" : "sample seat-fill wait"}
            </small>
          </div>

          <div className="tjs-metric">
            <span className="tjs-metric__label">Total Journey Time</span>
            <strong className="tjs-metric__value">
              {outcome.totalTime} min
            </strong>
            <small className="tjs-metric__sub">
              {outcome.travelMin}m en-route + {outcome.waitMin}m wait
            </small>
          </div>

          <div className="tjs-metric">
            <span className="tjs-metric__label">Carbon Footprint</span>
            <strong className="tjs-metric__value is-good">
              {outcome.co2Kg.toFixed(1)} kg CO₂
            </strong>
            <small className="tjs-metric__sub">
              Illustrative · party total
            </small>
          </div>
        </div>

        {/* Narrative Journey Breakdown */}
        <div className="tjs-storyboard">
          <div className="tjs-storyboard__title">Journey Simulation Breakdown</div>
          {arrivesBy !== null && <p className="tjs-deadline" role="status">
            {arrivesBy ? "Meets" : "Misses"} the {clock(persona.deadlineMin!)} airport target: arrives at {clock(persona.readyMin + outcome.totalTime)}.
          </p>}
          <p className="tjs-storyboard__summary">{outcome.summary}</p>
          <div className="tjs-storyboard__steps">
            <div className="tjs-step">
              <span className="tjs-step__time">00:00</span>
              <div className="tjs-step__desc">
                <strong>{persona.deadlineMin === undefined ? "Ready outside Phuket Airport" : "Ready to leave Rawai"}</strong>
                <span>{clock(persona.readyMin)} in this scenario, before waiting for transport.</span>
              </div>
            </div>
            <div className="tjs-step">
              <span className="tjs-step__time">+{outcome.waitMin}m</span>
              <div className="tjs-step__desc">
                <strong>Boarding & Departure</strong>
                <span>
                  {selectedMode === "bus"
                    ? `Board at the published stop and pay ${baht(FARE_THB)} per person.`
                    : selectedMode === "grab"
                      ? "Driver arrives at pick-up zone in white sedan. Trunk fits all bags."
                      : "Board after the assumed shared-van wait."}
                </span>
              </div>
            </div>
            <div className="tjs-step">
              <span className="tjs-step__time">+{outcome.totalTime}m</span>
              <div className="tjs-step__desc">
                <strong>Arrival at {persona.destination}</strong>
                <span>
                  {selectedMode === "bus"
                    ? `Alight at ${persona.alight}; onward walking time is not included.`
                    : selectedMode === "grab"
                      ? "Direct drop-off at resort front steps."
                      : "Shared stops add time; the order depends on the other riders."}
                </span>
              </div>
            </div>
          </div>
        </div>
        </> : <p className="tjs-deadline" role="status">No direct Smart Bus trip to {persona.destination} on the published Airport–Rawai corridor. Try another mode here, or <a href="https://bus.nonarkara.org/">check the rider app</a> for actual service.</p>}
        <p className="tjs-assumptions">Bus times use the published corridor timetable. Other waits, prices and emissions are scenario assumptions, not live measurements or booking quotes.</p>
      </div>
    </section>
  );
}
