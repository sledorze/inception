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
          <Route element={<Dashboard />} path={paths.dashboard} />
          <Route element={<ObservabilitySection />} path={paths.observability} />
          <Route element={<ObservabilitySection />} path={paths.sessionDetail} />
          <Route element={<GovernanceSection />} path={paths.governance} />
          <Route element={<GovernanceSection />} path={paths.proposalDetail} />
          <Route element={<DevToolsSection />} path={paths.devtools} />
          <Route element={<DevToolsSection />} path={paths.devtoolsTab} />
          <Route element={<ConfigSection />} path={paths.config} />
          <Route element={<Workflows />} path={paths.workflows} />
          <Route element={<WorkflowRunsIndex />} path={paths.workflowRunsIndex} />
          <Route element={<WorkflowRunDetail />} path={paths.workflowRunDetail} />
          <Route element={<PainTagsPage />} path={paths.painTags} />
          <Route element={<DocsSection />} path={paths.docs} />
          <Route element={<Navigate replace to={paths.observability} />} path="*" />
        </Routes>
      </AppShell>
    </BrowserRouter>
  )
}
