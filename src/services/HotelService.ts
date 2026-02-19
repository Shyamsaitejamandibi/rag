import { HotelOffer, SlotDef } from "../types";

/** Mock Hotel Service with realistic data */
export class HotelService {
  static SLOT_DEFINITIONS: SlotDef[] = [
    {
      name: "city",
      prompt: "Which city are you looking for hotels in?",
      required: true,
      value: null,
      filled: false,
      dependents: ["search_results", "selection"],
    },
    {
      name: "checkIn",
      prompt: "What is your check-in date? (e.g., 2025-03-15)",
      required: true,
      value: null,
      filled: false,
      dependents: ["search_results", "selection"],
    },
    {
      name: "checkOut",
      prompt: "What is your check-out date?",
      required: true,
      value: null,
      filled: false,
      dependents: ["search_results", "selection"],
    },
    {
      name: "guests",
      prompt: "How many guests?",
      required: true,
      value: null,
      filled: false,
      dependents: ["search_results"],
      validator: (v) => {
        const n = parseInt(v);
        return n > 0 && n <= 10 ? n : null;
      },
    },
  ];

  static search(params: Record<string, any>): HotelOffer[] {
    const { city, checkIn, checkOut, guests } = params;
    const nights =
      Math.max(
        1,
        Math.round(
          (new Date(checkOut).getTime() - new Date(checkIn).getTime()) /
            86400000,
        ),
      ) || 2;

    return [
      {
        id: "HT001",
        name: `${city} Grand Hotel`,
        city,
        stars: 5,
        roomType: "Deluxe Suite",
        pricePerNight: 320,
        totalPrice: 320 * nights,
        amenities: [
          "Pool",
          "Spa",
          "Gym",
          "Restaurant",
          "Room Service",
          "Free WiFi",
          "Minibar",
          "Concierge",
        ],
        cancellationPolicy: "Free cancellation up to 48hrs before check-in.",
        breakfastIncluded: true,
        rating: 4.8,
      },
      {
        id: "HT002",
        name: `${city} Comfort Inn`,
        city,
        stars: 3,
        roomType: "Standard Double",
        pricePerNight: 129,
        totalPrice: 129 * nights,
        amenities: ["Free WiFi", "Parking", "Continental Breakfast", "Laundry"],
        cancellationPolicy: "Free cancellation up to 24hrs before check-in.",
        breakfastIncluded: true,
        rating: 4.2,
      },
      {
        id: "HT003",
        name: `${city} Boutique Suites`,
        city,
        stars: 4,
        roomType: "Junior Suite",
        pricePerNight: 215,
        totalPrice: 215 * nights,
        amenities: [
          "Rooftop Bar",
          "Gym",
          "Free WiFi",
          "Co-working Space",
          "Bicycle Rental",
        ],
        cancellationPolicy: "Non-refundable. Modifications up to 72hrs before.",
        breakfastIncluded: false,
        rating: 4.5,
      },
    ];
  }

  static formatResults(offers: HotelOffer[]): string {
    return offers
      .map((h, i) =>
        [
          `  🏨 Option ${i + 1}: ${h.name} (${"⭐".repeat(h.stars)}) — ${h.id}`,
          `     Room: ${h.roomType} | Rating: ${h.rating}/5`,
          `     $${h.pricePerNight}/night × ${Math.round(h.totalPrice / h.pricePerNight)} nights = $${h.totalPrice}`,
          `     Breakfast: ${h.breakfastIncluded ? "Included" : "Not included"}`,
          `     Amenities: ${h.amenities.join(", ")}`,
        ].join("\n"),
      )
      .join("\n\n");
  }

  static formatVerification(offer: HotelOffer): string {
    return [
      `\n━━━ Hotel Verification ━━━`,
      `  Hotel:        ${offer.name}`,
      `  Stars:        ${"⭐".repeat(offer.stars)}`,
      `  Room Type:    ${offer.roomType}`,
      `  Rating:       ${offer.rating}/5`,
      `  ─── Pricing ───`,
      `  Per night:    $${offer.pricePerNight}`,
      `  Total:        $${offer.totalPrice}`,
      `  Breakfast:    ${offer.breakfastIncluded ? "Included" : "Not included"}`,
      `  ─── Amenities ───`,
      `  ${offer.amenities.join(" • ")}`,
      `  ─── Policy ───`,
      `  Cancellation: ${offer.cancellationPolicy}`,
      `━━━━━━━━━━━━━━━━━━━━━━━━━━`,
    ].join("\n");
  }
}
