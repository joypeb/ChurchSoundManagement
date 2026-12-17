import type { Room } from './model.js'

export type Channel = { name: string; role: string; custom: string }
export type Settings = {
  x32: { ip: string }
  usb: { device: string; left: number; right: number }
  mic: { device: string }
  channels: Channel[]
}
export type RoomEntry = { id: string; room: Room }
export type ProfileEntry = {
  id: string
  name: string
  roomId: string | null
  settings: Settings
}
export type StoreState = { lastRoomId: string | null; lastProfileId: string | null }
export type StoreData = {
  rooms: Record<string, RoomEntry>
  profiles: Record<string, ProfileEntry>
  state: StoreState
}

export class StoreError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const validToken = (token: string) => /^[A-Za-z0-9_-]+$/.test(token)
export const validId = (id: string) => /^[A-Za-z0-9-]+$/.test(id)
export const newId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

async function api(
  method: 'GET' | 'PUT' | 'DELETE',
  path: string,
  token: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<StoreData> {
  if (!validToken(token)) throw new StoreError(401, '인증 필요')
  let res: Response
  try {
    res = await fetch(path, {
      method,
      signal,
      headers: {
        Authorization: 'Bearer ' + token,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch (err) {
    if (signal?.aborted) throw err
    throw new StoreError(0, '연동 프로그램 연결 실패')
  }
  if (res.status === 401) throw new StoreError(401, '인증 필요')
  let parsed: unknown = null
  try {
    parsed = await res.json()
  } catch {
    parsed = null
  }
  if (!res.ok) {
    const msg =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof parsed.error === 'string'
        ? parsed.error
        : `요청 실패 (${res.status})`
    throw new StoreError(res.status, msg)
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !('rooms' in parsed) ||
    !('profiles' in parsed) ||
    !('state' in parsed)
  ) {
    throw new StoreError(500, '내부 저장소 응답 형식이 올바르지 않습니다.')
  }
  return parsed as StoreData
}

export const fetchStore = (token: string, signal?: AbortSignal) => api('GET', '/api/store', token, undefined, signal)
export const putRoom = (token: string, id: string, room: Room, select = true) =>
  api('PUT', '/api/store/rooms/' + encodeURIComponent(id), token, { room, select })
export const deleteRoom = (token: string, id: string) =>
  api('DELETE', '/api/store/rooms/' + encodeURIComponent(id), token)
export const putProfile = (
  token: string,
  id: string,
  payload: { name: string; roomId: string | null; settings: Settings; select?: boolean },
) => api('PUT', '/api/store/profiles/' + encodeURIComponent(id), token, payload)
export const deleteProfile = (token: string, id: string) =>
  api('DELETE', '/api/store/profiles/' + encodeURIComponent(id), token)
export const putState = (token: string, state: Partial<StoreState>) => api('PUT', '/api/store/state', token, state)
