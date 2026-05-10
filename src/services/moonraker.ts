import type {
  AccessInfo,
  ConnectionProfile,
  JobQueueStatus,
  LoginResponse,
  MoonrakerDirectoryResult,
  MoonrakerFileActionResult,
  MoonrakerFileRoot,
  MoonrakerTemperatureStore,
  NotificationMessage,
  ObjectQueryResult,
  PrintMetadata,
  PrinterInfo,
  ServerInfo,
} from '../types/moonraker'

interface JsonRpcRequest {
  jsonrpc: '2.0'
  method: string
  params?: Record<string, unknown>
  id: number
}

interface JsonRpcSuccess<T> {
  jsonrpc: '2.0'
  result: T
  id: number
}

interface JsonRpcError {
  jsonrpc: '2.0'
  error: {
    code: number
    message: string
  }
  id: number | null
}

type PendingRequest = {
  resolve: (value: unknown) => void
  reject: (reason?: unknown) => void
}

export type MoonrakerErrorKind = 'cors-or-network' | 'http' | 'websocket' | 'invalid-response'

export class MoonrakerError extends Error {
  kind: MoonrakerErrorKind
  status?: number

  constructor(kind: MoonrakerErrorKind, message: string, status?: number) {
    super(message)
    this.name = 'MoonrakerError'
    this.kind = kind
    this.status = status
  }
}

export class MoonrakerClient {
  private profile: ConnectionProfile
  private accessToken: string | null = null
  private socket: WebSocket | null = null
  private requestId = 1
  private pending = new Map<number, PendingRequest>()

  onNotification?: (message: NotificationMessage) => void
  onClose?: () => void

  constructor(profile: ConnectionProfile) {
    this.profile = profile
  }

  setProfile(profile: ConnectionProfile) {
    this.profile = profile
  }

  async getAccessInfo() {
    return this.httpGet<AccessInfo>('/access/info')
  }

  async login() {
    const payload = await this.httpPost<LoginResponse>('/access/login', {
      username: this.profile.username,
      password: this.profile.password,
      source: 'moonraker',
    })
    this.accessToken = payload.token
    return payload
  }

  async connectWebSocket() {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      return
    }

    const url = this.buildWebSocketUrl('/websocket')
    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(url)
      let settled = false

      socket.addEventListener('open', () => {
        this.socket = socket
        settled = true
        resolve()
      })

      socket.addEventListener('error', () => {
        if (!settled) {
          settled = true
          reject(new MoonrakerError('websocket', 'Unable to connect to Moonraker websocket'))
        }
      })

      socket.addEventListener('close', () => {
        this.socket = null
        this.rejectPending(new MoonrakerError('websocket', 'Moonraker websocket closed'))
        this.onClose?.()
      })

