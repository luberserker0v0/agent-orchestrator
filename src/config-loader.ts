import { readFileSync, existsSync } from 'node:fs';
import { join, parse as parsePath, resolve } from 'node:path';
import { parse as parseJSONC } from 'jsonc-parser';

export type BuiltinApiKeyRole = 'admin' | 'user' | 'observer';
export type ApiKeyRole = string;

export interface RoleConfig {
  permissions: string[];
}

export interface RolesConfig {
  [roleName: string]: RoleConfig;
}

export interface ApiKeyEntry {
  key: string;
  role: ApiKeyRole;
  name?: string;
}

export interface RbacConfig {
  /** true = enforce RBAC (startup fails if no keys); false = disable auth; undefined = backward-compatible */
  enabled?: boolean;
}

export interface ServerConfig {
  port: number;
  host: string;
  shutdownTimeoutMs: number;
  /** @deprecated Use apiKeys instead. If set alone, treated as admin role. */
  apiKey?: string;
  apiKeys?: ApiKeyEntry[];
  rbac?: RbacConfig;
}

export interface WebSocketConfig {
  heartbeatIntervalMs: number;
  idleTimeoutMs: number;
}

export interface HealthCheckConfig {
  retries: number;
  intervalMs: number;
  /** Timeout per health-check HTTP request in ms (default: 5000) */
  clientTimeoutMs: number;
}

export interface DirectRuntimeConfig {
  /** Path or name of the `opencode` binary (default: `opencode`) */
  binary: string;
  /** Version of the opencode binary (used by the version registry) */
  version?: string;
  /** Hostname used to reach the spawned instance (default: `127.0.0.1`) */
  instanceHost?: string;
  /** Per-conversation opencode data-dir (session persistence). Omit for opencode defaults. */
  sessionStorage?: SessionStorageConfig;
  /** Internal owner injected by the orchestrator for cleanup metadata. */
  cleanupOwnerId?: string;
}

export interface DockerLoggingConfig {
  driver?: 'local' | 'json-file';
  maxSize?: string;
  maxFiles?: number;
}

export interface DockerRuntimeConfig {
  /** Docker image to pull and run (e.g. `ghcr.io/anomalyco/opencode:1.18.35`) */
  image: string;
  /** Hostname used to reach the spawned instance (default: `127.0.0.1`) */
  instanceHost?: string;
  /** Docker network mode (e.g. `host`, `bridge`, or a custom network name). When `host`, port mapping is skipped. */
  networkMode?: string;
  /** Optional container user or uid[:gid]. Use the host uid:gid for writable bind mounts on Linux. */
  containerUser?: string;
  /** HOME inside the container. Defaults to `/tmp/agentorchestrator-home` when containerUser is set. */
  containerHome?: string;
  /** Per-conversation opencode data-dir (session persistence). Omit for ephemeral container storage. */
  sessionStorage?: SessionStorageConfig;
  /** Optional Docker-engine log rotation settings for the spawned container. */
  logging?: DockerLoggingConfig;
  /** Internal owner injected by the orchestrator for cleanup metadata. */
  cleanupOwnerId?: string;
}

export interface KubernetesRuntimeConfig {
  /** Container image running `opencode serve` (e.g. `ghcr.io/anomalyco/opencode:1.18.35`) */
  image: string;
  /** Namespace for instance Pods/Services. Default 'ao-instances'. */
  namespace?: string;
  /**
   * Hostname used in baseUrl instead of the in-cluster Service DNS.
   * Set to `127.0.0.1` with a matching `kubectl port-forward` when the
   * orchestrator runs outside the cluster.
   */
  instanceHost?: string;
  /** Pin instance Pods to a node (migration target). Omit for default scheduling. */
  nodeName?: string;
  /** Session env mode inside the Pod (`xdg` default, `sqlite` adds OPENCODE_DB). The data itself lives on the per-conversation PVC. */
  sessionMode?: 'xdg' | 'sqlite';
  /** Max ms to wait for the Pod to become Ready. Default 180000. */
  podReadyTimeoutMs?: number;
  /** Storage requested for a per-conversation PVC. Default '10Gi'. */
  pvcStorage?: string;
  /** Container CPU/memory requests/limits (e.g. `{ requests: { cpu: '500m' } }`). */
  resources?: {
    requests?: { cpu?: string; memory?: string };
    limits?: { cpu?: string; memory?: string };
  };
  /** Internal owner injected by the orchestrator for cleanup metadata. */
  cleanupOwnerId?: string;
}

/**
 * Per-conversation opencode session storage. One subdirectory per conversation id
 * is created under `sharedRoot`, so a new instance on any machine resumes the same
 * session as long as it mounts the same root at an identical absolute path.
 */
