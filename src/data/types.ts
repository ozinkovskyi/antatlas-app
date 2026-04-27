export interface CommitDetail {
  sha: string;
  message: string;
  author: string;
  date: string;
  filesChanged: string[];
  url: string;
}

export interface FreshnessItem {
  id: string;
  status: "red" | "yellow" | "green" | "no_doc" | "draft";
  pageTitle: string;
  space: string;
  repo: string;
  staleDays: number;
  lastCodeChange: string;
  lastDocUpdate: string;
  confluenceUrl: string;
  commits: CommitDetail[];
  serviceNodeId?: string;
  isAiGenerated?: boolean;
}

export type OnboardingStep = 1 | 2 | 3;

export interface IntegrationStatus {
  github: {
    connected: boolean;
    org?: string;
    repos?: number;
  };
  confluence: {
    connected: boolean;
    site?: string;
    spaces?: number;
  };
}

export interface IngestionProgress {
  repos: number;
  files: number;
  docs: number;
  complete: boolean;
}

// ── Match evidence ─────────────────────────────────────────────────────

export type MatchStatus =
  | "auto_linked"
  | "confirmed"
  | "needs_review"
  | "rejected"
  | "deferred"
  | "unmapped";

export type FreshnessState = "fresh" | "drifting" | "stale" | "unknown";

export type SignalType =
  | "github_url"
  | "file_path"
  | "title_overlap"
  | "space_key"
  | "manual_override"
  | "llm_inferred";

export interface MatchSignal {
  type: SignalType;
  source: string;
  value: string;
  weight: number;
  evidenceText?: string | null;
  evidenceLocation?: string | null;
}

export interface MatchTarget {
  kind: "repo" | "spec" | "service";
  id: string;
  name: string;
  url?: string | null;
}

export interface MatchEvidence {
  matchId: string;
  docSourceId: string;
  status: MatchStatus;
  target: MatchTarget | null;
  signals: MatchSignal[];
  freshness: {
    state: FreshnessState;
    reason: string | null;
  } | null;
}
