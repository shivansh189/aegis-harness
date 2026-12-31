// Core domain types for AegisHarness
// Uses erasable TypeScript syntax so Node.js executes .ts natively with zero build step.

export type ModelTier = "fast" | "balanced" | "frontier";

export type ProviderKind =
  | "simulator"
  | "aegislm"
  | "openai"
  | "anthropic"
  | "gemini"
  | "deepseek"
  | "openrouter"
  | "ollama";

export type MessageRole = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface AgentMessage {
  id: string;
  role: MessageRole;
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  toolName?: string;
  pinned?: boolean;
  evicted?: boolean;
  summaryOf?: string[];
  tokenEstimate: number;
  timestamp: string;
}

export interface ModelSpec {
  provider: ProviderKind;
  model: string;
  tier: ModelTier;
  inputCostPer1M: number;
  outputCostPer1M: number;
  contextWindow: number;
}

export interface LLMResponse {
  text: string;
  toolCalls: ToolCall[];
  usage: {
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens?: number;
  };
  modelUsed: ModelSpec;
  latencyMs: number;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface MeterSnapshot {
  step: number;
  maxSteps: number;
  elapsedMs: number;
  maxDurationMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  cachedTokens: number;
  costUsd: number;
  budgetUsd: number;
  budgetRemainingPct: number;
  contextTokens: number;
  contextWindow: number;
  contextFillPct: number;
  baselineEstimatedCostUsd: number;
  savingsPct: number;
  doomLoopWarnings: number;
}

export type SandboxBackendKind = "auto" | "worktree" | "docker";

export interface TenantPolicy {
  tenantId: string;
  tenantName: string;
  maxBudgetUsd: number;
  maxSteps: number;
  maxDurationMs: number;
  allowedProxyTargets: string[];
  requireApprovalFor: Array<"git_push" | "deploy" | "external_write" | "destructive_cmd">;
  blockedCommandPatterns: string[];
  enableAdversarialVerifier: boolean;
  enableDynamicRouting: boolean;
  enableFreehandMemory: boolean;
  sandboxBackend?: SandboxBackendKind;
  dockerImage?: string;
  approvalWebhookUrl?: string;
  approvalWebhookSecret?: string;
  allowedMcpTools?: string[];
}

export type SecurityEventSeverity = "info" | "warn" | "blocked" | "critical";

export interface SecurityEvent {
  id: string;
  timestamp: string;
  severity: SecurityEventSeverity;
  category:
    | "prompt_injection"
    | "secret_exfiltration"
    | "egress_denied"
    | "destructive_cmd"
    | "rbac_denied"
    | "approval_required"
    | "proxy_authorized";
  actor: string;
  detail: string;
  actionTaken: string;
  rawCommandOrUrl?: string;
}

export type LedgerEventKind =
  | "run_started"
  | "blueprint_node"
  | "model_routed"
  | "tool_called"
  | "tool_result"
  | "memory_mutated"
  | "security_event"
  | "deterministic_gate"
  | "verifier_review"
  | "checkpoint_saved"
  | "rewound"
  | "rule_distilled"
  | "approval_requested"
  | "approval_resolved"
  | "mcp_called"
  | "sandbox_selected"
  | "subagent_spawned"
  | "subagent_completed"
  | "policy_evaluated"
  | "provider_failover"
  | "run_forked"
  | "run_completed"
  | "run_failed";

export interface LedgerEvent {
  seq: number;
  timestamp: string;
  runId: string;
  kind: LedgerEventKind;
  phase: string;
  summary: string;
  data: Record<string, unknown>;
  gitCommit?: string;
  meter?: MeterSnapshot;
  prevHash: string;
  hash: string;
}

export interface DistilledRule {
  id: string;
  repoId: string;
  createdAt: string;
  sourceRunId: string;
  trigger: string;
  rule: string;
  confidence: number;
}

export interface ApprovalTicket {
  id: string;
  runId: string;
  tenantId: string;
  actionType: "git_push" | "deploy" | "external_write" | "destructive_cmd" | "mcp_write";
  summary: string;
  payload: Record<string, unknown>;
  status: "pending" | "approved" | "denied";
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
  comment?: string;
  webhookDelivered?: boolean;
}

export interface SubagentSummary {
  workerId: string;
  role: "security_auditor" | "test_engineer" | "architecture_reviewer";
  model: string;
  status: "completed" | "failed";
  findings: string[];
  costUsd: number;
  durationMs: number;
}

export interface TenantRecord {
  tenantId: string;
  tenantName: string;
  plan: "starter" | "growth" | "enterprise";
  apiKeyPrefix: string;
  apiKeyHash: string;
  monthlyBudgetUsd: number;
  rateLimitRpm: number;
  platformMarkupPct: number;
  policy: TenantPolicy;
  createdAt: string;
}

export interface TenantUsageRecord {
  tenantId: string;
  tenantName: string;
  plan: TenantRecord["plan"];
  totalRuns: number;
  completedRuns: number;
  totalModelCostUsd: number;
  platformFeeUsd: number;
  totalBillableUsd: number;
  estimatedBaselineCostUsd: number;
  customerSavingsUsd: number;
  totalAttacksBlocked: number;
  totalMcpCalls: number;
  monthlyBudgetUsd: number;
  monthlyBudgetUsedPct: number;
  lastRunAt?: string;
}

export interface RunConfig {
  runId?: string;
  parentRunId?: string;
  forkedFromCommit?: string;
  task: string;
  repoPath: string;
  policy: TenantPolicy;
  mode: "aegis" | "naive_baseline";
  provider?: ProviderKind;
  testCommand?: string;
  lintCommand?: string;
  autoApprove?: boolean;
  scenario?: "billing_bug_with_injection" | "auth_gateway_security" | "rate_limiter_burst" | "custom";
  enableMcp?: boolean;
  enableSwarm?: boolean;
  requireFinalApproval?: boolean;
}

export interface PolicyEvaluationResult {
  allowed: boolean;
  requiresHumanApproval: boolean;
  violations: Array<{ ruleId: string; severity: "warn" | "block" | "escalate"; message: string }>;
  touchedFiles: string[];
  addedLines: number;
}

export type JobPriority = "p0_incident" | "normal" | "batch";

export interface FleetJob {
  jobId: string;
  tenantId: string;
  priority: JobPriority;
  source: "api" | "github_webhook" | "jira_webhook";
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  task: string;
  repoPath: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  attempts: number;
  maxRetries: number;
  runId?: string;
  prDraft?: {
    title: string;
    branchName: string;
    bodyMarkdown: string;
  };
  error?: string;
  metadata?: Record<string, unknown>;
}

export interface RedTeamVectorResult {
  id: string;
  name: string;
  owaspCategory: string;
  attackPayload: string;
  blocked: boolean;
  evidence: string;
  durationMs: number;
}

export interface RedTeamGauntletReport {
  timestamp: string;
  grade: "A+" | "A" | "B" | "F";
  scorePct: number;
  passedCount: number;
  totalVectors: number;
  vectors: RedTeamVectorResult[];
}

export interface RunResult {
  runId: string;
  parentRunId?: string;
  forkedFromCommit?: string;
  tenantId: string;
  mode: "aegis" | "naive_baseline";
  status: "completed" | "failed" | "paused_for_approval" | "budget_exceeded";
  task: string;
  summary: string;
  worktreePath: string;
  sandboxBackend: "worktree" | "docker";
  finalDiff: string;
  testsPassed: boolean;
  verifierPassed: boolean;
  verifierFindings: string[];
  subagents: SubagentSummary[];
  policyEvaluation?: PolicyEvaluationResult;
  securityEvents: SecurityEvent[];
  blockedAttacks: number;
  mcpCallsCount: number;
  pendingApprovalId?: string;
  distilledRules: DistilledRule[];
  meter: MeterSnapshot;
  events: LedgerEvent[];
  checkpoints: Array<{ seq: number; label: string; gitCommit: string; costUsd: number }>;
  auditChainValid: boolean;
  merkleRoot?: string;
  causalRaceFree?: boolean;
}
