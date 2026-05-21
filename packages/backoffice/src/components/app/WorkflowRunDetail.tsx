import { useNavigate, useParams } from 'react-router'
import { Card } from '@app/design-system/card'
import { SessionDetail } from './SessionDetail.tsx'

export function WorkflowRunDetail() {
  const { runId } = useParams<{ runId: string }>()
  const navigate = useNavigate()

  if (runId === undefined) {
    return null
  }

  return (
    <Card className="p-6">
      <SessionDetail onBack={() => navigate('/workflows')} sessionId={runId} />
    </Card>
  )
}
