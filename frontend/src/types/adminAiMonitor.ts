export type MonitorWindow = '7d' | '30d' | '12m';

export type EngineHealthStatus = 'UP' | 'DEGRADED' | 'DOWN' | 'DISABLED' | string;

export interface CliProxyHealth {
  status: EngineHealthStatus;
  enabled: boolean;
  model: string;
  fallbackModel: string;
  baseUrlMasked: string;
  latencyMs: number | null;
  detail: string;
  checkedAt: string;
}

export interface QuyetHealth {
  status: EngineHealthStatus;
  enabled: boolean;
  model: string;
  revision: string;
  compressionMode: string;
  inCooldown: boolean;
  consecutiveFailures: number;
  latencyMs: number | null;
  detail: string;
  checkedAt: string;
}

export interface RagHealth {
  status: EngineHealthStatus;
  enabled: boolean;
  customerEnabled: boolean;
  vendorEnabled: boolean;
  adminEnabled: boolean;
  documentCount: number;
  sectionCount: number;
  corpusVersion: string | null;
  lastSyncedAt: string | null;
  syncStatus: string;
  retrievalTimeoutMs: number;
}

export interface ResourceSnapshot {
  activeConcurrentRequests: number;
  maxConcurrentRequests: number;
  jvmHeapUsedMb: number;
  jvmHeapMaxMb: number;
  jvmHeapUsagePercent: number;
  needsReviewCases: number;
  totalAssessmentCases: number;
  recentAuditLogs24h: number;
}

export interface KpiSnapshot {
  windowRequests: number;
  lifetimeRequests: number;
  successRate: number;
  errorCount: number;
  fallbackCount: number;
  moderationBlockedCount: number;
  quyetBusyCount: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  avgLatencyMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface TimeBucket {
  bucketStart: string;
  label: string;
  requests: number;
  errors: number;
  fallbacks: number;
  blockedOrBusy: number;
  tokens: number;
  avgLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  successRate: number;
}

export interface AiMonitorOverview {
  window: MonitorWindow;
  generatedAt: string;
  cliProxy: CliProxyHealth;
  quyet: QuyetHealth;
  rag: RagHealth;
  resources: ResourceSnapshot;
  kpi: KpiSnapshot;
  timeseries: TimeBucket[];
  byRoute: Record<string, number>;
  byEngine: Record<string, number>;
}

export interface AiMonitorEvent {
  id: string;
  timestamp: string;
  source: 'TELEMETRY' | 'AUDIT' | string;
  route: string;
  engine: string;
  model: string | null;
  status: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  errorCode: string | null;
  keyMasked: string | null;
}

export interface AiMonitorEventsResponse {
  totalReturned: number;
  events: AiMonitorEvent[];
}

export interface ProbeItem {
  status: EngineHealthStatus;
  latencyMs: number;
  detail: string;
  metadata: Record<string, unknown>;
}

export interface AiMonitorProbeResponse {
  probedAt: string;
  cached: boolean;
  cooldownSeconds: number;
  cliProxy: ProbeItem;
  quyet: ProbeItem;
  rag: ProbeItem;
}
