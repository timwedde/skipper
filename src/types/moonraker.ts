export type AuthMode = 'none' | 'password' | 'apiKey'

export interface ConnectionProfile {
  name: string
  host: string
  port: number
  useTls: boolean
  authMode: AuthMode
  username: string
  password: string
  apiKey: string
}

export interface RegisteredPrinter {
  id: string
  profile: ConnectionProfile
}

export interface AccessInfo {
  default_source: string
  available_sources: string[]
  login_required: boolean
  trusted: boolean
}

export interface LoginResponse {
  username: string
  token: string
  refresh_token: string
  source: string
  action: string
}

export interface ServerInfo {
  klippy_connected: boolean
  klippy_state: string
  moonraker_version: string
  api_version_string: string
  websocket_count: number
  warnings: string[]
}

export interface PrinterInfo {
  state: string
  state_message: string
  hostname: string
  software_version: string
  cpu_info: string
}

export interface MoonrakerTemperatureStore {
  [key: string]: {
    temperatures?: Array<number | null>
    targets?: number[]
    powers?: number[]
    speeds?: number[]
  }
}

export interface TemperatureSample {
  time: number
  value: number
}

export interface TemperatureObjectStatus {
  temperature?: number
  target?: number
  power?: number
  speed?: number | null
  can_extrude?: boolean
}

export type TemperatureSensorKind =
  | 'Hotend'
  | 'Bed'
  | 'Sensor'
  | 'Temperature fan'
  | 'Generic heater'

export interface TemperatureSensorOverview {
  key: string
  label: string
  kind: TemperatureSensorKind
  current?: number
  target?: number
  power?: number
  speed?: number | null
  series: TemperatureSample[]
  isControllable: boolean
}

export interface FanStatus {
  speed?: number
  rpm?: number | null
}

export interface PrintMetadataThumbnail {
  width: number
  height: number
  size: number
  relative_path: string
}

export interface PrintMetadata {
  filename?: string
  estimated_time?: number
  modified?: number
  object_height?: number
  layer_count?: number
  layer_height?: number
  first_layer_height?: number
  filament_total?: number
  filament_weight_total?: number
  slicer?: string
  slicer_version?: string
  thumbnails?: PrintMetadataThumbnail[]
}

export type MoonrakerFileRoot = 'gcodes' | 'config' | 'logs' | string

export interface MoonrakerDirectoryInfo {
  modified: number
  size: number
  permissions: string
  dirname: string
}

export interface MoonrakerFileInfo extends PrintMetadata {
  modified: number
  size: number
  permissions: string
  filename: string
}

export interface MoonrakerDirectoryResult {
  dirs: MoonrakerDirectoryInfo[]
  files: MoonrakerFileInfo[]
}

export interface MoonrakerFileActionItem {
  path: string
  root: MoonrakerFileRoot
  modified: number
  size: number
  permissions: string
}

export interface MoonrakerFileActionResult {
  item: MoonrakerFileActionItem
  action: string
}

export interface QueuedJob {
  filename: string
  job_id: string
  time_added: number
  time_in_queue: number
}

export type JobQueueState = 'ready' | 'loading' | 'starting' | 'paused' | string

export interface JobQueueStatus {
  queued_jobs: QueuedJob[]
  queue_state: JobQueueState
}

export type JobQueueNotificationAction =
  | 'state_changed'
  | 'jobs_added'
  | 'jobs_removed'
  | 'job_loaded'
  | string

export interface JobQueueNotification {
  action: JobQueueNotificationAction
  queue_state: JobQueueState
  updated_queue: QueuedJob[] | null
}

export interface PrinterObjectMap {
  webhooks?: {
    state?: string
    state_message?: string
  }
  print_stats?: {
    filename?: string
    total_duration?: number
    print_duration?: number
    filament_used?: number
    state?: string
    message?: string
    info?: {
      total_layer?: number | null
      current_layer?: number | null
    }
  }
  virtual_sdcard?: {
    file_path?: string | null
    progress?: number
    is_active?: boolean
    file_position?: number
    file_size?: number
  }
  display_status?: {
    message?: string
    progress?: number
  }
  gcode_move?: {
    gcode_position?: [number, number, number, number]
  }
  toolhead?: {
    position?: [number, number, number, number]
    axis_minimum?: [number, number, number, number]
    axis_maximum?: [number, number, number, number]
    homed_axes?: string
    extruder?: string
  }
  extruder?: TemperatureObjectStatus & {
    can_extrude?: boolean
  }
  heater_bed?: TemperatureObjectStatus
  fan?: {
    speed?: number
    rpm?: number | null
  }
  z_tilt?: {
    applied?: boolean
  }
  idle_timeout?: {
    state?: string
    printing_time?: number
  }
  [key: string]: unknown
}

export interface ObjectQueryResult {
  eventtime: number
  status: PrinterObjectMap
}

export interface NotificationMessage {
  method: string
  params?: unknown[]
}