export interface SessionStorageConfig {
  /** Root directory for per-conversation opencode data-dirs. Relative paths resolve against the orchestrator cwd. */
  sharedRoot: string;
  /**
   * `xdg` (default): set `XDG_DATA_HOME=<sharedRoot>/<id>` (whole opencode tree).
   * `sqlite`: additionally set `OPENCODE_DB=<sharedRoot>/<id>/opencode.db` (single file).
   */
  mode?: 'xdg' | 'sqlite';
}

/** Validate a `sessionStorage` value. Returns a list of error strings (empty = valid). */
export function validateSessionStorageConfig(value: unknown): string[] {
  if (value === undefined) return [];
  const errs: string[] = [];
  if (typeof value !== 'object' || value === null) {
    return ['"sessionStorage" must be an object'];
  }
  const cfg = value as Record<string, unknown>;
  if (typeof cfg.sharedRoot !== 'string' || !cfg.sharedRoot) {
    errs.push('"sessionStorage.sharedRoot" must be a non-empty string');
  }
  if (cfg.mode !== undefined && cfg.mode !== 'xdg' && cfg.mode !== 'sqlite') {
    errs.push('"sessionStorage.mode" must be "xdg" or "sqlite"');
  }
  return errs;
}

/** Validate optional Docker container log limits. */
export function validateDockerLoggingConfig(value: unknown): string[] {
  if (value === undefined) return [];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return ['"logging" must be an object'];
  }
  const cfg = value as Record<string, unknown>;
  const errs: string[] = [];
  if (cfg.driver !== undefined && cfg.driver !== 'local' && cfg.driver !== 'json-file') {
    errs.push('"logging.driver" must be "local" or "json-file"');
  }
  if (cfg.maxSize !== undefined && (
    typeof cfg.maxSize !== 'string' || !/^[1-9]\d*(?:[kKmMgG])?$/.test(cfg.maxSize)
  )) {
    errs.push('"logging.maxSize" must be a Docker size such as "10m"');
  }
  if (cfg.maxFiles !== undefined && (
    typeof cfg.maxFiles !== 'number' || !Number.isSafeInteger(cfg.maxFiles) || cfg.maxFiles <= 0
  )) {
    errs.push('"logging.maxFiles" must be a positive integer');
  }
  return errs;
}

export interface DirectRuntimeEntry {
  id: string;
  type: 'direct';
  config: DirectRuntimeConfig;
}

export interface DockerRuntimeEntry {
  id: string;
  type: 'docker';
  config: DockerRuntimeConfig;
}

export interface KubernetesRuntimeEntry {
  id: string;
  type: 'kubernetes';
  config: KubernetesRuntimeConfig;
}

export type RuntimeEntry = DirectRuntimeEntry | DockerRuntimeEntry | KubernetesRuntimeEntry;

export interface SSEConfig {
  /** Enable SSE event forwarding from OpenCode instances */
  enabled: boolean;
  /** Max reconnect attempts before giving up (default: 10) */
  reconnectMaxAttempts: number;
  /** Base delay in ms for exponential backoff (default: 1000) */
  reconnectBaseMs: number;
  /** Filter heartbeat events to reduce noise (default: true) */
  filterHeartbeat: boolean;
}

export interface OrchestratorConfig {
  maxInstances: number;
  idleTimeoutMs: number;
  idleSweepIntervalMs: number;
  portRange: {
    start: number;
    end: number;
    /** When true (default), PortPool falls back to OS-assigned port when the configured range is exhausted */
    allowDynamicFallback?: boolean;
  };
  defaultAgentType: string;
  runtimes: RuntimeEntry[];
  healthCheck: HealthCheckConfig;
  sse: SSEConfig;
}

export interface StorageConfig {
  type: 'local';
}

export interface WorkspaceConfig {
  basePath: string;
  enforceCanonicalConfig: boolean;
  maxSizeBytes?: number;
  storage: StorageConfig;
}

export interface ClusterConfig {
  /** Enable Kubernetes OpencodeInstance status reporting. Default false (no behavior change). */
  enabled?: boolean;
  /** Namespace for OpencodeInstance objects. Default 'ao-instances'. */
  namespace?: string;
  /** Heartbeat interval ms for tracked instances. 0 = disable heartbeats. Default 60000. */
  heartbeatIntervalMs?: number;
  /** Consecutive quota errors before phase flips to QuotaExhausted. Default 2. */
  quotaFailureThreshold?: number;
  /**
   * Base URL this orchestrator is reachable at (for operator-triggered
   * migration calls). Defaults to `http://<server.host>:<server.port>` once
   * the actual port is known. Override when behind ingress/port-forwarding.
   */
  advertiseBaseUrl?: string;
}

