import {
  ServiceType,
  HotelOffer,
  FlightOffer,
  ConversationTurn,
} from "./types";

import { RAGMemoryStore } from "./RAGMemoryStore";
import { ContextManager } from "./ContextManager";
import { FlightService } from "./services/FlightService";
import { HotelService } from "./services/HotelService";

/**
 * Orchestrator
 * ------------
 * The main brain. Processes user input, manages RAG retrieval,
 * coordinates services, and generates responses.
 *
 * Flow:
 *   1. Parse user intent (detect service, commands, slot values)
 *   2. RETRIEVE relevant context from RAG memory
 *   3. AUGMENT response generation with retrieved context
 *   4. Execute service logic (slot filling, search, verify, book)
 *   5. GENERATE response
 *   6. Store new memories back into RAG store
 */
export class Orchestrator {
  private memory: RAGMemoryStore;
  private contextMgr: ContextManager;
  private conversationHistory: ConversationTurn[] = [];

  constructor() {
    this.memory = new RAGMemoryStore();
    this.contextMgr = new ContextManager();
  }

  /** Main entry point — process a user message and return response */
  async processMessage(userInput: string): Promise<string> {
    const input = userInput.trim();
    this.conversationHistory.push({
      role: "user",
      content: input,
      timestamp: Date.now(),
    });

    // Store conversation in RAG
    this.memory.store({
      service: this.contextMgr.getActive() ?? "general",
      category: "conversation",
      key: `user_${Date.now()}`,
      value: input,
      tags: this.extractKeywords(input),
    });

    // Handle meta commands
    if (input.toLowerCase() === "/memory") return this.debugMemory();
    if (input.toLowerCase() === "/state") return this.debugState();
    if (input.toLowerCase() === "/help") return this.helpText();

    // Step 1: Detect intent
    const intent = this.detectIntent(input);

    // Step 2: Route to appropriate handler
    let response: string;

    if (intent.type === "switch_service") {
      response = this.handleServiceSwitch(intent.service!);
    } else if (intent.type === "follow_up") {
      response = this.handleFollowUp(input);
    } else if (intent.type === "select") {
      response = this.handleSelection(intent.selection!);
    } else if (intent.type === "confirm_booking") {
      response = this.handleBookingConfirmation(input);
    } else if (intent.type === "update_param") {
      response = this.handleParamUpdate(intent.param!, intent.value!);
    } else if (intent.type === "slot_value") {
      response = this.handleSlotInput(input);
    } else if (intent.type === "greeting") {
      response = this.handleGreeting();
    } else {
      response = this.handleGeneral(input);
    }

    // Store response in RAG
    this.memory.store({
      service: this.contextMgr.getActive() ?? "general",
      category: "conversation",
      key: `assistant_${Date.now()}`,
      value: response,
      tags: this.extractKeywords(response),
      ttl: 1000 * 60 * 60, // conversation entries expire after 1hr
    });

    this.conversationHistory.push({
      role: "assistant",
      content: response,
      timestamp: Date.now(),
    });
    return response;
  }

  // ─── Intent Detection ─────────────────────────────────────────────

