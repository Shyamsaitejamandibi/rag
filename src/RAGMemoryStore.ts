import {
  MemoryCategory,
  MemoryEntry,
  RetrievalQuery,
  ServiceType,
} from "./types";

/**
 * RAG Memory Store
 * ----------------
 * Core of the retrieval-augmented memory system.
 * Stores structured memory entries and retrieves them based on
 * relevance scoring (service match, recency, category, keyword overlap).
 *
 * This replaces naive "dump everything into chat history" with
 * structured, queryable, scorable memory.
 */
export class RAGMemoryStore {
  private entries: Map<string, MemoryEntry> = new Map();
  private idCounter = 0;

  /** Store a memory entry */
  store(entry: Omit<MemoryEntry, "id" | "timestamp">): string {
    const id = `mem_${++this.idCounter}`;
    const full: MemoryEntry = {
      ...entry,
      id,
      timestamp: Date.now(),
    };
    this.entries.set(id, full);
    return id;
  }

  /** Update an existing entry by its key (service + category + key combo) */
  upsert(
    service: MemoryEntry["service"],
    category: MemoryCategory,
    key: string,
    value: any,
    tags: string[] = [],
  ): string {
    // Find existing entry with same service+category+key
    for (const [id, e] of this.entries) {
      if (e.service === service && e.category === category && e.key === key) {
        e.value = value;
        e.timestamp = Date.now();
        e.tags = [...new Set([...e.tags, ...tags])];
        return id;
      }
    }
    return this.store({ service, category, key, value, tags });
  }

  /**
   * RETRIEVE — the R in RAG
   * Scores and returns the most relevant memories for a given query.
   * Scoring factors:
   *   1. Service match      (weight: 0.35)
   *   2. Category match     (weight: 0.25)
   *   3. Tag/keyword overlap (weight: 0.25)
   *   4. Recency            (weight: 0.15)
   */
  retrieve(query: RetrievalQuery): MemoryEntry[] {
    const now = Date.now();
    const topK = query.topK ?? 20;
    const recencyBias = query.recencyBias ?? 0.5;

    const scored: { entry: MemoryEntry; score: number }[] = [];

    for (const entry of this.entries.values()) {
      // Skip expired entries
      if (entry.ttl && now - entry.timestamp > entry.ttl) continue;

      let score = 0;

      // 1. Service match (0.35)
      if (query.service) {
        score +=
          entry.service === query.service
            ? 0.35
            : entry.service === "general"
              ? 0.15
              : 0;
      } else {
        score += 0.15; // no service filter = moderate base
      }

      // 2. Category match (0.25)
      if (query.categories?.length) {
        score += query.categories.includes(entry.category) ? 0.25 : 0;
      } else {
        score += 0.1;
      }

      // 3. Tag overlap (0.25) — simple keyword intersection
      if (query.tags?.length) {
        const overlap = entry.tags.filter((t) =>
          query.tags!.some(
            (qt) =>
              t.toLowerCase().includes(qt.toLowerCase()) ||
              qt.toLowerCase().includes(t.toLowerCase()),
          ),
        );
        score +=
          0.25 * Math.min(overlap.length / Math.max(query.tags.length, 1), 1);
      }

      // 4. Recency (0.15) — exponential decay
      const ageMs = now - entry.timestamp;
      const decayFactor = Math.exp(-ageMs / (1000 * 60 * 30)); // 30min half-life
      score += 0.15 * decayFactor * recencyBias;

      scored.push({ entry, score });
    }

    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
      .map((s) => s.entry);
  }

  /** Get all entries for a specific service */
  getByService(service: ServiceType | "general"): MemoryEntry[] {
    return [...this.entries.values()].filter((e) => e.service === service);
  }

  /** Get a specific entry by service+category+key */
  get(
    service: MemoryEntry["service"],
    category: MemoryCategory,
    key: string,
  ): MemoryEntry | undefined {
    for (const e of this.entries.values()) {
      if (e.service === service && e.category === category && e.key === key)
        return e;
    }
    return undefined;
  }

  /** Invalidate (delete) entries matching criteria */
  invalidate(
    service: ServiceType,
    categories?: MemoryCategory[],
    keys?: string[],
  ): number {
    let count = 0;
    for (const [id, e] of this.entries) {
      if (e.service !== service) continue;
      if (categories && !categories.includes(e.category)) continue;
      if (keys && !keys.includes(e.key)) continue;
      this.entries.delete(id);
      count++;
    }
    return count;
  }

  /** Clear all memories for a service */
  clearService(service: ServiceType): void {
    for (const [id, e] of this.entries) {
      if (e.service === service) this.entries.delete(id);
    }
  }

  /** Get a debug snapshot of all memory */
  snapshot(): MemoryEntry[] {
    return [...this.entries.values()].sort((a, b) => a.timestamp - b.timestamp);
  }

  /** Build context string from retrieved memories (the AUGMENT step) */
  buildContext(query: RetrievalQuery): string {
    const entries = this.retrieve(query);
    if (entries.length === 0) return "No relevant context found.";

    const sections: Record<string, string[]> = {};
    for (const e of entries) {
      const sec = `${e.service}/${e.category}`;
      if (!sections[sec]) sections[sec] = [];
      sections[sec].push(`  ${e.key}: ${JSON.stringify(e.value)}`);
    }

    return Object.entries(sections)
      .map(([sec, lines]) => `[${sec}]\n${lines.join("\n")}`)
      .join("\n\n");
  }
}
