# 🌍 Smart Travel Companion — AI Intelligence Layer

A RAG-powered (Retrieval Augmented Memory) travel assistant prototype
that demonstrates structured memory management, context-aware responses,
multi-service context switching, and invalidation logic.

## Architecture Highlights

- **RAG Memory Store** — Structured memory entries with relevance-based retrieval (not raw chat history)
- **Per-Service Context Buckets** — Flight and Hotel contexts are fully isolated
- **State Machines** — Each service has its own flow state machine
- **Slot Tracking with Dependencies** — Changing a parameter auto-invalidates dependent data
- **Context Switching** — Switch between services mid-flow and resume seamlessly

## Quick Start

```bash
# Install dependencies
npm install

# Run the prototype
npm start

# Or with ts-node directly
npx ts-node src/index.ts
```

## Usage Examples

### Basic Flow
```
You > book a flight
You > New York
You > Los Angeles
You > 2025-04-15
You > 2
You > option 1
You > confirm
```

### Follow-Up Queries
```
You > book a hotel
You > Paris
You > 2025-04-15
You > 2025-04-18
You > 2
You > What amenities does the second one have?
You > Is option 1 refundable?
```

### Context Switching
```
You > book a flight
You > NYC
You > LAX
You > book a hotel in Paris          ← switches to hotel mid-flight-flow
You > 2025-05-01
You > 2025-05-03
You > 2
You > resume flight                  ← resumes flight with preserved state
```

### Parameter Update & Invalidation
```
You > [complete a flight search]
You > change destination to SFO      ← triggers invalidation + re-search
```

### Debug Commands
```
You > /memory    — View RAG memory store contents
You > /state     — View all service states and slot values
You > /help      — Show command help
```

## Project Structure

```
smart-travel-companion/
├── README.md
├── ARCHITECTURE.md          ← Detailed system design document
├── package.json
├── tsconfig.json
└── src/
    └── index.ts             ← Full prototype (single-file for simplicity)
```

> For production, split into: `memory/`, `slots/`, `state/`, `services/`,
> `context/`, `orchestrator/`, `llm/` — module boundaries are clearly
> marked with comments in the source.

## Key Design Decisions

1. **RAG over raw chat history** — Each memory entry is tagged, categorized,
   and scored for relevance rather than dumping full conversation into prompts
2. **Dependency-based invalidation** — Changing "destination" invalidates
   search results but not passenger count
3. **Independent state machines** — Each service has its own flow, preventing
   cross-contamination
4. **Tag-based retrieval** — Lightweight alternative to vector embeddings,
   optimized for structured travel domain
