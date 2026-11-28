export type Lead = {
  id: string;
  name: string;
  company: string;
  segment: string;
  message: string;
  status: string;
  draft?: {
    reply: string;
    fact_ids: string[];
    action: string;
    escalation_reason?: string;
  };
  variant?: string;
  provider?: string;
  model?: string;
  eligible?: boolean;
  error?: string;
  delivered_at?: string;
  conversion_at?: string;
  created_at: string;
};
export type Proposal = {
  id: string;
  action: string;
  payload: Record<string, unknown>;
  context?: Record<string, unknown>;
  fingerprint: string;
  status: string;
  created_at: string;
  expires_at: string;
  error?: string;
  result?: unknown;
};
export type Check = {
  station: string;
  status: string;
  findings: {
    message: string;
    file?: string;
    line?: number;
    suggested_patch?: string;
    patch_error?: string;
  }[];
  checked_at: string;
};
export type Snapshot = {
  verdict: string;
  reason: string;
  raw: unknown;
  created_at: string;
  refresh_note?: string;
  refresh_requested?: boolean;
  metrics?: {
    ci_lower: number;
    ci_upper: number;
    lift_pct: number;
    win_probability: number;
    control_exposures: number;
    variant_exposures: number;
    as_of?: string;
  };
};
export type AuditEvent = {
  id: string | number;
  event_type: string;
  details: unknown;
  created_at: string;
};
export type State = {
  leads: Lead[];
  proposals: Proposal[];
  checks: Check[];
  snapshots: Snapshot[];
  events: AuditEvent[];
  control: {
    blocked: boolean;
    reason?: string;
    remote_stop_confirmed: boolean;
  };
  config: {
    experiment_id?: string | number;
    experiment_status?: string;
    experiment_checked_at?: string;
    baseline_ready?: boolean;
    environment?: string;
    model?: string;
    provider?: "gemini" | "openai";
  };
  policy: { mode: string; enabled: boolean; error?: string };
};
export type Health = {
  configured: boolean;
  services: {
    flagsmith: boolean;
    gemini: boolean;
    openai: boolean;
    agent: boolean;
  };
  provider: "gemini" | "openai";
  model: string;
};
export type Brief = {
  summary: string;
  counts: Record<string, number>;
  pending: unknown[];
  items: unknown[];
};