export interface FileLoggingConfig {
  enabled: boolean;
  directory: string;
  maxFileSizeBytes: number;
  maxRotatedFiles: number;
  retentionMs: number;
}

export interface LoggingConfig {
  file: FileLoggingConfig;
}

export interface CleanupConfig {
  /** Stable logical installation owner. Required for orphaned-data cleanup. */
  ownerId: string | null;
  sweepIntervalMs: number;
  orphanedData: {
    enabled: boolean;
    gracePeriodMs: number;
  };
}

export interface AgentOrchestratorConfig {
  server: ServerConfig;
  websocket: WebSocketConfig;
  orchestrator: OrchestratorConfig;
  workspace: WorkspaceConfig;
  roles?: RolesConfig;
  cluster?: ClusterConfig;
  logging: LoggingConfig;
  cleanup: CleanupConfig;
}

const CONFIG_DIR = join(process.cwd(), 'config');
const CONFIG_PATH = join(CONFIG_DIR, 'agentorchestrator.json');
const EXAMPLE_PATH = join(CONFIG_DIR, 'agentorchestrator.example.json');
const CANONICAL_OPECONFIG_PATH = join(CONFIG_DIR, 'canonical-opencode.json');
const CANONICAL_OPECONFIG_EXAMPLE_PATH = join(CONFIG_DIR, 'canonical-opencode.example.json');

function matchConfigKey(
  current: Record<string, unknown>,
  parts: string[],
  start: number,
): { key: string; consumed: number } | undefined {
  const keys = Object.keys(current);
  for (let consumed = parts.length - start; consumed >= 1; consumed--) {
    const normalized = parts.slice(start, start + consumed).join('').toLowerCase();
    const key = keys.find(candidate => candidate.toLowerCase() === normalized);
    if (key) return { key, consumed };
  }
  return undefined;
}

function parseEnvValue(value: string | undefined): unknown {
  const trimmed = value?.trim() ?? '';
  const numValue = Number(trimmed);
  if (trimmed !== '' && Number.isFinite(numValue)) return numValue;
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  return value;
}

function applyEnvOverrides(config: Record<string, unknown>, prefix = 'AGENTORCHESTRATOR'): void {
  for (const [envKey, envValue] of Object.entries(process.env)) {
    if (!envKey.startsWith(prefix + '_')) continue;

    const parts = envKey
      .slice(prefix.length + 1)
      .split('_')
      .filter(Boolean);
    if (parts.length === 0) continue;

    let current: Record<string, unknown> = config;
    let index = 0;
    while (index < parts.length) {
      const matched = matchConfigKey(current, parts, index);
      const key = matched?.key ?? parts[index].toLowerCase();
      index += matched?.consumed ?? 1;

      if (index === parts.length) {
        // Arrays are intentionally opaque and cannot be expressed safely via
        // scalar environment variables.
        if (!Array.isArray(current[key])) current[key] = parseEnvValue(envValue);
        break;
      }

      const next = current[key];
      if (next !== undefined && (typeof next !== 'object' || next === null || Array.isArray(next))) break;
      if (next === undefined) current[key] = {};
      current = current[key] as Record<string, unknown>;
    }
  }
}

export function validateConfig(config: AgentOrchestratorConfig): void {
  validateServerConfig(config);
  validateWebsocketConfig(config);
  validateOrchestratorBasics(config);
  validateRuntimeEntries(config);
  validateHealthAndSse(config);
  validateWorkspaceConfig(config);
  validateClusterConfig(config);
  validateMaintenanceConfig(config);
}

/** Validate optional Docker process identity settings. */
export function validateDockerIdentityConfig(value: unknown): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return ['Docker runtime config must be an object'];
  }
  const config = value as Record<string, unknown>;
  const errors: string[] = [];
  if (config.containerUser !== undefined && (
    typeof config.containerUser !== 'string' ||
    !/^[A-Za-z0-9_.-]+(?::[A-Za-z0-9_.-]+)?$/.test(config.containerUser)
  )) {
    errors.push('"containerUser" must be a Docker user or uid[:gid]');
  }
  if (config.containerHome !== undefined && (
    typeof config.containerHome !== 'string' ||
    !config.containerHome.startsWith('/') ||
    config.containerHome.includes('\0')
  )) {
    errors.push('"containerHome" must be an absolute container path');
  }
  return errors;
}

