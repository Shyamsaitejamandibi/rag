import { ServiceType, FlowStep } from "./types";
import { SlotTracker } from "./SlotTracker";
import { StateMachine } from "./StateMachine";
import { FlightService } from "./services/FlightService";
import { HotelService } from "./services/HotelService";

/**
 * Context Manager
 * ---------------
 * Manages multi-service contexts. Each service gets its own "context bucket"
 * with independent slot trackers and state machines.
 * Handles switching between services and preserving/resuming state.
 */
export class ContextManager {
  private activeService: ServiceType | null = null;
  private contexts: Map<
    ServiceType,
    {
      slotTracker: SlotTracker;
      stateMachine: StateMachine;
      searchResults: any[];
      selectedOffer: any | null;
    }
  > = new Map();

  constructor() {
    // Initialize context buckets for each service
    this.contexts.set("flight", {
      slotTracker: new SlotTracker(FlightService.SLOT_DEFINITIONS),
      stateMachine: new StateMachine(),
      searchResults: [],
      selectedOffer: null,
    });
    this.contexts.set("hotel", {
      slotTracker: new SlotTracker(HotelService.SLOT_DEFINITIONS),
      stateMachine: new StateMachine(),
      searchResults: [],
      selectedOffer: null,
    });
  }

  getActive(): ServiceType | null {
    return this.activeService;
  }

  setActive(service: ServiceType): { resumed: boolean; state: FlowStep } {
    const prev = this.activeService;
    this.activeService = service;
    const ctx = this.contexts.get(service)!;
    const state = ctx.stateMachine.getState();
    return {
      resumed: prev !== null && prev !== service && state !== "idle",
      state,
    };
  }

  getContext(service?: ServiceType) {
    const s = service ?? this.activeService;
    return s ? this.contexts.get(s)! : null;
  }

  getSlotTracker(service?: ServiceType): SlotTracker | null {
    return this.getContext(service)?.slotTracker ?? null;
  }

  getStateMachine(service?: ServiceType): StateMachine | null {
    return this.getContext(service)?.stateMachine ?? null;
  }

  /** Reset a specific service context entirely */
  resetService(service: ServiceType): void {
    const ctx = this.contexts.get(service)!;
    ctx.slotTracker.reset();
    ctx.stateMachine.reset();
    ctx.searchResults = [];
    ctx.selectedOffer = null;
  }
}
