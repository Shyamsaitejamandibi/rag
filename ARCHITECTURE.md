# Smart Travel Companion — Architecture Document

## AI Intelligence Layer with RAG-Powered Context Management

---

## 1. High-Level Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        CLI / Interface                       │
└──────────────────────────┬──────────────────────────────────┘
                           │ user input
                           ▼
┌─────────────────────────────────────────────────────────────┐
│                       ORCHESTRATOR                           │
│  ┌──────────┐  ┌──────────────┐  ┌───────────────────────┐  │
│  │  Intent   │  │   Context    │  │    Response            │  │
│  │  Detector │─▶│   Manager    │─▶│    Generator           │  │
│  └──────────┘  └──────┬───────┘  └───────────────────────┘  │
└────────────────────────┼────────────────────────────────────┘
                         │
          ┌──────────────┼──────────────┐
          ▼              ▼              ▼
  ┌──────────────┐ ┌──────────┐ ┌──────────────┐
  │  RAG Memory  │ │  State   │ │    Slot      │
  │    Store     │ │ Machines │ │  Trackers    │
  └──────┬───────┘ └──────────┘ └──────────────┘
         │
    ┌────┴─────┐
    ▼          ▼
┌────────┐ ┌────────┐
│ Flight │ │ Hotel  │
│ Context│ │ Context│
│ Bucket │ │ Bucket │
└────────┘ └────────┘
```

---

## 2. RAG (Retrieval Augmented Memory) Design

### 2.1 Why RAG for Travel Context?

Traditional chatbots store everything in raw chat history and pass the full history to the LLM. This approach has critical problems for multi-service travel assistants:

| Problem | RAG Solution |
|---------|-------------|
| Chat history grows unbounded | Structured entries with TTL and relevance scoring |
| No separation between services | Service-tagged memory with isolated context buckets |
| Can't answer "what amenities does option 2 have?" | Indexed search results with category-based retrieval |
| Context lost on service switch | Persistent per-service memory survives switches |
| Stale results pollute context | Invalidation engine removes outdated entries |

### 2.2 Memory Entry Structure

Every piece of context is stored as a **MemoryEntry**:

```typescript
interface MemoryEntry {
  id: string;                          // Unique identifier
  service: "flight" | "hotel" | "general";  // Service isolation
  category: MemoryCategory;            // Type classification
  key: string;                         // Semantic key
  value: any;                          // Structured data
  timestamp: number;                   // For recency scoring
  tags: string[];                      // Keywords for retrieval
  ttl?: number;                        // Optional time-to-live
}
```

**Categories:**
- `slot` — Collected user parameters (origin, destination, dates)
- `search_result` — Individual search results from mock APIs
- `selection` — The user's selected offer
- `booking` — Confirmed booking records
- `conversation` — Recent conversation turns (with TTL)
- `flow_state` — Current step in the flow

### 2.3 The RAG Pipeline

```
User Input
    │
    ▼
┌─────────────┐     ┌──────────────────┐     ┌──────────────┐
│  RETRIEVE   │────▶│    AUGMENT       │────▶│   GENERATE   │
│             │     │                  │     │              │
│ Score and   │     │ Build context    │     │ Produce      │
│ rank memory │     │ string from      │     │ response     │
│ entries by  │     │ top-K results    │     │ using        │
│ relevance   │     │ for LLM prompt   │     │ augmented    │
│             │     │                  │     │ context      │
└─────────────┘     └──────────────────┘     └──────────────┘
```

### 2.4 Relevance Scoring Algorithm

When retrieving memories, each entry is scored on 4 factors:

| Factor | Weight | Description |
|--------|--------|-------------|
| **Service Match** | 0.35 | Does the entry belong to the active service? |
| **Category Match** | 0.25 | Is the entry's category relevant to the query type? |
| **Tag Overlap** | 0.25 | Keyword intersection between query and entry tags |
| **Recency** | 0.15 | Exponential decay (30-minute half-life) |

```
Score = 0.35 × ServiceMatch + 0.25 × CategoryMatch 
      + 0.25 × TagOverlap + 0.15 × RecencyDecay
```

This scoring replaces expensive vector embeddings with a lightweight, domain-optimized relevance function suitable for a structured travel domain.

---

## 3. Memory Management

### 3.1 What is Stored

| Data Type | Storage Location | Lifetime | Invalidation Trigger |
|-----------|-----------------|----------|---------------------|
| Slot values (origin, date, etc.) | RAG Store + SlotTracker | Session | User updates the value |
| Search results | RAG Store + Context | Until re-search | Slot value change |
| Selected offer | RAG Store + Context | Until new selection | Re-search or new selection |
| Booking confirmation | RAG Store | Permanent (session) | Never |
| Conversation turns | RAG Store | TTL: 60 minutes | Auto-expiry |
| Flow state | RAG Store + StateMachine | Session | State transitions |

### 3.2 Memory Lifecycle

```
  STORE ──────▶ RETRIEVE ──────▶ AUGMENT ──────▶ (use in response)
    │                                                    │
    │              ┌────────────────────────┐             │
    └──────────────│     INVALIDATE         │◀────────────┘
                   │  (on parameter change) │
                   └────────────────────────┘
