import { FlowStep } from "./types";

/**
 * State Machine
 * Manages the flow state for each service.
 * Valid transitions ensure we don't skip steps.
 */
export class StateMachine {
  private state: FlowStep = "idle";

  private static TRANSITIONS: Record<FlowStep, FlowStep[]> = {
    idle: ["collecting"],
    collecting: ["searching", "idle"],
    searching: ["results", "collecting"],
    results: ["verifying", "collecting", "searching"], // can go back to collecting if params change
    verifying: ["booking", "results", "collecting"],
    booking: ["confirmed", "verifying"],
    confirmed: ["idle"], // reset for new flow
  };

  getState(): FlowStep {
    return this.state;
  }

  canTransition(to: FlowStep): boolean {
    return StateMachine.TRANSITIONS[this.state]?.includes(to) ?? false;
  }

  transition(to: FlowStep): boolean {
    if (this.canTransition(to)) {
      this.state = to;
      return true;
    }
    console.warn(`[StateMachine] Invalid transition: ${this.state} → ${to}`);
    return false;
  }

  reset(): void {
    this.state = "idle";
  }

  /** Force state (for resuming from memory) */
  setState(state: FlowStep): void {
    this.state = state;
  }
}
