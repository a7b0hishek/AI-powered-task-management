import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '@/lib/auth'

export function ProtectedRoute() { const { user, loading } = useAuth(); const location = useLocation(); if (loading) return <div className="auth-loading" role="status">Restoring your secure session…</div>; return user ? <Outlet/> : <Navigate to="/login" replace state={{ from: location }}/> }
export function GuestRoute() { const { user, loading } = useAuth(); if (loading) return <div className="auth-loading" role="status">Restoring your secure session…</div>; return user ? <Navigate to="/overview" replace/> : <Outlet/> }