```

### 3.3 When Memory is Updated

1. **Slot filled** → `upsert(service, "slot", slotName, value)`
2. **Search executed** → `upsert(service, "search_result", "option_N", result)`
3. **Offer selected** → `upsert(service, "selection", "selected_offer", offer)`
4. **Booking confirmed** → `upsert(service, "booking", bookingId, booking)`
5. **Each conversation turn** → `store(service, "conversation", ...)`

### 3.4 When Memory is Invalidated

When a **slot value changes**, its dependency graph triggers invalidation:

```
origin changes ──▶ invalidate search_results
                   invalidate selection
                   reset flow to "collecting"
                   re-trigger search
```

Each slot defines its `dependents` array:
```typescript
{ name: "origin", dependents: ["search_results", "selection"] }
{ name: "passengers", dependents: ["search_results"] }  // price changes, not route
```

---

## 4. State Machine / Orchestration Logic

### 4.1 Per-Service State Machine

Each service has an independent state machine:

```
┌──────┐   ┌────────────┐   ┌───────────┐   ┌─────────┐
│ IDLE │──▶│ COLLECTING │──▶│ SEARCHING │──▶│ RESULTS │
└──────┘   └────────────┘   └───────────┘   └────┬────┘
   ▲                ▲                             │
   │                │        ┌────────────────────┘
   │                │        ▼
   │           ┌──────────┐    ┌─────────┐
   │           │COLLECTING│◀───│VERIFYING│
   │           │(re-search)│   └────┬────┘
   │           └──────────┘        │
   │                               ▼
   │                         ┌──────────┐   ┌───────────┐
   └─────────────────────────│ BOOKING  │──▶│ CONFIRMED │
                             └──────────┘   └───────────┘
```

**Key transitions:**
- `idle → collecting`: User initiates a service
- `collecting → searching`: All required slots filled
- `results → verifying`: User selects an offer
- `results → collecting`: User changes a parameter (invalidation)
- `verifying → booking → confirmed`: Booking flow
- `confirmed → idle`: Ready for next booking

### 4.2 Orchestrator Decision Flow

```
processMessage(input)
    │
    ├─▶ detectIntent(input)
    │       │
    │       ├── "switch_service"  ──▶ handleServiceSwitch()
    │       ├── "follow_up"      ──▶ handleFollowUp() ◀── RAG retrieval
    │       ├── "select"         ──▶ handleSelection()
    │       ├── "confirm_booking"──▶ handleBookingConfirmation()
    │       ├── "update_param"   ──▶ handleParamUpdate() ──▶ invalidation
    │       ├── "slot_value"     ──▶ handleSlotInput()
    │       └── "general"        ──▶ handleGeneral() ◀── RAG fallback
    │
    └─▶ storeInRAG(response)
```

---

## 5. Slot Tracking Approach

### 5.1 Slot Definitions Per Service

**Flight Slots:**
| Slot | Required | Dependents |
|------|----------|------------|
| origin | ✅ | search_results, selection |
| destination | ✅ | search_results, selection |
| travelDate | ✅ | search_results, selection |
| passengers | ✅ | search_results |

**Hotel Slots:**
| Slot | Required | Dependents |
|------|----------|------------|
| city | ✅ | search_results, selection |
| checkIn | ✅ | search_results, selection |
| checkOut | ✅ | search_results, selection |
| guests | ✅ | search_results |

### 5.2 Slot Fill Strategy

Slots are collected **sequentially** (first unfilled required slot is prompted). Each fill operation:

1. Validates input (optional validator function)
2. Checks if value **changed** (vs initial fill)
3. If changed → triggers dependency invalidation
4. Updates RAG memory
5. Checks if all required slots filled → auto-triggers search

---

## 6. Context Switching Strategy

### 6.1 Design Principle: Independent Context Buckets

Each service operates within its own isolated context:

```
┌─────────────────┐     ┌─────────────────┐
│  FLIGHT CONTEXT  │     │  HOTEL CONTEXT   │
│                  │     │                  │
│  SlotTracker     │     │  SlotTracker     │
│  StateMachine    │     │  StateMachine    │
│  searchResults[] │     │  searchResults[] │
│  selectedOffer   │     │  selectedOffer   │
│  RAG entries     │     │  RAG entries     │
│  (service=flight)│     │  (service=hotel) │
└─────────────────┘     └─────────────────┘
         │                        │
         └────────┬───────────────┘
                  │
          ┌───────┴────────┐
          │ Context Manager │
          │ activeService   │
          └────────────────┘