function validateServerConfig(config: AgentOrchestratorConfig): void {
  const { server } = config;
  if (typeof server.port !== 'number' || server.port < 0 || !Number.isInteger(server.port)) {
    throw new Error(`Config validation failed: server.port must be a non-negative integer, got ${server.port}`);
  }
  if (!server.host || typeof server.host !== 'string') {
    throw new Error('Config validation failed: server.host must be a non-empty string');
  }
  if (typeof server.shutdownTimeoutMs !== 'number' || !Number.isInteger(server.shutdownTimeoutMs) || server.shutdownTimeoutMs <= 0) {
    throw new Error(`Config validation failed: server.shutdownTimeoutMs must be a positive integer, got ${server.shutdownTimeoutMs}`);
  }
  if (server.apiKey !== undefined && server.apiKey !== '' && (typeof server.apiKey !== 'string' || server.apiKey.length < 8)) {
    throw new Error(`Config validation failed: server.apiKey must be a string of at least 8 characters, got ${typeof server.apiKey === 'string' ? 'too short' : typeof server.apiKey}`);
  }
  const roleNamePattern = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
  if (config.roles !== undefined) {
    if (typeof config.roles !== 'object' || config.roles === null || Array.isArray(config.roles)) {
      throw new Error('Config validation failed: roles must be an object');
    }
    for (const [name, definition] of Object.entries(config.roles)) {
      if (!roleNamePattern.test(name)) {
        throw new Error(`Config validation failed: invalid custom role name "${name}"`);
      }
      if (name === 'admin' || name === 'user' || name === 'observer') {
        throw new Error(`Config validation failed: built-in role "${name}" cannot be overridden`);
      }
      if (!definition || !Array.isArray(definition.permissions) || definition.permissions.some(p => typeof p !== 'string' || !p)) {
        throw new Error(`Config validation failed: role "${name}" permissions must be an array of non-empty strings`);
      }
    }
  }
  const configuredRoleNames = new Set(['admin', 'user', 'observer', ...Object.keys(config.roles ?? {})]);
  if (server.apiKeys !== undefined) {
    if (!Array.isArray(server.apiKeys)) {
      throw new Error('Config validation failed: server.apiKeys must be an array');
    }
    const keys = new Set<string>();
    for (const entry of server.apiKeys) {
      if (typeof entry !== 'object' || entry === null) {
        throw new Error('Config validation failed: each entry in server.apiKeys must be an object');
      }
      if (typeof entry.key !== 'string' || entry.key.length < 8) {
        throw new Error('Config validation failed: each apiKeys entry must have a "key" string of at least 8 characters');
      }
      if (/^(?:changeme|replace[-_ ]?me)/i.test(entry.key)) {
        throw new Error('Config validation failed: replace placeholder API keys before starting');
      }
      if (typeof entry.role !== 'string' || !configuredRoleNames.has(entry.role)) {
        throw new Error(`Config validation failed: apiKeys entry references unknown role "${entry.role}"`);
      }
      if (keys.has(entry.key)) {
        throw new Error(`Config validation failed: duplicate apiKey "${entry.key.slice(0, 4)}..."`);
      }
      keys.add(entry.key);
    }
  }

  if (server.rbac !== undefined) {
    if (typeof server.rbac !== 'object' || server.rbac === null) {
      throw new Error('Config validation failed: server.rbac must be an object');
    }
    if (server.rbac.enabled !== undefined && typeof server.rbac.enabled !== 'boolean') {
      throw new Error('Config validation failed: server.rbac.enabled must be a boolean');
    }
    if (server.rbac.enabled === true) {
      const hasKeys =
        (server.apiKeys !== undefined && server.apiKeys.length > 0) ||
        (server.apiKey !== undefined && server.apiKey.length >= 8);
      if (!hasKeys) {
        throw new Error(
          'Config validation failed: server.rbac.enabled is true but no API keys configured. ' +
          'Add keys to server.apiKeys or set server.rbac.enabled to false.'
        );
      }
    }
  }
}

function validateWebsocketConfig(config: AgentOrchestratorConfig): void {
  const { websocket } = config;
  if (typeof websocket.heartbeatIntervalMs !== 'number' || websocket.heartbeatIntervalMs <= 0) {
    throw new Error(`Config validation failed: websocket.heartbeatIntervalMs must be positive, got ${websocket.heartbeatIntervalMs}`);
  }
  if (typeof websocket.idleTimeoutMs !== 'number' || websocket.idleTimeoutMs <= 0) {
    throw new Error(`Config validation failed: websocket.idleTimeoutMs must be positive, got ${websocket.idleTimeoutMs}`);
  }
}

