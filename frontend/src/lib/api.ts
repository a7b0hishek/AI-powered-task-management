import axios from 'axios'

export type RagStatus = 'green' | 'amber' | 'red'

export interface Task {
  task_number: number
  name: string
  description: string
  original_budget: string
  spent_budget: string
  starting_date: string
  deadline_date: string
  status: RagStatus
  recommendation: string
  risks: string[]
  recommended_actions: string[]
  budget_percent: number
  created_at: string
  updated_at: string
}

export interface TaskInput {
  name: string
  description: string
  original_budget: string
  spent_budget: string
  starting_date: string
  deadline_date: string
  recommendation: string
}

export interface Summary {
  total: number
  green: number
  amber: number
  red: number
  attention: number
  overdue: number
  budget: string
  spent: string
}

export interface HistoryEntry {
  id: number
  task_number: number
  task_name: string
  action: string
  changes: Record<string, unknown>
  created_at: string
}

export interface AssistantReply {
  reply: string
  action: string
  task_number?: number
}

export const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  headers: { Accept: 'application/json' },
})

function cookie(name: string) {
  return document.cookie.split('; ').find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) ?? ''
}

api.interceptors.request.use(async (config) => {
  if (config.method && !['get', 'head', 'options'].includes(config.method.toLowerCase())) {
    let token = cookie('csrftoken')
    if (!token) {
      await api.get('/csrf/')
      token = cookie('csrftoken')
    }
    if (token) config.headers.set('X-CSRFToken', decodeURIComponent(token))
  }
  return config
})

export async function initializeCsrf() {
  await api.get('/csrf/')
}

export async function listTasks(params?: Record<string, string>) {
  const { data } = await api.get<Task[]>('/tasks/', { params })
  return data
}

export async function getTask(taskNumber: string | number) {
  const { data } = await api.get<Task>(`/tasks/${taskNumber}/`)
  return data
}

export async function getSummary() {
  const { data } = await api.get<Summary>('/summary/')
  return data
}

export async function getHistory(taskNumber: string | number) {
  const { data } = await api.get<HistoryEntry[]>(`/tasks/${taskNumber}/history/`)
  return data
}

export async function getActivity() {
  const { data } = await api.get<HistoryEntry[]>('/activity/')
  return data
}

export async function generateRecommendation(taskNumber: number) {
  const { data } = await api.post<Task>(`/tasks/${taskNumber}/recommendation/`)
  return data
}

export async function sendAssistant(message: string, confirm = false) {
  const { data } = await api.post<AssistantReply>('/ai/assistant/', { message, confirm })
  return data
}

export function errorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as Record<string, unknown> | undefined
    if (typeof data?.detail === 'string') return data.detail
    if (typeof data?.error === 'string') return data.error
    if (data) {
      const first = Object.entries(data).find(([, value]) => Array.isArray(value) && value.length)
      if (first) return `${first[0].replaceAll('_', ' ')}: ${String((first[1] as unknown[])[0])}`
    }
    if (error.response?.status === 403) return 'Your session needs a fresh security token. Refresh the page and try again.'
    if (error.response?.status === 404) return 'That task could not be found.'
    if (!error.response) return 'Could not reach the task server. Check that Django is running.'
  }
  return 'Something went wrong. Please try again.'
}

export function assistantErrorMessage(error: unknown) {
  if (!axios.isAxiosError(error)) {
    return { message: 'The assistant could not complete that request. Please try again.', retryable: false }
  }
  const data = error.response?.data as Record<string, unknown> | undefined
  const code = typeof data?.code === 'string' ? data.code : ''
  const messages: Record<string, string> = {
    ai_configuration: 'AI Copilot needs backend configuration. Add GROQ_API_KEY to the project root .env file, then restart Django.',
    ai_credentials: 'Groq rejected the configured credentials. Check GROQ_API_KEY in the project root .env file and restart Django.',
    ai_rate_limited: 'The AI service is busy right now. Wait a moment, then retry.',
    ai_timeout: 'The AI service took too long to respond. Please retry in a moment.',
    ai_unavailable: 'The AI service is temporarily unavailable. Please retry shortly.',
    ai_invalid_response: 'The AI service could not prepare a valid response. Try again or rephrase your request.',
    ai_request_failed: 'The assistant could not complete that request. Check the request and try again.',
  }
  if (messages[code]) return { message: messages[code], retryable: data?.retryable === true }
  if (error.response?.status === 400 && typeof data?.error === 'string') {
    return { message: data.error, retryable: false }
  }
  if (error.response?.status === 403) {
    return { message: 'Your workspace security session expired. Refresh the page before trying again.', retryable: false }
  }
  if (!error.response) {
    return { message: 'Taskflow could not confirm the assistant request. Check Django and review recent tasks before sending it again.', retryable: false }
  }
  return { message: 'The assistant could not complete that request. Please try again.', retryable: false }
}
