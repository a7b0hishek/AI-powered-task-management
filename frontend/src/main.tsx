import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { LazyMotion, MotionConfig, domMax } from 'motion/react'
import { Toaster } from 'sonner'
import { AppShell } from '@/components/app-shell'
import { DashboardPage } from '@/pages/dashboard-page'
import { TaskDetailPage } from '@/pages/task-detail-page'
import { TaskFormPage } from '@/pages/task-form-page'
import { initializeCsrf } from '@/lib/api'
import { AuthProvider } from '@/lib/auth'
import { GuestRoute, ProtectedRoute } from '@/components/auth-guards'
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage } from '@/pages/auth-pages'
import { ProfilePage } from '@/pages/profile-page'
import '@/index.css'

void initializeCsrf().catch(() => undefined)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider>
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domMax}>
        <BrowserRouter basename="/app">
          <Routes>
            <Route element={<GuestRoute />}>
              <Route path="login" element={<LoginPage />} />
              <Route path="register" element={<RegisterPage />} />
              <Route path="forgot-password" element={<ForgotPasswordPage />} />
              <Route path="reset-password" element={<ResetPasswordPage />} />
            </Route>
            <Route element={<ProtectedRoute />}>
            <Route element={<AppShell />}>
              <Route element={<DashboardPage />}>
                <Route index element={<Navigate to="/overview" replace />} />
                <Route path="overview" element={null} />
                <Route path="tasks" element={null} />
                <Route path="board" element={null} />
                <Route path="activity" element={null} />
              </Route>
              <Route path="tasks/new" element={<TaskFormPage />} />
              <Route path="tasks/:taskNumber/edit" element={<TaskFormPage />} />
              <Route path="tasks/:taskNumber" element={<TaskDetailPage />} />
              <Route path="profile" element={<ProfilePage />} />
            </Route>
            </Route>
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Routes>
        </BrowserRouter>
      </LazyMotion>
      <Toaster position="bottom-right" richColors closeButton toastOptions={{ className: 'toast-surface' }} />
    </MotionConfig>
    </AuthProvider>
  </React.StrictMode>,
)
