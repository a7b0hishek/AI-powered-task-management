import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from '@/lib/api'

export interface WorkspaceUser { id: number; username: string; email: string; first_name: string; last_name: string; display_name: string; is_staff: boolean }
type AuthContextValue = { user: WorkspaceUser | null; loading: boolean; refresh: () => Promise<void>; login: (identifier: string, password: string, remember: boolean) => Promise<void>; register: (values: Record<string, string>) => Promise<void>; logout: () => Promise<void>; updateProfile: (values: Record<string, string>) => Promise<void> }
const AuthContext = createContext<AuthContextValue | null>(null)
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<WorkspaceUser | null>(null)
  const [loading, setLoading] = useState(true)
  const refresh = async () => { try { const { data } = await api.get<{ user: WorkspaceUser | null }>('/auth/me/'); setUser(data.user) } finally { setLoading(false) } }
  useEffect(() => { void refresh().catch(() => setLoading(false)) }, [])
  const value: AuthContextValue = {
    user, loading, refresh,
    login: async (identifier, password, remember) => { const { data } = await api.post<{ user: WorkspaceUser }>('/auth/login/', { identifier, password, remember_me: remember }); setUser(data.user) },
    register: async (values) => { const { data } = await api.post<{ user: WorkspaceUser }>('/auth/register/', values); setUser(data.user) },
    logout: async () => { await api.post('/auth/logout/'); setUser(null) },
    updateProfile: async (values) => { const { data } = await api.patch<{ user: WorkspaceUser }>('/auth/profile/', values); setUser(data.user) },
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
export function useAuth() { const value = useContext(AuthContext); if (!value) throw new Error('useAuth must be used inside AuthProvider'); return value }
