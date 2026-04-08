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
