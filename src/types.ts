// ============================================================================
// SMART TRAVEL COMPANION — AI Intelligence Layer Prototype
// RAG (Retrieval Augmented Memory) Architecture
// ============================================================================
// File structure (split these into separate files for production):
//   src/types.ts
//   src/memory/RAGMemoryStore.ts
//   src/slots/SlotTracker.ts
//   src/state/StateMachine.ts
//   src/services/FlightService.ts
//   src/services/HotelService.ts
//   src/context/ContextManager.ts
//   src/orchestrator/Orchestrator.ts
//   src/llm/LLMClient.ts
//   src/index.ts
// ============================================================================

/** Supported travel services */
export type ServiceType = "flight" | "hotel";

/** Flow steps for each service */
export type FlowStep =
  | "idle"
  | "collecting"
  | "searching"
  | "results"
  | "verifying"
  | "booking"
  | "confirmed";

/** Memory entry categories for RAG retrieval */
export type MemoryCategory =
  | "slot"
  | "search_result"
  | "selection"
  | "booking"
  | "conversation"
  | "flow_state";

/** A single memory entry in the RAG store */
export interface MemoryEntry {
  id: string;
  service: ServiceType | "general";
  category: MemoryCategory;
  key: string;
  value: any;
  timestamp: number;
  tags: string[]; // keywords for retrieval scoring
  ttl?: number; // optional expiry (ms)
}

/** Retrieval query for RAG */
export interface RetrievalQuery {
  service?: ServiceType;
  categories?: MemoryCategory[];
  tags?: string[];
  topK?: number;
  recencyBias?: number; // 0-1, how much to weight recency
}

/** Slot definition with dependency tracking */
export interface SlotDef {
  name: string;
  prompt: string; // question to ask user
  required: boolean;
  value: any | null;
  filled: boolean;
  dependents: string[]; // keys invalidated when this slot changes
  validator?: (v: string) => any | null;
}

/** Mock flight offer */
export interface FlightOffer {
  id: string;
  airline: string;
  origin: string;
  destination: string;
  departure: string;
  arrival: string;
  duration: string;
  price: number;
  class: string;
  refundable: boolean;
  cancellationPolicy: string;
  stops: number;
}

/** Mock hotel offer */
export interface HotelOffer {
  id: string;
  name: string;
  city: string;
  stars: number;
  roomType: string;
  pricePerNight: number;
  totalPrice: number;
  amenities: string[];
  cancellationPolicy: string;
  breakfastIncluded: boolean;
  rating: number;
}

/** Conversation turn for history */
export interface ConversationTurn {
  role: "user" | "assistant";
  content: string;
  timestamp: number;
}
