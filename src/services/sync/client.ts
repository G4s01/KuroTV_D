import type {
  BackupExportData,
  BackupImportResponse,
  ClientHealthResponse,
  CreateProfileRequest,
  DeleteDeviceResponse,
  DeleteProfileResponse,
  DeltaPushRequest,
  DeltaPushResponse,
  DeviceLoginRequest,
  DeviceLoginResponse,
  DeviceType,
  KuroSyncClientOptions,
  ListDevicesResponse,
  LogoutResponse,
  PairingApproveRequest,
  PairingApproveResponse,
  PairingStartRequest,
  PairingStartResponse,
  PairingStatusResponse,
  ProfileItem,
  ProfileMutationResponse,
  PurgeRevokedDevicesResponse,
  RemotePullResponse,
  RevokeDeviceResponse,
  RevokeWebSessionsRequest,
  RevokeWebSessionsResponse,
  SwitchProfileResponse,
  TokenExchangeRequest,
  TokenExchangeResponse,
  UpdateDeviceRequest,
  UpdateDeviceResponse,
  UpdateProfileRequest,
} from './types';

export class KuroSyncHttpError extends Error {
  status: number;
  isProxyBlock: boolean;
  isHtmlResponse: boolean;
  isKuroSyncJson: boolean;
  cfRay?: string;

  constructor(
    message: string,
    meta: {
      status: number;
      isProxyBlock?: boolean;
      isHtmlResponse?: boolean;
      isKuroSyncJson?: boolean;
      cfRay?: string;
    }
  ) {
    super(message);
    this.name = 'KuroSyncHttpError';
    this.status = meta.status;
    this.isProxyBlock = Boolean(meta.isProxyBlock);
    this.isHtmlResponse = Boolean(meta.isHtmlResponse);
    this.isKuroSyncJson = Boolean(meta.isKuroSyncJson);
    this.cfRay = meta.cfRay;
  }
}

function getHeaderCaseInsensitive(headers: unknown, name: string): string {
  if (!headers) return '';
  const maybeHeaders = headers as { get?: (key: string) => string | null };
  if (typeof maybeHeaders.get === 'function') {
    return String(maybeHeaders.get(name) || '');
  }
  if (typeof headers === 'object') {
    const record = headers as Record<string, unknown>;
    const target = name.toLowerCase();
    for (const key of Object.keys(record)) {
      if (key.toLowerCase() === target) {
        return String(record[key] || '');
      }
    }
  }
  return '';
}

export class KuroSyncClient {
  private baseUrl: string;
  private deviceToken?: string;

  constructor(public readonly options: KuroSyncClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.deviceToken = options.deviceToken;
  }

  private async fetchWithTimeout(
    url: string,
    init?: RequestInit,
    timeoutMs = 15000
  ): Promise<Response> {
    if (init?.signal) {
      return fetch(url, init);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      try {
        controller.abort();
      } catch {
        // Ignore abort cleanup error
      }
    }, timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  setBaseUrl(url: string): void {
    this.baseUrl = url.replace(/\/+$/, '');
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setDeviceToken(token?: string): void {
    this.deviceToken = token;
  }

  getDeviceToken(): string | undefined {
    return this.deviceToken;
  }

  private getUrl(path: string): string {
    if (!this.baseUrl) {
      throw new Error('URL del server KuroSync non configurato');
    }
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return `${this.baseUrl}${cleanPath}`;
  }

  private getHeaders(
    extraHeaders?: Record<string, string>
  ): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...extraHeaders,
    };
    if (this.deviceToken) {
      headers.Authorization = `Bearer ${this.deviceToken}`;
    }
    return headers;
  }

  private async handleErrorResponse(
    res: Response,
    fallbackAction: string
  ): Promise<never> {
    let errorMessage = `${fallbackAction} failed with status: ${res.status}`;
    const serverHeader = getHeaderCaseInsensitive(res.headers, 'server');
    const cfRay =
      getHeaderCaseInsensitive(res.headers, 'cf-ray') || undefined;
    const cfMitigated = getHeaderCaseInsensitive(res.headers, 'cf-mitigated');
    const contentType = getHeaderCaseInsensitive(
      res.headers,
      'content-type'
    ).toLowerCase();

    let rawText = '';
    let parsedJson: Record<string, unknown> | null = null;

    try {
      if (typeof res.text === 'function') {
        rawText = await res.text();
        const trimmed = rawText.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          try {
            parsedJson = JSON.parse(trimmed) as Record<string, unknown>;
          } catch {
            // Body is not valid JSON
          }
        }
      } else if (typeof res.json === 'function') {
        parsedJson = (await res.json()) as Record<string, unknown>;
      }
    } catch {
      // Body unreadable
    }

