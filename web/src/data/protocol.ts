import type { DashboardSpec, MarketsSpec, Translations } from "../config/types";

// Wire types of the browser protocol (architecture §4). Clients ignore
// unknown fields and unknown events.

// fileURL is where the server serves a file of assets_dir, such as a
// floor plan image a layout names.
export function fileURL(name: string): string {
  return `/files/${encodeURIComponent(name)}`;
}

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

// DetailDTO is a detail the page may ask for. With a source its keys are that source's items;
// without one it is for every source that has none of its own.
export interface DetailDTO {
  contract: string;
  source?: string;
  refresh: number; // seconds
}

export interface PublicConfig {
  client?: {
    hidden_disconnect: number; // seconds
    locale?: string;
    translations?: Translations;
    up_color?: "green" | "red";
  };
  sources?: Record<string, { contract: string }>;
  details?: Record<string, DetailDTO>;
  markets?: MarketsSpec;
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