  private detectIntent(input: string): {
    type:
      | "switch_service"
      | "follow_up"
      | "select"
      | "confirm_booking"
      | "update_param"
      | "slot_value"
      | "greeting"
      | "general";
    service?: ServiceType;
    selection?: number;
    param?: string;
    value?: string;
  } {
    const lower = input.toLowerCase();

    // Greetings
    if (
      /^(hi|hello|hey|good\s*(morning|afternoon|evening))[\s!.]*$/i.test(lower)
    ) {
      return { type: "greeting" };
    }

    // Service switch detection
    if (
      /\b(book|search|find|look\s*for|need)\b.*\b(flight|fly|plane|airline)\b/i.test(
        lower,
      ) ||
      /\bflight\b.*\b(book|search|find)\b/i.test(lower)
    ) {
      return { type: "switch_service", service: "flight" };
    }
    if (
      /\b(book|search|find|look\s*for|need)\b.*\b(hotel|room|stay|accommodation)\b/i.test(
        lower,
      ) ||
      /\bhotel\b.*\b(book|search|find)\b/i.test(lower)
    ) {
      return { type: "switch_service", service: "hotel" };
    }

    // Explicit switch commands
    if (/^switch\s+to\s+(flight|hotel)/i.test(lower)) {
      const m = lower.match(/switch\s+to\s+(flight|hotel)/i);
      return { type: "switch_service", service: m![1] as ServiceType };
    }
    if (
      /\b(resume|go\s*back\s*to|continue)\b.*\b(flight|hotel)\b/i.test(lower)
    ) {
      const m = lower.match(/(flight|hotel)/i);
      return {
        type: "switch_service",
        service: m![1].toLowerCase() as ServiceType,
      };
    }

    // Selection (e.g., "option 2", "select 1", "I'll take the second one", "book option 3")
    const selMatch =
      lower.match(
        /(?:option|select|choose|pick|take|book)\s*(?:#?\s*)?(\d)/i,
      ) || lower.match(/\b(first|second|third)\b/i);
    if (selMatch) {
      const map: Record<string, number> = { first: 1, second: 2, third: 3 };
      const num = map[selMatch[1].toLowerCase()] ?? parseInt(selMatch[1]);
      return { type: "select", selection: num };
    }

    // Booking confirmation
    if (
      /\b(confirm|proceed|yes.*book|finalize|complete)\b/i.test(lower) &&
      this.contextMgr.getContext()?.stateMachine.getState() === "verifying"
    ) {
      return { type: "confirm_booking" };
    }

    // Parameter update (e.g., "change destination to London", "update date to 2025-04-01")
    const updateMatch = lower.match(
      /(?:change|update|modify)\s+(origin|destination|date|travel\s*date|city|check.?in|check.?out|passengers?|guests?)\s+(?:to\s+)?(.+)/i,
    );
    if (updateMatch) {
      const paramMap: Record<string, string> = {
        origin: "origin",
        destination: "destination",
        date: "travelDate",
        "travel date": "travelDate",
        traveldate: "travelDate",
        city: "city",
        checkin: "checkIn",
        "check-in": "checkIn",
        "check in": "checkIn",
        checkout: "checkOut",
        "check-out": "checkOut",
        "check out": "checkOut",
        passenger: "passengers",
        passengers: "passengers",
        guest: "guests",
        guests: "guests",
      };
      const normalizedParam = updateMatch[1].toLowerCase().replace(/\s+/g, " ");
      const param = paramMap[normalizedParam] || normalizedParam;
      return { type: "update_param", param, value: updateMatch[2].trim() };
    }

    // Follow-up questions (amenities, policy, details about options)
    if (
      /\b(amenit|facilit|cancel|refund|policy|detail|breakfast|pool|gym|price|cost|what.*include|tell.*more|more.*about)\b/i.test(
        lower,
      )
    ) {
      if (this.contextMgr.getActive()) {
        return { type: "follow_up" };
      }
    }

    // If we're in a collecting state, treat as slot input
    const activeCtx = this.contextMgr.getContext();
    if (
      activeCtx &&
      (activeCtx.stateMachine.getState() === "collecting" ||
        activeCtx.stateMachine.getState() === "idle")
    ) {
      if (this.contextMgr.getActive()) {
        return { type: "slot_value" };
      }
    }

    return { type: "general" };
  }

  // ─── Handlers ─────────────────────────────────────────────────────

  private handleGreeting(): string {
    const active = this.contextMgr.getActive();
    if (active) {
      const ctx = this.contextMgr.getContext()!;
      const state = ctx.stateMachine.getState();
      if (state !== "idle" && state !== "confirmed") {
        return `Hello! Welcome back. You have an active ${active} booking flow. Would you like to continue, or start something new?\n\nYou can:\n  • Say "book a flight" or "book a hotel" to start\n  • Say "resume flight" or "resume hotel" to continue\n  • Type /help for more commands`;
      }
    }
    return `Hello! I'm your Smart Travel Companion. I can help you with:\n\n  ✈️  Flight booking — say "book a flight"\n  🏨 Hotel booking — say "book a hotel"\n\nWhat would you like to do?`;
  }

  private handleServiceSwitch(service: ServiceType): string {
    const { resumed, state } = this.contextMgr.setActive(service);
    const ctx = this.contextMgr.getContext()!;

    // Store active service in memory
    this.memory.upsert("general", "flow_state", "active_service", service, [
      service,
    ]);

    if (resumed && state !== "idle") {
      // Resuming a previous flow — use RAG to rebuild context
      const ragContext = this.memory.buildContext({
        service,
        categories: ["slot", "search_result", "selection"],
      });

      const filledSlots = ctx.slotTracker.getFilledSlots();
      const slotSummary = Object.entries(filledSlots)
        .map(([k, v]) => `  • ${k}: ${v}`)
        .join("\n");

      return (
        `Switching back to your ${service} booking! Here's where we left off:\n\n` +
        `Current state: ${state}\n` +
        (slotSummary ? `Collected info:\n${slotSummary}\n\n` : "") +
        this.getNextStepPrompt(service)
      );
    }

    // Starting fresh
    if (ctx.stateMachine.getState() === "idle") {
      ctx.stateMachine.transition("collecting");
      this.memory.upsert(service, "flow_state", "step", "collecting", [
        service,
        "collecting",
      ]);
    }

    const nextPrompt = ctx.slotTracker.getNextPrompt();
    return `Great! Let's search for ${service === "flight" ? "flights" : "hotels"}. I'll need a few details.\n\n${nextPrompt}`;
  }

  private handleSlotInput(input: string): string {
    const service = this.contextMgr.getActive();
    if (!service) return this.handleGreeting();

    const ctx = this.contextMgr.getContext()!;
    const tracker = ctx.slotTracker;

    // Find the next unfilled slot and fill it
    const unfilled = tracker.getUnfilled();
    if (unfilled.length === 0) return this.triggerSearch(service);

    const slot = unfilled[0];
    const value = slot.validator ? slot.validator(input) : input;

    if (value === null) {
      return `That doesn't seem right. ${slot.prompt}`;
    }

    const { changed, invalidated } = tracker.fill(slot.name, value);

    // Store slot in RAG memory
    this.memory.upsert(service, "slot", slot.name, value, [
      service,
      slot.name,
      String(value),
    ]);

    // Handle invalidation if value changed
    if (changed && invalidated.length > 0) {
      return this.handleInvalidation(service, invalidated, slot.name, value);
    }

    // Check if all slots filled → trigger search
    if (tracker.allRequiredFilled()) {
      return this.triggerSearch(service);
    }

    // Ask for next slot
    const nextPrompt = tracker.getNextPrompt();
    return `Got it, ${slot.name}: ${value}.\n\n${nextPrompt}`;
  }

  private handleSelection(optionNum: number): string {
    const service = this.contextMgr.getActive();
    if (!service)
      return "Please start a booking first. Say 'book a flight' or 'book a hotel'.";

    const ctx = this.contextMgr.getContext()!;
    const results = ctx.searchResults;

    if (!results.length)
      return "No search results available. Let's search first.";
    if (optionNum < 1 || optionNum > results.length) {
      return `Please select a valid option (1-${results.length}).`;
    }

    const selected = results[optionNum - 1];
    ctx.selectedOffer = selected;
    ctx.stateMachine.transition("verifying");

    // Store selection in RAG
    this.memory.upsert(service, "selection", "selected_offer", selected, [
      service,
      "selected",
      selected.id ?? "",
      ...(service === "hotel"
        ? ((selected as HotelOffer).amenities ?? [])
        : []),
    ]);
    this.memory.upsert(service, "flow_state", "step", "verifying", [
      service,
      "verifying",
    ]);

    // Show verification details
    const details =
      service === "flight"
        ? FlightService.formatVerification(selected as FlightOffer)
        : HotelService.formatVerification(selected as HotelOffer);

    return `${details}\n\nWould you like to proceed with booking? Say "confirm" to book, or ask me any questions about this option.`;
  }

  private handleFollowUp(input: string): string {
    const service = this.contextMgr.getActive();
    if (!service)
      return "What service are you asking about? Start with 'book a flight' or 'book a hotel'.";

    const lower = input.toLowerCase();

    // ── RAG RETRIEVAL — find relevant context ──
    const retrieved = this.memory.retrieve({
      service,
      categories: ["selection", "search_result", "slot"],
      tags: this.extractKeywords(input),
      topK: 10,
    });

    const ctx = this.contextMgr.getContext()!;

    // Check if asking about a specific option number
    const optionMatch = lower.match(
      /\b(first|second|third|option\s*(\d)|#?\s*(\d))\b/i,
    );
    let targetOffer: any = null;

    if (optionMatch) {
      const map: Record<string, number> = { first: 0, second: 1, third: 2 };
      const idx =
        map[optionMatch[1].toLowerCase()] ??
        parseInt(optionMatch[2] ?? optionMatch[3]) - 1;
      if (ctx.searchResults[idx]) targetOffer = ctx.searchResults[idx];
    }

    // Fall back to selected offer
    if (!targetOffer) targetOffer = ctx.selectedOffer;
    // Fall back to RAG selection memory
    if (!targetOffer) {
      const selMem = retrieved.find((e) => e.category === "selection");
      if (selMem) targetOffer = selMem.value;
    }

    if (!targetOffer)
      return "I don't have any offer selected to answer questions about. Please search first.";

    // Answer based on what's being asked
    if (service === "hotel") {
      const hotel = targetOffer as HotelOffer;
      if (/ameniti|facilit|include|offer|feature/i.test(lower)) {
        return `${hotel.name} offers these amenities:\n  ${hotel.amenities.map((a) => `• ${a}`).join("\n  ")}\n\nBreakfast: ${hotel.breakfastIncluded ? "Included" : "Not included"}`;
      }
      if (/cancel|refund|policy/i.test(lower)) {
        return `Cancellation policy for ${hotel.name}:\n  ${hotel.cancellationPolicy}`;
      }
      if (/price|cost|rate/i.test(lower)) {
        return `${hotel.name}: $${hotel.pricePerNight}/night, total $${hotel.totalPrice}`;
      }
      if (/breakfast/i.test(lower)) {
        return hotel.breakfastIncluded
          ? `Yes, ${hotel.name} includes breakfast.`
          : `No, breakfast is not included at ${hotel.name}.`;
      }
      // General info
      return HotelService.formatVerification(hotel);
    } else {
      const flight = targetOffer as FlightOffer;
      if (/cancel|refund|policy/i.test(lower)) {
        return `Policy for ${flight.airline}:\n  Refundable: ${flight.refundable ? "Yes" : "No"}\n  ${flight.cancellationPolicy}`;
      }
      if (/price|cost|fare/i.test(lower)) {
        return `${flight.airline}: $${flight.price} (${flight.class})`;
      }
      if (/stop|layover|direct/i.test(lower)) {
        return flight.stops === 0
          ? `${flight.airline} is a direct flight.`
          : `${flight.airline} has ${flight.stops} stop(s).`;
      }
      return FlightService.formatVerification(flight);
    }
  }

  private handleParamUpdate(param: string, value: string): string {
    const service = this.contextMgr.getActive();
    if (!service)
      return "No active booking to update. Start with 'book a flight' or 'book a hotel'.";

    const ctx = this.contextMgr.getContext()!;
    const tracker = ctx.slotTracker;

    // Fill the slot (this returns invalidation info)
    const { changed, invalidated } = tracker.fill(param, value);

    if (!changed && tracker.getValue(param) === value) {
      return `${param} is already set to ${value}. No changes needed.`;
    }

    // Update RAG memory
    this.memory.upsert(service, "slot", param, value, [service, param, value]);

    return this.handleInvalidation(service, invalidated, param, value);
  }

  private handleInvalidation(
    service: ServiceType,
    invalidated: string[],
    changedParam: string,
    newValue: string,
  ): string {
    const ctx = this.contextMgr.getContext()!;

    // Invalidate search results and selection in memory
    if (
      invalidated.includes("search_results") ||
      invalidated.includes("selection")
    ) {
      this.memory.invalidate(service, ["search_result", "selection"]);
      ctx.searchResults = [];
      ctx.selectedOffer = null;

      // Reset state to collecting → re-search
      ctx.stateMachine.setState("collecting");
      this.memory.upsert(service, "flow_state", "step", "collecting", [
        service,
        "collecting",
      ]);
    }

    let response = `Updated ${changedParam} to "${newValue}".\n`;

    if (invalidated.length > 0) {
      response += `\n⚠️  This change invalidated: ${invalidated.join(", ")}.\n`;
      response += `Previous search results are no longer valid.\n`;

      // Re-search if all slots still filled
      if (ctx.slotTracker.allRequiredFilled()) {
        response += `\nRe-searching with updated parameters...\n\n`;
        response += this.triggerSearch(service);
      } else {
        const nextPrompt = ctx.slotTracker.getNextPrompt();
        response += nextPrompt ? `\n${nextPrompt}` : "";
      }
    }

    return response;
  }

  private handleBookingConfirmation(input: string): string {
    const service = this.contextMgr.getActive();
    if (!service) return "No active booking to confirm.";

    const ctx = this.contextMgr.getContext()!;
    if (ctx.stateMachine.getState() !== "verifying" || !ctx.selectedOffer) {
      return "Nothing to confirm. Please select an option first.";
    }

    ctx.stateMachine.transition("booking");

    // Simulate collecting passenger/guest details
    const offer = ctx.selectedOffer;
    const bookingId = `BK${Date.now().toString(36).toUpperCase()}`;

    // Simulate booking
    const booking = {
      bookingId,
      service,
      offer,
      status: "CONFIRMED",
      paymentStatus: "PAID",
      timestamp: new Date().toISOString(),
    };

    // Store booking in RAG memory (no TTL — persists)
    this.memory.upsert(service, "booking", bookingId, booking, [
      service,
      "booking",
      "confirmed",
      bookingId,
    ]);

    ctx.stateMachine.transition("confirmed");
    this.memory.upsert(service, "flow_state", "step", "confirmed", [
      service,
      "confirmed",
    ]);

    if (service === "flight") {
      const f = offer as FlightOffer;
      return [
        `\n✅ ━━━ Booking Confirmed! ━━━`,
        `  Booking ID:   ${bookingId}`,
        `  Flight:       ${f.airline} (${f.id})`,
        `  Route:        ${f.origin} → ${f.destination}`,
        `  Date:         ${f.departure}`,
        `  Total Paid:   $${f.price}`,
        `  Status:       CONFIRMED`,
        `  Payment:      ✅ Simulated payment successful`,
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
        `\nAnything else? You can book a hotel or search for another flight.`,
      ].join("\n");
    } else {
      const h = offer as HotelOffer;
      return [
        `\n✅ ━━━ Booking Confirmed! ━━━`,
        `  Booking ID:   ${bookingId}`,
        `  Hotel:        ${h.name}`,
        `  Room:         ${h.roomType}`,
        `  Total Paid:   $${h.totalPrice}`,
        `  Status:       CONFIRMED`,
        `  Payment:      ✅ Simulated payment successful`,
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
        `\nAnything else? You can book a flight or search for another hotel.`,
      ].join("\n");
    }
  }

  private handleGeneral(input: string): string {
    // Use RAG to check if this relates to an existing context
    const relevant = this.memory.retrieve({
      tags: this.extractKeywords(input),
      topK: 5,
    });

    if (relevant.length > 0 && relevant[0].service !== "general") {
      // Might be related to an existing service
      const service = relevant[0].service as ServiceType;
      this.contextMgr.setActive(service);
      return this.handleFollowUp(input);
    }

    return `I can help you with:\n  ✈️  Flights — "book a flight"\n  🏨 Hotels — "book a hotel"\n\nWhat would you like to do?`;
  }

  // ─── Search Execution ─────────────────────────────────────────────

  private triggerSearch(service: ServiceType): string {
    const ctx = this.contextMgr.getContext(service)!;
    const params = ctx.slotTracker.getFilledSlots();

    ctx.stateMachine.setState("searching");
    this.memory.upsert(service, "flow_state", "step", "searching", [
      service,
      "searching",
    ]);

    // Execute mock search
    let results: any[];
    let formatted: string;

    if (service === "flight") {
      results = FlightService.search(params);
      formatted = FlightService.formatResults(results);
    } else {
      results = HotelService.search(params);
      formatted = HotelService.formatResults(results);
    }

    ctx.searchResults = results;
    ctx.stateMachine.setState("results");

    // Store results in RAG memory
    results.forEach((r, i) => {
      const tags =
        service === "flight"
          ? [service, r.airline, r.origin, r.destination, r.class]
          : [service, r.name, r.city, r.roomType, ...r.amenities];
      this.memory.upsert(service, "search_result", `option_${i + 1}`, r, tags);
    });
    this.memory.upsert(service, "flow_state", "step", "results", [
      service,
      "results",
    ]);

    const slotSummary = Object.entries(params)
      .map(([k, v]) => `  ${k}: ${v}`)
      .join("\n");

    return `Searching ${service}s for:\n${slotSummary}\n\nHere are your options:\n\n${formatted}\n\nSelect an option (e.g., "option 1") or ask me about any of them.`;
  }

  // ─── Utilities ────────────────────────────────────────────────────

  private getNextStepPrompt(service: ServiceType): string {
    const ctx = this.contextMgr.getContext(service)!;
    const state = ctx.stateMachine.getState();

    switch (state) {
      case "collecting": {
        const prompt = ctx.slotTracker.getNextPrompt();
        return prompt ?? this.triggerSearch(service);
      }
      case "results":
        return "Select an option (e.g., 'option 1') or ask me about them.";
      case "verifying":
        return "Say 'confirm' to book, or ask questions about the selection.";
      case "booking":
        return "Completing your booking...";
      case "confirmed":
        return "Your booking is confirmed! Need anything else?";
      default:
        return ctx.slotTracker.getNextPrompt() ?? "How can I help?";
    }
  }

  private extractKeywords(text: string): string[] {
    const stopwords = new Set([
      "the",
      "a",
      "an",
      "is",
      "are",
      "was",
      "were",
      "be",
      "been",
      "being",
      "have",
      "has",
      "had",
      "do",
      "does",
      "did",
      "will",
      "would",
      "could",
      "should",
      "may",
      "might",
      "can",
      "shall",
      "to",
      "of",
      "in",
      "for",
      "on",
      "with",
      "at",
      "by",
      "from",
      "as",
      "into",
      "through",
      "during",
      "before",
      "after",
      "above",
      "below",
      "between",
      "out",
      "off",
      "over",
      "under",
      "again",
      "further",
      "then",
      "once",
      "i",
      "me",
      "my",
      "we",
      "our",
      "you",
      "your",
      "it",
      "its",
      "they",
      "them",
      "what",
      "which",
      "who",
      "whom",
      "this",
      "that",
      "these",
      "those",
      "am",
      "and",
      "but",
      "or",
      "nor",
      "not",
      "so",
      "very",
      "just",
      "about",
      "how",
      "tell",
    ]);
    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .split(/\s+/)
      .filter((w) => w.length > 1 && !stopwords.has(w));
  }

  // ─── Debug Commands ───────────────────────────────────────────────

  private debugMemory(): string {
    const entries = this.memory.snapshot();
    if (entries.length === 0) return "📭 Memory is empty.";

    const lines = entries
      .filter((e) => e.category !== "conversation") // skip verbose conversation logs
      .map(
        (e) =>
          `  [${e.service}/${e.category}] ${e.key} = ${JSON.stringify(e.value).slice(0, 80)}`,
      );

    return `🧠 RAG Memory Store (${lines.length} entries):\n${lines.join("\n")}`;
  }

  private debugState(): string {
    const lines: string[] = ["📊 System State:"];
    const active = this.contextMgr.getActive();
    lines.push(`  Active service: ${active ?? "none"}`);

    for (const svc of ["flight", "hotel"] as ServiceType[]) {
      const ctx = this.contextMgr.getContext(svc)!;
      const state = ctx.stateMachine.getState();
      const slots = ctx.slotTracker.getFilledSlots();
      const slotStr =
        Object.keys(slots).length > 0
          ? Object.entries(slots)
              .map(([k, v]) => `${k}=${v}`)
              .join(", ")
          : "none";
      lines.push(`\n  ${svc.toUpperCase()}:`);
      lines.push(`    Flow state: ${state}`);
      lines.push(`    Slots: ${slotStr}`);
      lines.push(`    Results: ${ctx.searchResults.length}`);
      lines.push(`    Selected: ${ctx.selectedOffer ? "yes" : "no"}`);
    }
    return lines.join("\n");
  }

  private helpText(): string {
    return [
      "━━━ Smart Travel Companion ━━━",
      "",
      "Commands:",
      "  book a flight / book a hotel  — Start a booking",
      "  switch to flight / hotel      — Switch between services",
      "  resume flight / hotel         — Resume a paused booking",
      "  option 1 / select 2           — Select a search result",
      "  confirm                       — Confirm a booking",
      "  change [param] to [value]     — Update a search parameter",
      "",
      "Follow-up questions:",
      "  'What amenities does the second one have?'",
      "  'Is option 1 refundable?'",
      "  'Tell me more about the first hotel'",
      "",
      "Debug:",
      "  /memory  — View RAG memory store",
      "  /state   — View system state",
      "  /help    — This help message",
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    ].join("\n");
  }
}