function validateOrchestratorBasics(config: AgentOrchestratorConfig): void {
  const { orchestrator } = config;
  const orchestratorRaw = orchestrator as unknown as Record<string, unknown>;
  if ('runtime' in orchestratorRaw) {
    throw new Error(
      'Config validation failed: orchestrator.runtime is deprecated. ' +
      'Use orchestrator.runtimes (array) instead. See config/agentorchestrator.example.json.'
    );
  }
  if ('runtimeConfig' in orchestratorRaw) {
    throw new Error(
      'Config validation failed: orchestrator.runtimeConfig is deprecated. ' +
      'Move each runtime config into orchestrator.runtimes[].config. See config/agentorchestrator.example.json.'
    );
  }
  if ('agentType' in orchestratorRaw) {
    throw new Error(
      'Config validation failed: orchestrator.agentType is deprecated. ' +
      'Use orchestrator.defaultAgentType instead. See config/agentorchestrator.example.json.'
    );
  }

  if (typeof orchestrator.maxInstances !== 'number' || !Number.isInteger(orchestrator.maxInstances) || orchestrator.maxInstances <= 0) {
    throw new Error(`Config validation failed: orchestrator.maxInstances must be a positive integer, got ${orchestrator.maxInstances}`);
  }
  if (typeof orchestrator.idleTimeoutMs !== 'number' || orchestrator.idleTimeoutMs < 0) {
    throw new Error(`Config validation failed: orchestrator.idleTimeoutMs must be non-negative, got ${orchestrator.idleTimeoutMs}`);
  }
  if (typeof orchestrator.idleSweepIntervalMs !== 'number' || orchestrator.idleSweepIntervalMs <= 0) {
    throw new Error(`Config validation failed: orchestrator.idleSweepIntervalMs must be positive, got ${orchestrator.idleSweepIntervalMs}`);
  }
  if (typeof orchestrator.portRange.start !== 'number' || !Number.isInteger(orchestrator.portRange.start) || orchestrator.portRange.start <= 0) {
    throw new Error(`Config validation failed: orchestrator.portRange.start must be a positive integer, got ${orchestrator.portRange.start}`);
  }
  if (typeof orchestrator.portRange.end !== 'number' || !Number.isInteger(orchestrator.portRange.end) || orchestrator.portRange.end <= 0) {
    throw new Error(`Config validation failed: orchestrator.portRange.end must be a positive integer, got ${orchestrator.portRange.end}`);
  }
  if (orchestrator.portRange.end <= orchestrator.portRange.start) {
    throw new Error(`Config validation failed: portRange.end (${orchestrator.portRange.end}) must be greater than portRange.start (${orchestrator.portRange.start})`);
  }
  if (orchestrator.portRange.allowDynamicFallback !== undefined && typeof orchestrator.portRange.allowDynamicFallback !== 'boolean') {
    throw new Error(`Config validation failed: orchestrator.portRange.allowDynamicFallback must be a boolean, got ${orchestrator.portRange.allowDynamicFallback}`);
  }
  const dynamicFallback = orchestrator.portRange.allowDynamicFallback ?? true;
  if (!dynamicFallback) {
    const portCount = orchestrator.portRange.end - orchestrator.portRange.start + 1;
    if (orchestrator.maxInstances > portCount) {
      throw new Error(
        `Config validation failed: maxInstances (${orchestrator.maxInstances}) cannot exceed available ports (${portCount}). ` +
        `Either increase portRange, decrease maxInstances, or enable allowDynamicFallback.`
      );
    }
  }
}

function validateRuntimeEntries(config: AgentOrchestratorConfig): void {
  const { orchestrator } = config;
  if (!Array.isArray(orchestrator.runtimes) || orchestrator.runtimes.length === 0) {
    throw new Error('Config validation failed: orchestrator.runtimes must be a non-empty array');
  }
  if (typeof orchestrator.defaultAgentType !== 'string' || !orchestrator.defaultAgentType) {
    throw new Error(`Config validation failed: orchestrator.defaultAgentType must be a non-empty string, got ${orchestrator.defaultAgentType}`);
  }
  const runtimeIds = new Set<string>();
  let defaultFound = false;
  for (const entry of orchestrator.runtimes) {
    if (typeof entry.id !== 'string' || !entry.id) {
      throw new Error('Config validation failed: each runtime entry must have a non-empty string "id"');
    }
    if (runtimeIds.has(entry.id)) {
      throw new Error(`Config validation failed: duplicate runtime id "${entry.id}"`);
    }
    runtimeIds.add(entry.id);
    if (entry.id === orchestrator.defaultAgentType) defaultFound = true;

    if (typeof entry.type !== 'string' || !entry.type) {
      throw new Error('Config validation failed: each runtime entry must have a non-empty string "type"');
    }
    if (typeof entry.config !== 'object' || entry.config === null) {
      throw new Error(`Config validation failed: runtime entry "${entry.id}" must have a "config" object`);
    }
  }
  if (!defaultFound) {
    throw new Error(`Config validation failed: defaultAgentType "${orchestrator.defaultAgentType}" not found in runtimes array`);
  }
}

