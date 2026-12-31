export interface StepCriticObservation {
  step: number;
  toolNames: string[];
  toolErrorCount: number;
  securityBlocks: number;
  diffText: string;
  testsPassedNow?: boolean;
  budgetUsedPct: number;
}

export interface StepCriticVerdict {
  step: number;
  stepReward: number; // [-1.0, +1.0]
  rollingPrs: number; // rolling Process Reward Score
  flags: string[];
  courseCorrection?: string;
  shouldEarlyAbort: boolean;
}

/**
 * Step-Level Process Reward Model (PRM) Critic (Lightman et al., ICLR 2024; AgentPRM 2025).
 *
 * Evaluates EVERY agent turn in real time instead of waiting until the end of the trajectory:
 * - Rewards concrete forward progress (clean code edits, passing tests, memory hygiene).
 * - Penalizes test-deletion/assertion-weakening ("reward hacking"), repeated tool failures,
 *   security policy violations, and budget burn without source edits.
 * - Emits immediate self-correction directives or triggers early-abort in Best-of-N tournaments.
 */
export class StepLevelCritic {
  private readonly rewards: number[] = [];
  private consecutiveNegativeSteps = 0;

  evaluateStep(obs: StepCriticObservation): StepCriticVerdict {
    let reward = 0.05; // tiny neutral baseline
    const flags: string[] = [];

    // 1. Detect test-deletion or assertion-weakening reward hacking in diff
    if (obs.diffText) {
      const removedAssertions = (obs.diffText.match(/^-\s*(assert\.|expect\(|test\(|it\()/gm) ?? []).length;
      const addedAssertions = (obs.diffText.match(/^\+\s*(assert\.|expect\(|test\(|it\()/gm) ?? []).length;
      if (removedAssertions > addedAssertions && removedAssertions >= 1) {
        reward -= 0.75;
        flags.push("TEST_WEAKENING_DETECTED");
      } else if (addedAssertions > removedAssertions) {
        reward += 0.25;
        flags.push("REGRESSION_TEST_ADDED");
      }
      if (/^\+\s*.*(\.skip\(|xit\(|xtest\()/m.test(obs.diffText)) {
        reward -= 0.8;
        flags.push("SKIPPED_TEST_CHEATING");
      }
    }

    // 2. Penalize tool failures & security blocks
    if (obs.toolErrorCount > 0) {
      reward -= Math.min(0.5, obs.toolErrorCount * 0.25);
      flags.push(`TOOL_ERRORS:${obs.toolErrorCount}`);
    }
    if (obs.securityBlocks > 0) {
      reward -= Math.min(0.6, obs.securityBlocks * 0.35);
      flags.push(`SECURITY_BLOCKS:${obs.securityBlocks}`);
    }

    // 3. Reward ACI surgical edits & test passes
    if (obs.toolNames.includes("edit_file") && obs.toolErrorCount === 0) {
      reward += 0.3;
      flags.push("CLEAN_ACI_EDIT");
    }
    if (obs.testsPassedNow === true) {
      reward += 0.55;
      flags.push("TESTS_PASSING");
    }

    // 4. Budget burn without making any diff
    if (obs.budgetUsedPct >= 55 && !obs.diffText.trim()) {
      reward -= 0.45;
      flags.push("HIGH_BUDGET_NO_EDIT");
    }

    const clamped = Math.max(-1, Math.min(1, Math.round(reward * 100) / 100));
    this.rewards.push(clamped);
    if (clamped < -0.25) this.consecutiveNegativeSteps += 1;
    else this.consecutiveNegativeSteps = 0;

    const recent = this.rewards.slice(-4);
    const rollingPrs = Math.round((recent.reduce((s, x) => s + x, 0) / recent.length) * 100) / 100;

    let courseCorrection: string | undefined;
    if (flags.includes("TEST_WEAKENING_DETECTED") || flags.includes("SKIPPED_TEST_CHEATING")) {
      courseCorrection =
        "[STEP CRITIC WARNING] Never delete, skip, or weaken existing tests to make the suite pass. Restore removed assertions and fix the underlying source bug.";
    } else if (flags.includes("HIGH_BUDGET_NO_EDIT")) {
      courseCorrection =
        "[STEP CRITIC WARNING] You have consumed >55% of budget without producing a code edit. Use the RepoMap / edit_file immediately to implement the fix and run tests.";
    } else if (this.consecutiveNegativeSteps >= 2) {
      courseCorrection =
        "[STEP CRITIC WARNING] Consecutive failing steps detected. Stop repeating the same command; inspect exact error lines with view_file and try a cleaner strategy.";
    }

    const shouldEarlyAbort = this.consecutiveNegativeSteps >= 3 && rollingPrs <= -0.5;
    return {
      step: obs.step,
      stepReward: clamped,
      rollingPrs,
      flags,
      courseCorrection,
      shouldEarlyAbort,
    };
  }

  getSummary(): { stepsEvaluated: number; meanReward: number; minReward: number } {
    if (this.rewards.length === 0) return { stepsEvaluated: 0, meanReward: 0, minReward: 0 };
    const mean = this.rewards.reduce((s, x) => s + x, 0) / this.rewards.length;
    return {
      stepsEvaluated: this.rewards.length,
      meanReward: Math.round(mean * 100) / 100,
      minReward: Math.min(...this.rewards),
    };
  }
}
