import { FlightOffer, SlotDef } from "../types";

/** Mock Flight Service with realistic data */
export class FlightService {
  static SLOT_DEFINITIONS: SlotDef[] = [
    {
      name: "origin",
      prompt: "Where are you flying from? (city or airport code)",
      required: true,
      value: null,
      filled: false,
      dependents: ["search_results", "selection"],
    },
    {
      name: "destination",
      prompt: "Where are you flying to?",
      required: true,
      value: null,
      filled: false,
      dependents: ["search_results", "selection"],
    },
    {
      name: "travelDate",
      prompt: "What date would you like to travel? (e.g., 2025-03-15)",
      required: true,
      value: null,
      filled: false,
      dependents: ["search_results", "selection"],
    },
    {
      name: "passengers",
      prompt: "How many passengers?",
      required: true,
      value: null,
      filled: false,
      dependents: ["search_results"],
      validator: (v) => {
        const n = parseInt(v);
        return n > 0 && n <= 9 ? n : null;
      },
    },
  ];

  /** Generate mock flight results based on search params */
  static search(params: Record<string, any>): FlightOffer[] {
    const { origin, destination, travelDate, passengers } = params;
    const o = (origin || "NYC").toUpperCase().slice(0, 3);
    const d = (destination || "LAX").toUpperCase().slice(0, 3);

    return [
      {
        id: "FL001",
        airline: "SkyWay Airlines",
        origin: o,
        destination: d,
        departure: `${travelDate} 06:00`,
        arrival: `${travelDate} 09:30`,
        duration: "3h 30m",
        price: 249 * (passengers || 1),
        class: "Economy",
        refundable: false,
        cancellationPolicy: "Non-refundable. Changes allowed for $75 fee.",
        stops: 0,
      },
      {
        id: "FL002",
        airline: "CloudJet",
        origin: o,
        destination: d,
        departure: `${travelDate} 12:15`,
        arrival: `${travelDate} 16:00`,
        duration: "3h 45m",
        price: 189 * (passengers || 1),
        class: "Economy",
        refundable: true,
        cancellationPolicy: "Full refund up to 24hrs before departure.",
        stops: 1,
      },
      {
        id: "FL003",
        airline: "Premium Air",
        origin: o,
        destination: d,
        departure: `${travelDate} 18:00`,
        arrival: `${travelDate} 21:15`,
        duration: "3h 15m",
        price: 412 * (passengers || 1),
        class: "Business",
        refundable: true,
        cancellationPolicy: "Full refund anytime. Free changes.",
        stops: 0,
      },
    ];
  }

  static formatResults(offers: FlightOffer[]): string {
    return offers
      .map((f, i) =>
        [
          `  ✈️  Option ${i + 1}: ${f.airline} (${f.id})`,
          `     ${f.origin} → ${f.destination} | ${f.departure} – ${f.arrival}`,
          `     Duration: ${f.duration} | Stops: ${f.stops} | Class: ${f.class}`,
          `     Price: $${f.price} | Refundable: ${f.refundable ? "Yes" : "No"}`,
        ].join("\n"),
      )
      .join("\n\n");
  }

  static formatVerification(offer: FlightOffer): string {
    return [
      `\n━━━ Flight Verification ━━━`,
      `  Airline:      ${offer.airline}`,
      `  Route:        ${offer.origin} → ${offer.destination}`,
      `  Departure:    ${offer.departure}`,
      `  Arrival:      ${offer.arrival}`,
      `  Duration:     ${offer.duration}`,
      `  Class:        ${offer.class}`,
      `  Stops:        ${offer.stops}`,
      `  ─── Fare Breakdown ───`,
      `  Base fare:    $${(offer.price * 0.82).toFixed(2)}`,
      `  Taxes & fees: $${(offer.price * 0.18).toFixed(2)}`,
      `  Total:        $${offer.price.toFixed(2)}`,
      `  ─── Policy ───`,
      `  Refundable:   ${offer.refundable ? "Yes" : "No"}`,
      `  Cancellation: ${offer.cancellationPolicy}`,
      `━━━━━━━━━━━━━━━━━━━━━━━━━━`,
    ].join("\n");
  }
}