function validateHealthAndSse(config: AgentOrchestratorConfig): void {
  const { orchestrator } = config;
  if (typeof orchestrator.healthCheck.retries !== 'number' || !Number.isInteger(orchestrator.healthCheck.retries) || orchestrator.healthCheck.retries <= 0) {
    throw new Error(`Config validation failed: healthCheck.retries must be a positive integer, got ${orchestrator.healthCheck.retries}`);
  }
  if (typeof orchestrator.healthCheck.intervalMs !== 'number' || orchestrator.healthCheck.intervalMs <= 0) {
    throw new Error(`Config validation failed: healthCheck.intervalMs must be positive, got ${orchestrator.healthCheck.intervalMs}`);
  }
  if (typeof orchestrator.healthCheck.clientTimeoutMs !== 'number' || !Number.isInteger(orchestrator.healthCheck.clientTimeoutMs) || orchestrator.healthCheck.clientTimeoutMs <= 0) {
    throw new Error(`Config validation failed: healthCheck.clientTimeoutMs must be a positive integer, got ${orchestrator.healthCheck.clientTimeoutMs}`);
  }

  if (orchestrator.sse) {
    if (typeof orchestrator.sse.enabled !== 'boolean') {
      throw new Error(`Config validation failed: sse.enabled must be a boolean, got ${typeof orchestrator.sse.enabled}`);
    }
    if (typeof orchestrator.sse.reconnectMaxAttempts !== 'number' || !Number.isInteger(orchestrator.sse.reconnectMaxAttempts) || orchestrator.sse.reconnectMaxAttempts <= 0) {
      throw new Error(`Config validation failed: sse.reconnectMaxAttempts must be a positive integer, got ${orchestrator.sse.reconnectMaxAttempts}`);
    }
    if (typeof orchestrator.sse.reconnectBaseMs !== 'number' || orchestrator.sse.reconnectBaseMs <= 0) {
      throw new Error(`Config validation failed: sse.reconnectBaseMs must be positive, got ${orchestrator.sse.reconnectBaseMs}`);
    }
    if (typeof orchestrator.sse.filterHeartbeat !== 'boolean') {
      throw new Error(`Config validation failed: sse.filterHeartbeat must be a boolean, got ${typeof orchestrator.sse.filterHeartbeat}`);
    }
  }
}

function validateWorkspaceConfig(config: AgentOrchestratorConfig): void {
  if (!config.workspace.basePath || typeof config.workspace.basePath !== 'string') {
    throw new Error('Config validation failed: workspace.basePath must be a non-empty string');
  }
  if (typeof config.workspace.enforceCanonicalConfig !== 'boolean') {
    throw new Error(`Config validation failed: workspace.enforceCanonicalConfig must be a boolean, got ${config.workspace.enforceCanonicalConfig}`);
  }
  if (config.workspace.maxSizeBytes !== undefined) {
    if (typeof config.workspace.maxSizeBytes !== 'number' || !Number.isInteger(config.workspace.maxSizeBytes) || config.workspace.maxSizeBytes < 0) {
      throw new Error(`Config validation failed: workspace.maxSizeBytes must be a non-negative integer, got ${config.workspace.maxSizeBytes}`);
    }
  }
  if (config.workspace.storage) {
    if (config.workspace.storage.type !== 'local') {
      throw new Error(`Config validation failed: workspace.storage.type must be "local", got ${config.workspace.storage.type}`);
    }
  }
}