    const isHtmlResponse =
      contentType.includes('text/html') ||
      contentType.includes('application/xhtml') ||
      /^\s*(<!doctype\s+html|<html[\s>])/i.test(rawText);

    const isKuroSyncJson = Boolean(
      parsedJson &&
        typeof parsedJson === 'object' &&
        !Array.isArray(parsedJson) &&
        !cfMitigated &&
        (typeof parsedJson.error === 'string' ||
          typeof parsedJson.message === 'string' ||
          typeof parsedJson.ok === 'boolean')
    );

    const isCloudflareBody =
      /attention required!?\s*\|\s*cloudflare|sorry,\s*you have been blocked|error code:\s*1020|cf-error-details|just a moment\.\.\.|__cf_chl_|cloudflare ray id/i.test(
        rawText
      );
    const hasCloudflareHeader =
      Boolean(cfMitigated) ||
      serverHeader.toLowerCase().includes('cloudflare') ||
      Boolean(cfRay);

    const isProxyBlock = Boolean(
      cfMitigated ||
        isCloudflareBody ||
        (hasCloudflareHeader &&
          (!isKuroSyncJson || res.status === 403 || isHtmlResponse)) ||
        (res.status === 403 && (!isKuroSyncJson || isHtmlResponse)) ||
        (res.status === 401 && isHtmlResponse)
    );

    if (isKuroSyncJson && parsedJson) {
      const msg = parsedJson.message || parsedJson.error;
      if (typeof msg === 'string' && msg) {
        errorMessage = `${fallbackAction} failed (${res.status}): ${msg}`;
      }
    }

    if (isProxyBlock) {
      errorMessage = `Connessione al server rifiutata (HTTP ${res.status}).`;
    }

