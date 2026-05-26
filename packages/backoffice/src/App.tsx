import { useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { clearToken, getToken } from './api/auth.ts'
import { Login } from './components/app/Login.tsx'
import { AppShell } from './components/app/AppShell.tsx'
import { ObservabilitySection } from './components/app/ObservabilitySection.tsx'
import { GovernanceSection } from './components/app/GovernanceSection.tsx'
import { DevToolsSection } from './components/app/DevToolsSection.tsx'
import { ConfigSection } from './components/app/ConfigSection.tsx'
import { Workflows } from './components/app/Workflows.tsx'
import { WorkflowRunDetail } from './components/app/WorkflowRunDetail.tsx'
import { WorkflowRunsIndex } from './components/app/WorkflowRunsIndex.tsx'
import { Dashboard } from './components/app/Dashboard.tsx'
import { paths } from './routes.ts'
import { PainTagsPage } from './components/app/PainTagsPage.tsx'
import { DocsSection } from './components/app/DocsSection.tsx'

export function App() {
  const [authed, setAuthed] = useState(() => getToken() !== null)

  useEffect(() => {
    const onExpired = () => setAuthed(false)
    window.addEventListener('auth:expired', onExpired)
    return () => window.removeEventListener('auth:expired', onExpired)
  }, [])

  if (!authed) {
    return <Login onSuccess={() => setAuthed(true)} />
  }

  const handleLogout = () => {
    clearToken()
    setAuthed(false)
  }

  return (
    <BrowserRouter>
      <AppShell onLogout={handleLogout}>
        <Routes>
          <Route element={<Dashboard />} path="/" />
          <Route element={<ObservabilitySection />} path="/observability" />
          <Route element={<ObservabilitySection />} path="/observability/sessions/:sessionId" />
          <Route element={<GovernanceSection />} path="/governance" />
          <Route element={<GovernanceSection />} path="/governance/proposals/:contentHash" />
          <Route element={<DevToolsSection />} path="/devtools" />
          <Route element={<DevToolsSection />} path="/devtools/:tool" />
          <Route element={<ConfigSection />} path="/config" />
          <Route element={<Workflows />} path="/workflows" />
          <Route element={<WorkflowRunsIndex />} path={paths.workflowRunsIndex} />
          <Route element={<WorkflowRunDetail />} path={paths.workflowRunDetail} />
          <Route element={<PainTagsPage />} path="/pain/tags" />
          <Route element={<DocsSection />} path="/docs" />
          <Route element={<Navigate replace to="/observability" />} path="*" />
        </Routes>
      </AppShell>
    </BrowserRouter>
  )
}