      socket.addEventListener('message', (event) => {
        this.handleSocketMessage(event.data)
      })
    })

    await this.call('server.connection.identify', {
      client_name: 'Skipper',
      version: '0.1.0',
      type: 'web',
      url: 'https://github.com/cobaltcore/skipper',
      access_token: this.accessToken ?? undefined,
      api_key: this.profile.authMode === 'apiKey' ? this.profile.apiKey : undefined,
    })
  }

  async getServerInfo() {
    return this.call<ServerInfo>('server.info')
  }

  async getPrinterInfo() {
    return this.httpGet<PrinterInfo>('/printer/info')
  }

  async listObjects() {
    const result = await this.httpGet<{ objects: string[] }>('/printer/objects/list')
    return result.objects
  }

  async subscribeToObjects(objects: Record<string, string[] | null>) {
    return this.call<ObjectQueryResult>('printer.objects.subscribe', { objects })
  }

  async queryObjects(objects: Record<string, string[] | null>) {
    return this.httpPost<ObjectQueryResult>('/printer/objects/query', { objects })
  }

  async getTemperatureStore() {
    return this.httpGet<MoonrakerTemperatureStore>(
      '/server/temperature_store?include_monitors=false',
    )
  }

  async getMetadata(filename: string) {
    return this.httpGet<PrintMetadata>(
      `/server/files/metadata?filename=${encodeURIComponent(filename)}`,
    )
  }

  async getDirectory(path: string, extended = true) {
    return this.httpGet<MoonrakerDirectoryResult>(
      `/server/files/directory?path=${encodeURIComponent(path)}&extended=${extended}`,
    )
  }

  async getJobQueueStatus() {
    return this.httpGet<JobQueueStatus>('/server/job_queue/status')
  }

  async enqueueJobs(filenames: string[], reset = false) {
    return this.httpPost<JobQueueStatus>('/server/job_queue/job', { filenames, reset })
  }

  async jumpQueuedJob(jobId: string) {
    return this.httpPost<JobQueueStatus>(
      `/server/job_queue/jump?job_id=${encodeURIComponent(jobId)}`,
      {},
    )
  }

  async startJobQueue() {
    return this.httpPost<JobQueueStatus>('/server/job_queue/start', {})
  }

  async pauseJobQueue() {
    return this.httpPost<JobQueueStatus>('/server/job_queue/pause', {})
  }

  async removeQueuedJobs(jobIds: string[] = [], all = false) {
    const searchParams = new URLSearchParams()

    if (all) {
      searchParams.set('all', 'true')
    } else if (jobIds.length > 0) {
      searchParams.set('job_ids', jobIds.join(','))
    }

    const query = searchParams.toString()
    return this.httpDelete<JobQueueStatus>(`/server/job_queue/job${query ? `?${query}` : ''}`)
  }

  async pausePrint() {
    return this.httpPost<string>('/printer/print/pause', {})
  }

  async resumePrint() {
    return this.httpPost<string>('/printer/print/resume', {})
  }

  async cancelPrint() {
    return this.httpPost<string>('/printer/print/cancel', {})
  }

  async emergencyStop() {
    return this.httpPost<string>('/printer/emergency_stop', {})
  }

  async firmwareRestart() {
    return this.httpPost<string>('/printer/firmware_restart', {})
  }

  async deleteFile(root: MoonrakerFileRoot, path: string) {
    return this.httpDelete<MoonrakerFileActionResult>(
      `/server/files/${encodeURIComponent(root)}/${encodePathSegments(path)}`,
    )
  }

  async downloadFile(root: MoonrakerFileRoot, path: string) {
    return this.httpGetBlob(`/server/files/${encodeURIComponent(root)}/${encodePathSegments(path)}`)
  }

  async runGcodeScript(script: string) {
    return this.httpPost<string>('/printer/gcode/script', { script })
  }

  async shutdownMachine() {
    return this.httpPost<string>('/machine/shutdown', {})
  }

  disconnect() {
    this.socket?.close()
    this.socket = null
    this.rejectPending(new Error('Moonraker connection closed'))
  }

  private async call<T>(method: string, params?: Record<string, unknown>) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      throw new Error('Moonraker websocket is not connected')
    }

    const id = this.requestId++
    const request: JsonRpcRequest = {
      jsonrpc: '2.0',
      method,
      id,
    }

    if (params && Object.keys(params).length > 0) {
      request.params = params
    }

    const response = await new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      })
      this.socket?.send(JSON.stringify(request))
    })

    return response
  }

  private async httpGet<T>(path: string) {
    let response: Response
    try {
      response = await fetch(this.buildHttpUrl(path), {
        headers: this.buildHeaders(),
      })
    } catch {
      throw new MoonrakerError(
        'cors-or-network',
        'Skipper could not reach Moonraker from this browser origin.',
      )
    }

    return this.unwrapHttpResult<T>(response)
  }

  private async httpPost<T>(path: string, body: Record<string, unknown>) {
    let response: Response
    try {
      response = await fetch(this.buildHttpUrl(path), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...this.buildHeaders(),
        },
        body: JSON.stringify(body),
      })
    } catch {
      throw new MoonrakerError(
        'cors-or-network',
        'Skipper could not reach Moonraker from this browser origin.',
      )
    }

    return this.unwrapHttpResult<T>(response)
  }

  private async httpDelete<T>(path: string) {
    let response: Response
    try {
      response = await fetch(this.buildHttpUrl(path), {
        method: 'DELETE',
        headers: this.buildHeaders(),
      })
    } catch {
      throw new MoonrakerError(
        'cors-or-network',
        'Skipper could not reach Moonraker from this browser origin.',
      )
    }

    return this.unwrapHttpResult<T>(response)
  }

  private async httpGetBlob(path: string) {
    let response: Response
    try {
      response = await fetch(this.buildHttpUrl(path), {
        headers: this.buildHeaders(),
      })
    } catch {
      throw new MoonrakerError(
        'cors-or-network',
        'Skipper could not reach Moonraker from this browser origin.',
      )
    }

    if (!response.ok) {
      const payload = (await safeParseJson(response)) as { error?: { message?: string } } | null
      throw new MoonrakerError(
        'http',
        payload?.error?.message ?? `Moonraker request failed with ${response.status}`,
        response.status,
      )
    }

    return response.blob()
  }

  private buildHeaders() {
    const headers: Record<string, string> = {}

    if (this.profile.authMode === 'apiKey' && this.profile.apiKey) {
      headers['X-Api-Key'] = this.profile.apiKey
    }

    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`
    }

    return headers
  }

  private async unwrapHttpResult<T>(response: Response) {
    let payload: { result?: T; error?: { message?: string } }
    try {
      payload = (await response.json()) as { result?: T; error?: { message?: string } }
    } catch {
      throw new MoonrakerError(
        'invalid-response',
        'Moonraker returned an invalid JSON response',
        response.status,
      )
    }

    if (!response.ok) {
      throw new MoonrakerError(
        'http',
        payload.error?.message ?? `Moonraker request failed with ${response.status}`,
        response.status,
      )
    }

    if (!('result' in payload)) {
      throw new MoonrakerError(
        'invalid-response',
        'Moonraker response did not include a result payload',
        response.status,
      )
    }

    return payload.result as T
  }

  private handleSocketMessage(rawData: string) {
    const message = JSON.parse(rawData) as
      | JsonRpcSuccess<unknown>
      | JsonRpcError
      | NotificationMessage

    if ('id' in message && message.id !== undefined) {
      if (typeof message.id !== 'number') {
        return
      }

      const pending = this.pending.get(message.id)
      if (!pending) {
        return
      }

      this.pending.delete(message.id)

      if ('error' in message) {
        pending.reject(new Error(message.error.message))
        return
      }

      pending.resolve(message.result)
      return
    }

    if ('method' in message) {
      this.onNotification?.(message)
    }
  }

  private rejectPending(reason: Error) {
    for (const pending of this.pending.values()) {
      pending.reject(reason)
    }
    this.pending.clear()
  }

  private buildHttpUrl(path: string) {
    const protocol = this.profile.useTls ? 'https' : 'http'
    return `${protocol}://${this.profile.host}:${this.profile.port}${path}`
  }

  private buildWebSocketUrl(path: string) {
    const protocol = this.profile.useTls ? 'wss' : 'ws'
    return `${protocol}://${this.profile.host}:${this.profile.port}${path}`
  }
}

async function safeParseJson(response: Response) {
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) {
    return null
  }

  try {
    return await response.json()
  } catch {
    return null
  }
}

function encodePathSegments(path: string) {
  return path
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}