function validateClusterConfig(config: AgentOrchestratorConfig): void {
  if (config.cluster !== undefined) {
    if (config.cluster.enabled !== undefined && typeof config.cluster.enabled !== 'boolean') {
      throw new Error(`Config validation failed: cluster.enabled must be a boolean, got ${config.cluster.enabled}`);
    }
    if (config.cluster.namespace !== undefined && (typeof config.cluster.namespace !== 'string' || !config.cluster.namespace)) {
      throw new Error('Config validation failed: cluster.namespace must be a non-empty string');
    }
    if (config.cluster.heartbeatIntervalMs !== undefined && (!Number.isInteger(config.cluster.heartbeatIntervalMs) || config.cluster.heartbeatIntervalMs < 0)) {
      throw new Error(`Config validation failed: cluster.heartbeatIntervalMs must be a non-negative integer, got ${config.cluster.heartbeatIntervalMs}`);
    }
    if (config.cluster.quotaFailureThreshold !== undefined && (!Number.isInteger(config.cluster.quotaFailureThreshold) || config.cluster.quotaFailureThreshold < 1)) {
      throw new Error(`Config validation failed: cluster.quotaFailureThreshold must be a positive integer, got ${config.cluster.quotaFailureThreshold}`);
    }
    if (config.cluster.advertiseBaseUrl !== undefined && (typeof config.cluster.advertiseBaseUrl !== 'string' || !config.cluster.advertiseBaseUrl)) {
      throw new Error('Config validation failed: cluster.advertiseBaseUrl must be a non-empty string');
    }
  }
}

function validateMaintenanceConfig(config: AgentOrchestratorConfig): void {
  const fileLogging = config.logging?.file;
  if (!fileLogging || typeof fileLogging !== 'object') {
    throw new Error('Config validation failed: logging.file must be an object');
  }
  if (typeof fileLogging.enabled !== 'boolean') {
    throw new Error('Config validation failed: logging.file.enabled must be a boolean');
  }
  if (typeof fileLogging.directory !== 'string' || !fileLogging.directory.trim()) {
    throw new Error('Config validation failed: logging.file.directory must be a non-empty string');
  }
  const resolvedLogDirectory = resolve(process.cwd(), fileLogging.directory);
  if (resolvedLogDirectory === parsePath(resolvedLogDirectory).root) {
    throw new Error('Config validation failed: logging.file.directory cannot be a filesystem root');
  }
  for (const [name, value] of [
    ['maxFileSizeBytes', fileLogging.maxFileSizeBytes],
    ['maxRotatedFiles', fileLogging.maxRotatedFiles],
    ['retentionMs', fileLogging.retentionMs],
  ] as const) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`Config validation failed: logging.file.${name} must be a positive safe integer, got ${value}`);
    }
  }

  if (!config.cleanup || typeof config.cleanup !== 'object') {
    throw new Error('Config validation failed: cleanup must be an object');
  }
  if (!Number.isSafeInteger(config.cleanup.sweepIntervalMs) || config.cleanup.sweepIntervalMs <= 0) {
    throw new Error(`Config validation failed: cleanup.sweepIntervalMs must be a positive safe integer, got ${config.cleanup.sweepIntervalMs}`);
  }
  if (config.cleanup.ownerId !== null && (
    typeof config.cleanup.ownerId !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(config.cleanup.ownerId)
  )) {
    throw new Error('Config validation failed: cleanup.ownerId must be null or a stable identifier containing letters, digits, dot, underscore, or hyphen');
  }
  if (!config.cleanup.orphanedData || typeof config.cleanup.orphanedData !== 'object') {
    throw new Error('Config validation failed: cleanup.orphanedData must be an object');
  }
  if (typeof config.cleanup.orphanedData.enabled !== 'boolean') {
    throw new Error('Config validation failed: cleanup.orphanedData.enabled must be a boolean');
  }
  if (!Number.isSafeInteger(config.cleanup.orphanedData.gracePeriodMs) || config.cleanup.orphanedData.gracePeriodMs <= 0) {
    throw new Error(`Config validation failed: cleanup.orphanedData.gracePeriodMs must be a positive safe integer, got ${config.cleanup.orphanedData.gracePeriodMs}`);
  }
  if (config.cleanup.orphanedData.enabled && !config.cleanup.ownerId) {
    throw new Error('Config validation failed: cleanup.ownerId is required when cleanup.orphanedData.enabled is true');
  }
}

export function readJSON(path: string): Record<string, unknown> {
  const raw = readFileSync(path, 'utf-8');
  return parseJSONC(raw) as Record<string, unknown>;
}

export function loadCanonicalConfig(enforce: boolean): Record<string, unknown> {
  const path = existsSync(CANONICAL_OPECONFIG_PATH)
    ? CANONICAL_OPECONFIG_PATH
    : CANONICAL_OPECONFIG_EXAMPLE_PATH;
  if (!existsSync(path)) {
    if (enforce) {
      throw new Error(
        `Canonical opencode config not found at ${CANONICAL_OPECONFIG_PATH} or ${CANONICAL_OPECONFIG_EXAMPLE_PATH}. ` +
        'Create it or set workspace.enforceCanonicalConfig to false.'
      );
    }
    return {};
  }
  return readJSON(path) as Record<string, unknown>;
}

