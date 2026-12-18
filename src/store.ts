import type { Room } from './model.js'

export type Channel = { name: string; role: string; custom: string }
export type Settings = {
  x32: { ip: string }
  usb: { device: string; left: number; right: number }
  mic: { device: string }
  channels: Channel[]
}
export type SoundAxes = {
  tone: string
  space: string
  balance: string
  dynamics: string
}
export type PathSoundGoal = {
  style: string
  axes: SoundAxes
  symptoms: string[]
  memo: string
}
export type SoundGoal = {
  hall: PathSoundGoal
  online: PathSoundGoal
}
export type RoomEntry = { id: string; room: Room }
export type ProfileEntry = {
  id: string
  name: string
  roomId: string | null
  settings: Settings
  soundGoal?: SoundGoal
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

let session = 0
export function setSession(generation: number) {
  session = generation
}
export const validId = (id: string) => /^[A-Za-z0-9-]+$/.test(id)
export const newId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

async function api(
  method: 'GET' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<StoreData> {
  const generation = session
  if (!generation) throw new StoreError(401, '인증 필요')
  let res: Response
  try {
    res = await fetch(path, {
      method,
      signal,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch (err) {
    if (signal?.aborted) throw err
    throw new StoreError(0, '연동 프로그램 연결 실패')
  }
  if (generation !== session) throw new StoreError(0, '인증이 변경되었습니다.')
  if (res.status === 401) throw new StoreError(401, '인증 필요')
  let parsed: unknown = null
  try {
    parsed = await res.json()
  } catch {
    parsed = null
  }
  if (generation !== session) throw new StoreError(0, '인증이 변경되었습니다.')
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

export const fetchStore = (signal?: AbortSignal) => api('GET', '/api/store', undefined, signal)
export async function renameEntry(collection: 'rooms' | 'profiles', id: string, name: string) {
  try {
    return await api('PUT', '/api/store/' + collection + '/' + encodeURIComponent(id) + '/name', { name })
  } catch (error) {
    // 구버전 연동 프로그램은 /name까지 식별자로 검사한다.
    const target = collection === 'rooms' ? '공간' : '예배 프로필'
    if (validId(id) && error instanceof StoreError && error.status === 400 &&
        error.message === target + ' 식별자가 올바르지 않습니다.') {
      throw new StoreError(400, '이름 변경을 지원하지 않는 버전입니다. 편집 내용을 저장한 뒤 방송 PC에서 프로그램을 종료하고 예배음향 시작을 다시 실행하세요.')
    }
    throw error
  }
}
export const putRoom = (id: string, room: Room, select = true) =>
  api('PUT', '/api/store/rooms/' + encodeURIComponent(id), { room, select })
export const deleteRoom = (id: string) =>
  api('DELETE', '/api/store/rooms/' + encodeURIComponent(id))
export const putProfile = (
  id: string,
  payload: {
    name: string
    roomId: string | null
    settings: Settings
    soundGoal: SoundGoal
    select?: boolean
  },
) => api('PUT', '/api/store/profiles/' + encodeURIComponent(id), payload)
export const deleteProfile = (id: string) =>
  api('DELETE', '/api/store/profiles/' + encodeURIComponent(id))
export const putState = (state: Partial<StoreState>) => api('PUT', '/api/store/state', state)
