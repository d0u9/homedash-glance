import type { DashboardSpec } from "../config/types";

// Wire types of the browser protocol (architecture §4). Clients ignore
// unknown fields and unknown events.

export interface SampleDTO {
  data: unknown;
  observed_at?: string;
  received_at: string;
  expires_at?: string;
}

export interface ErrorDTO {
  code: string;
  message: string;
  at: string;
}

export interface SourceDTO {
  sample: SampleDTO | null;
  error: ErrorDTO | null;
}

export interface PublicConfig {
  client?: { hidden_disconnect?: number; locale?: string }; // hidden_disconnect in seconds
  sources?: Record<string, { contract: string }>;
  dashboard?: DashboardSpec;
}

export interface SnapshotMsg {
  revision: number;
  server_time: string;
  build_id: string;
  heartbeat: number; // seconds
  config: PublicConfig;
  sources: Record<string, SourceDTO>;
}

export interface UpdateMsg {
  revision: number;
  server_time: string;
  sources: Record<string, SourceDTO>;
}

export interface HeartbeatMsg {
  server_time: string;
}