export function defaultConfig(): AgentOrchestratorConfig {
  return {
    server: {
      port: 0,
      host: '127.0.0.1',
      shutdownTimeoutMs: 15000,
    },
    websocket: {
      heartbeatIntervalMs: 30000,
      idleTimeoutMs: 600000,
    },
    orchestrator: {
      maxInstances: 10,
      idleTimeoutMs: 600000,
      idleSweepIntervalMs: 60000,
      portRange: { start: 30000, end: 30100, allowDynamicFallback: true },
      defaultAgentType: 'opencode-direct',
      runtimes: [{ id: 'opencode-direct', type: 'direct', config: { binary: 'opencode', version: '1.18.35' } }],
      healthCheck: { retries: 10, intervalMs: 500, clientTimeoutMs: 5000 },
      sse: { enabled: true, reconnectMaxAttempts: 10, reconnectBaseMs: 1000, filterHeartbeat: true },
    },
    workspace: {
      basePath: './workspace',
      enforceCanonicalConfig: true,
      maxSizeBytes: 50 * 1024 * 1024,
      storage: { type: 'local' },
    },
    cluster: {
      enabled: false,
      namespace: 'ao-instances',
      heartbeatIntervalMs: 60000,
      quotaFailureThreshold: 2,
    },
    logging: {
      file: {
        enabled: false,
        directory: './logs',
        maxFileSizeBytes: 10 * 1024 * 1024,
        maxRotatedFiles: 10,
        retentionMs: 7 * 24 * 60 * 60 * 1000,
      },
    },
    cleanup: {
      ownerId: null,
      sweepIntervalMs: 60 * 60 * 1000,
      orphanedData: {
        enabled: false,
        gracePeriodMs: 30 * 24 * 60 * 60 * 1000,
      },
    },
  };
}

function mergeDefaults<T>(defaults: T, overrides: unknown): T {
  if (overrides === undefined || overrides === null) return defaults;
  if (typeof defaults !== 'object' || typeof overrides !== 'object') return overrides as T;
  if (Array.isArray(defaults) || Array.isArray(overrides)) return overrides as T;

  const result = { ...(defaults as Record<string, unknown>) };
  for (const key of Object.keys(overrides as Record<string, unknown>)) {
    const overrideVal = (overrides as Record<string, unknown>)[key];
    const defaultVal = (defaults as Record<string, unknown>)[key];
    if (
      overrideVal !== undefined &&
      typeof overrideVal === 'object' && !Array.isArray(overrideVal) &&
      defaultVal !== undefined && typeof defaultVal === 'object' && !Array.isArray(defaultVal)
    ) {
      result[key] = mergeDefaults(defaultVal, overrideVal);
    } else {
      result[key] = overrideVal;
    }
  }
  return result as T;
}

/**
 * Normalize apiKeys from legacy apiKey or apiKeys array.
 * - If apiKeys is set, use it directly.
 * - If only apiKey is set, convert to [{ key, role: 'admin' }].
 * - If neither is set, return undefined (no auth).
 */
export function normalizeApiKeys(serverConfig: ServerConfig): ApiKeyEntry[] | undefined {
  if (serverConfig.apiKeys && serverConfig.apiKeys.length > 0) {
    return serverConfig.apiKeys;
  }
  if (serverConfig.apiKey && serverConfig.apiKey.length >= 8) {
    return [{ key: serverConfig.apiKey, role: 'admin' }];
  }
  return undefined;
}

export function loadConfig(configPath?: string): AgentOrchestratorConfig {
  let resolvedPath: string | undefined;

  if (configPath) {
    if (!existsSync(configPath)) {
      throw new Error(`Config file not found: ${configPath}`);
    }
    resolvedPath = configPath;
  } else {
    const aoConfigPath = join(process.cwd(), 'ao.config.json');
    if (existsSync(aoConfigPath)) {
      resolvedPath = aoConfigPath;
    } else if (existsSync(CONFIG_PATH)) {
      resolvedPath = CONFIG_PATH;
    } else if (existsSync(EXAMPLE_PATH)) {
      console.warn(`[config-loader] ${CONFIG_PATH} not found, falling back to ${EXAMPLE_PATH}. Copy it to use as your config.`);
      resolvedPath = EXAMPLE_PATH;
    }
  }

  let config: AgentOrchestratorConfig;
  if (resolvedPath) {
    const parsed = readJSON(resolvedPath);
    config = mergeDefaults(defaultConfig(), parsed);
  } else {
    config = defaultConfig();
  }
  applyEnvOverrides(config as unknown as Record<string, unknown>);
  validateConfig(config);
  return config;
}