```

### 6.2 Switch Behavior

When user switches from Flight → Hotel → Flight:

1. **Pause**: Flight context is preserved (slots, state, results all intact)
2. **Activate**: Hotel context becomes active, starts fresh or resumes
3. **Resume**: When switching back to Flight, detect non-idle state
4. **Reconstruct**: Use RAG retrieval to summarize where we left off
5. **Continue**: Resume from exact flow state with all data intact

**No data leakage**: RAG queries are scoped by `service` parameter, so flight memories don't pollute hotel context.

---

## 7. Invalidation Strategy

### 7.1 Dependency Graph

```
origin ─────────────┬──▶ search_results ──▶ (cleared)
destination ────────┤
travelDate ─────────┤──▶ selection ──▶ (cleared)
passengers ─────────┘
```

### 7.2 Invalidation Cascade

1. User says "change destination to London"
2. SlotTracker detects value CHANGED (not initial fill)
3. Returns `invalidated: ["search_results", "selection"]`
4. Orchestrator calls `memory.invalidate(service, ["search_result", "selection"])`
5. Context's `searchResults` and `selectedOffer` are cleared
6. StateMachine resets to `collecting`
7. If all slots still filled → auto re-search with updated params

### 7.3 What ISN'T Invalidated

- Other slot values (origin change doesn't clear passengers)
- Booking confirmations (immutable once confirmed)
- Other service contexts (flight changes don't touch hotel)

---

## 8. Test Scenarios Coverage

### Scenario 1: Follow-Up Query
```
User: "book a hotel"
User: "Paris" → "2025-04-01" → "2025-04-05" → "2"
System: [shows 3 hotel options]
User: "What amenities does the second one have?"
System: [retrieves HT002 from RAG, returns amenities list]
```
**RAG in action**: Retrieves `search_result/option_2` by matching "second" + "amenities" tags.

### Scenario 2: Mid-Flow Service Switch
```
User: "book a flight"
User: "NYC" → "LAX" → "2025-05-01"   [3 of 4 slots filled]
User: "actually, search hotels in Paris"
System: [switches to hotel, flight context preserved]
User: [completes hotel booking]
User: "resume flight"
System: "Switching back! Collected: origin=NYC, dest=LAX, date=2025-05-01. How many passengers?"
```
**Context isolation**: Flight's SlotTracker and StateMachine preserved independently.

### Scenario 3: Parameter Update
```
User: [searches flights NYC→LAX]
System: [shows results]
User: "change destination to SFO"
System: "Updated destination. ⚠️ Invalidated: search_results, selection. Re-searching..."
System: [shows new results for NYC→SFO]
```

---

## 9. Scalability (Bonus)

### 9.1 Scaling to 10-15 Services

**Service Registry Pattern:**
```typescript
interface ServiceDefinition {
  name: string;
  slots: SlotDef[];
  searchFn: (params: Record<string, any>) => any[];
  formatFn: (results: any[]) => string;
  verifyFn: (offer: any) => string;
}

const registry = new Map<string, ServiceDefinition>();
registry.set("flight", { ... });
registry.set("hotel", { ... });
registry.set("car_rental", { ... });
registry.set("activities", { ... });
// ... auto-creates context buckets, slot trackers, state machines
```

The Orchestrator becomes service-agnostic — it operates on `ServiceDefinition` interfaces.

### 9.2 Multi-User Concurrency

```
┌────────────────────────────────────┐
│         Session Manager            │
│  userId → { Orchestrator, Memory } │
└────────────────────────────────────┘
```

Each user gets an isolated `Orchestrator` instance with its own `RAGMemoryStore`. In production, use Redis or a vector DB for persistent cross-session memory.

### 9.3 Context Compression

As conversations grow, compress older memories:
- **Summarization**: Periodically summarize conversation entries into a single "summary" entry
- **Promotion**: Move frequently-accessed entries to a "pinned" tier
- **Eviction**: TTL-based expiry for conversation entries, keep structural data (slots, bookings)

### 9.4 Persistent vs Ephemeral Memory

| Layer | Storage | Lifetime | Examples |
|-------|---------|----------|----------|
| **Ephemeral** | In-memory | Single session | Conversation turns, flow state |
| **Session** | Redis | Session + 24hrs | Slot values, search results |
| **Persistent** | PostgreSQL | Permanent | Bookings, user preferences |
| **Shared** | Vector DB | Permanent | Travel knowledge base |

### 9.5 Production Tool Routing

```
Intent Detection ──▶ Tool Router ──▶ Service Executor
                         │
                    ┌────┴────┐
                    │ LLM-based│
                    │ function │
                    │ calling  │
                    └─────────┘
```

Replace regex-based intent detection with LLM function calling for robust, natural language understanding.

### 9.6 Production Orchestration

For production, consider:
- **LangGraph / LangChain** for DAG-based orchestration
- **Vector DB** (Pinecone, Weaviate) for true semantic RAG retrieval
- **Redis Streams** for event-driven state management
- **OpenTelemetry** for observability across the AI pipeline

---

## 10. Design Decisions Summary

| Decision | Rationale |
|----------|-----------|
| RAG over raw history | Structured retrieval > dumping everything into context window |
| Per-service state machines | Clean separation, no cross-contamination of states |
| Dependency-based invalidation | Precise — only invalidate what's actually affected |
| Tag-based retrieval scoring | Lightweight alternative to embeddings, works well for structured domain |
| Memory categories | Enables targeted retrieval (e.g., only search results, not conversation) |
| TTL on conversation entries | Prevents context window bloat while keeping structural data |
| Independent slot trackers | Each service defines its own schema, no coupling |