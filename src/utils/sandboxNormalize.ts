import type { SandboxRecord } from '../domain/types';

interface SandboxLike {
  [key: string]: unknown;
}

export function normalizeSandboxRecord(raw: SandboxLike): SandboxRecord {
  const id = toStringValue(raw.id) ?? toStringValue(raw.sandboxId) ?? '';
  const realm = toStringValue(raw.realm) ?? toStringValue(raw.realmName);
  const instance =
    toStringValue(raw.instance) ??
    inferInstanceFromFriendlyId(id, realm) ??
    inferInstanceFromHostname(toStringValue(raw.hostname));

  return {
    id,
    realm,
    instance,
    state: toStringValue(raw.state) ?? toStringValue(raw.sandboxState),
    profile: toStringValue(raw.resourceProfile) ?? toStringValue(raw.profile),
    created: toStringValue(raw.createdAt) ?? toStringValue(raw.created),
    eol: toStringValue(raw.eol),
    hostname: toStringValue(raw.hostname),
    createdBy: toStringValue(raw.createdBy) ?? toStringValue(raw.operationBy)
  };
}

export function extractSandboxArray(payload: unknown): SandboxLike[] {
  if (Array.isArray(payload)) {
    return payload as SandboxLike[];
  }

  if (!payload || typeof payload !== 'object') {
    return [];
  }

  const objectPayload = payload as Record<string, unknown>;
  const candidates: unknown[] = [
    objectPayload.data,
    objectPayload.result,
    objectPayload.items,
    objectPayload.sandboxes,
    isRecord(objectPayload.result) ? (objectPayload.result as Record<string, unknown>).data : undefined,
    isRecord(objectPayload.result) ? (objectPayload.result as Record<string, unknown>).items : undefined,
    isRecord(objectPayload.result) ? (objectPayload.result as Record<string, unknown>).sandboxes : undefined
  ];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate as SandboxLike[];
    }
  }

  return [];
}

function inferInstanceFromFriendlyId(id: string, realm: string | undefined): string | undefined {
  if (!realm || id.length === 0) {
    return undefined;
  }

  const normalizedRealm = realm.toLowerCase();
  const prefixDash = `${normalizedRealm}-`;
  const prefixUnderscore = `${normalizedRealm}_`;

  const normalizedId = id.toLowerCase();
  if (normalizedId.startsWith(prefixDash)) {
    return id.slice(prefixDash.length);
  }

  if (normalizedId.startsWith(prefixUnderscore)) {
    return id.slice(prefixUnderscore.length);
  }

  return undefined;
}

function inferInstanceFromHostname(hostname: string | undefined): string | undefined {
  if (!hostname) {
    return undefined;
  }

  const leftMostLabel = hostname.split('.')[0];
  const trailingDigits = leftMostLabel.match(/(\d+)$/);
  return trailingDigits?.[1];
}

function toStringValue(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