    throw new KuroSyncHttpError(errorMessage, {
      status: res.status,
      isProxyBlock,
      isHtmlResponse,
      isKuroSyncJson,
      cfRay,
    });
  }

  async checkHealth(): Promise<ClientHealthResponse> {
    const res = await this.fetchWithTimeout(this.getUrl('/api/health'), {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Health check');
    }
    return (await res.json()) as ClientHealthResponse;
  }

  async loginWithPassword(password: string): Promise<{
    ok: boolean;
    token: string;
    deviceId: string;
    profileId: string;
    profile: { id: string; name: string };
  }> {
    const res = await this.fetchWithTimeout(this.getUrl('/api/auth/login'), {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ password }),
    });
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Direct login');
    }
    const data = (await res.json()) as {
      deviceToken?: string;
      token?: string;
      sessionToken?: string;
      deviceId: string;
      profileId?: string;
      profile?: { id: string; name: string };
    };
    const token = data.deviceToken || data.token || data.sessionToken || '';
    if (token) {
      this.deviceToken = token;
    }
    const profileId = data.profileId || data.profile?.id || 'default';
    return {
      ok: true,
      token,
      deviceId: data.deviceId,
      profileId,
      profile: data.profile || { id: profileId, name: 'Principale' },
    };
  }

  async loginDevice(req: DeviceLoginRequest): Promise<DeviceLoginResponse> {
    const res = await this.fetchWithTimeout(
      this.getUrl('/api/auth/device-login'),
      {
        method: 'POST',
        headers: this.getHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(req),
      }
    );
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Device login');
    }
    const data = (await res.json()) as DeviceLoginResponse;
    if (data.deviceToken) {
      this.deviceToken = data.deviceToken;
    }
    return data;
  }

  async exchangeToken(
    req: TokenExchangeRequest
  ): Promise<TokenExchangeResponse> {
    const res = await this.fetchWithTimeout(this.getUrl('/api/auth/exchange'), {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(req),
    });
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Token exchange');
    }
    const data = (await res.json()) as TokenExchangeResponse;
    if (data.deviceToken) {
      this.deviceToken = data.deviceToken;
    }
    return data;
  }

  async logout(): Promise<LogoutResponse> {
    const res = await this.fetchWithTimeout(this.getUrl('/api/auth/logout'), {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
    });
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Logout');
    }
    const data = (await res.json()) as LogoutResponse;
    this.deviceToken = undefined;
    return data;
  }

  async listProfilesWithPassword(password: string): Promise<ProfileItem[]> {
    const res = await this.fetchWithTimeout(this.getUrl('/api/auth/profiles'), {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ password }),
    });
    if (!res.ok) {
      await this.handleErrorResponse(res, 'List profiles with password');
    }
    const data = (await res.json()) as {
      ok: boolean;
      profiles: ProfileItem[];
    };
    return data.profiles || [];
  }

  async listProfiles(): Promise<ProfileItem[]> {
    const res = await this.fetchWithTimeout(this.getUrl('/api/profiles'), {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) {
      await this.handleErrorResponse(res, 'List profiles');
    }
    const data = (await res.json()) as {
      ok: boolean;
      profiles: ProfileItem[];
    };
    return data.profiles || [];
  }

  async switchProfile(profileId: string): Promise<SwitchProfileResponse> {
    const res = await this.fetchWithTimeout(
      this.getUrl('/api/auth/switch-profile'),
      {
        method: 'POST',
        headers: this.getHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ profileId }),
      }
    );
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Switch profile');
    }
    return (await res.json()) as SwitchProfileResponse;
  }

  async createProfile(
    req: CreateProfileRequest
  ): Promise<ProfileMutationResponse> {
    const res = await this.fetchWithTimeout(this.getUrl('/api/profiles'), {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(req),
    });
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Create profile');
    }
    return (await res.json()) as ProfileMutationResponse;
  }

  async updateProfile(
    id: string,
    req: UpdateProfileRequest
  ): Promise<ProfileMutationResponse> {
    const res = await this.fetchWithTimeout(
      this.getUrl(`/api/profiles/${encodeURIComponent(id)}`),
      {
        method: 'PUT',
        headers: this.getHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(req),
      }
    );
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Update profile');
    }
    return (await res.json()) as ProfileMutationResponse;
  }

  async deleteProfile(id: string): Promise<DeleteProfileResponse> {
    const res = await this.fetchWithTimeout(
      this.getUrl(`/api/profiles/${encodeURIComponent(id)}`),
      {
        method: 'DELETE',
        headers: this.getHeaders(),
      }
    );
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Delete profile');
    }
    return (await res.json()) as DeleteProfileResponse;
  }

  private getDeviceQuery(options?: {
    profileId?: string;
    deviceType?: DeviceType;
  }): string {
    const parts: string[] = [];
    if (options?.profileId && options.profileId.trim().length > 0) {
      parts.push(`profileId=${encodeURIComponent(options.profileId.trim())}`);
    }
    if (options?.deviceType && options.deviceType.trim().length > 0) {
      parts.push(`deviceType=${encodeURIComponent(options.deviceType.trim())}`);
    }
    return parts.length > 0 ? `?${parts.join('&')}` : '';
  }

  async listDevices(options?: {
    profileId?: string;
    deviceType?: DeviceType;
  }): Promise<ListDevicesResponse> {
    const qs = this.getDeviceQuery(options);
    const res = await this.fetchWithTimeout(this.getUrl(`/api/devices${qs}`), {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) {
      await this.handleErrorResponse(res, 'List devices');
    }
    return (await res.json()) as ListDevicesResponse;
  }

  async updateDevice(
    id: string,
    req: UpdateDeviceRequest
  ): Promise<UpdateDeviceResponse> {
    const res = await this.fetchWithTimeout(
      this.getUrl(`/api/devices/${encodeURIComponent(id)}`),
      {
        method: 'PUT',
        headers: this.getHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(req),
      }
    );
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Update device');
    }
    return (await res.json()) as UpdateDeviceResponse;
  }

  async revokeDevice(id: string): Promise<RevokeDeviceResponse> {
    const res = await this.fetchWithTimeout(
      this.getUrl(`/api/devices/${encodeURIComponent(id)}`),
      {
        method: 'DELETE',
        headers: this.getHeaders(),
      }
    );
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Revoke device');
    }
    return (await res.json()) as RevokeDeviceResponse;
  }

  async deleteDevicePermanently(id: string): Promise<DeleteDeviceResponse> {
    const res = await this.fetchWithTimeout(
      this.getUrl(`/api/devices/${encodeURIComponent(id)}?purge=true`),
      {
        method: 'DELETE',
        headers: this.getHeaders(),
      }
    );
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Delete device permanently');
    }
    return (await res.json()) as DeleteDeviceResponse;
  }

  async purgeRevokedDevices(options?: {
    profileId?: string;
    deviceType?: DeviceType;
  }): Promise<PurgeRevokedDevicesResponse> {
    const qs = this.getDeviceQuery(options);
    const res = await this.fetchWithTimeout(
      this.getUrl(`/api/devices/revoked${qs}`),
      {
        method: 'DELETE',
        headers: this.getHeaders(),
      }
    );
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Purge revoked devices');
    }
    return (await res.json()) as PurgeRevokedDevicesResponse;
  }

  async revokeWebSessions(
    req?: RevokeWebSessionsRequest
  ): Promise<RevokeWebSessionsResponse> {
    const res = await this.fetchWithTimeout(
      this.getUrl('/api/devices/revoke-web'),
      {
        method: 'POST',
        headers: this.getHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(req || {}),
      }
    );
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Revoke web sessions');
    }
    return (await res.json()) as RevokeWebSessionsResponse;
  }

  async startTvPairing(
    req: PairingStartRequest
  ): Promise<PairingStartResponse> {
    const res = await this.fetchWithTimeout(this.getUrl('/api/pair/start'), {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(req),
    });
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Start TV pairing');
    }
    return (await res.json()) as PairingStartResponse;
  }

  async pollTvPairing(
    code: string,
    pairSecret: string
  ): Promise<PairingStatusResponse> {
    const normalizedCode = code.trim().toUpperCase();
    const res = await this.fetchWithTimeout(
      this.getUrl(`/api/pair/status?code=${encodeURIComponent(normalizedCode)}`),
      {
        method: 'GET',
        headers: this.getHeaders({ 'X-Pair-Secret': pairSecret }),
      }
    );
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Poll TV pairing');
    }
    const data = (await res.json()) as PairingStatusResponse;
    if (data.status === 'approved' && data.deviceToken) {
      this.deviceToken = data.deviceToken;
    }
    return data;
  }

  async approveTvPairing(
    req: PairingApproveRequest
  ): Promise<PairingApproveResponse> {
    const res = await this.fetchWithTimeout(this.getUrl('/api/pair/approve'), {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(req),
    });
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Approve TV pairing');
    }
    return (await res.json()) as PairingApproveResponse;
  }

  async pullDelta(since = 0): Promise<RemotePullResponse> {
    const res = await this.fetchWithTimeout(
      this.getUrl(`/api/sync/pull?since=${since}`),
      {
        method: 'GET',
        headers: this.getHeaders(),
      }
    );
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Pull delta');
    }
    return (await res.json()) as RemotePullResponse;
  }

  async pushDelta(
    delta: DeltaPushRequest,
    initOverrides?: { keepalive?: boolean }
  ): Promise<DeltaPushResponse> {
    const res = await this.fetchWithTimeout(this.getUrl('/api/sync/push'), {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(delta),
      ...(initOverrides?.keepalive ? { keepalive: true } : {}),
    });
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Push delta');
    }
    return (await res.json()) as DeltaPushResponse;
  }

  async exportBackup(profileId?: string): Promise<BackupExportData> {
    const query = profileId
      ? `?profileId=${encodeURIComponent(profileId)}`
      : '';
    const res = await this.fetchWithTimeout(
      this.getUrl(`/api/sync/export${query}`),
      {
        method: 'GET',
        headers: this.getHeaders(),
      }
    );
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Export backup');
    }
    return (await res.json()) as BackupExportData;
  }

  async importBackup(data: BackupExportData): Promise<BackupImportResponse> {
    const res = await this.fetchWithTimeout(this.getUrl('/api/sync/import'), {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      await this.handleErrorResponse(res, 'Import backup');
    }
    return (await res.json()) as BackupImportResponse;
  }
}
