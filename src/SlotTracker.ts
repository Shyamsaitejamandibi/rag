import { SlotDef } from "./types";

/**
 * Slot Tracker
 * Manages required/optional slots for each service flow.
 * Tracks fill status and handles dependency-based invalidation.
 */
export class SlotTracker {
  private slots: Map<string, SlotDef> = new Map();

  constructor(definitions: SlotDef[]) {
    for (const d of definitions) {
      this.slots.set(d.name, { ...d });
    }
  }

  fill(name: string, value: any): { changed: boolean; invalidated: string[] } {
    const slot = this.slots.get(name);
    if (!slot) return { changed: false, invalidated: [] };

    const prev = slot.value;
    const changed = prev !== null && prev !== value;
    slot.value = value;
    slot.filled = true;

    // If value CHANGED (not initial fill), invalidate dependents
    const invalidated: string[] = [];
    if (changed) {
      for (const dep of slot.dependents) {
        invalidated.push(dep);
      }
    }
    return { changed, invalidated };
  }

  getUnfilled(): SlotDef[] {
    return [...this.slots.values()].filter((s) => s.required && !s.filled);
  }

  allRequiredFilled(): boolean {
    return this.getUnfilled().length === 0;
  }

  getNextPrompt(): string | null {
    const unfilled = this.getUnfilled();
    return unfilled.length > 0 ? unfilled[0].prompt : null;
  }

  getValue(name: string): any {
    return this.slots.get(name)?.value ?? null;
  }

  getFilledSlots(): Record<string, any> {
    const result: Record<string, any> = {};
    for (const [k, v] of this.slots) {
      if (v.filled) result[k] = v.value;
    }
    return result;
  }

  reset(): void {
    for (const slot of this.slots.values()) {
      slot.value = null;
      slot.filled = false;
    }
  }

  clone(): SlotTracker {
    const defs = [...this.slots.values()].map((s) => ({ ...s }));
    const tracker = new SlotTracker([]);
    for (const d of defs) tracker.slots.set(d.name, d);
    return tracker;
  }
}
