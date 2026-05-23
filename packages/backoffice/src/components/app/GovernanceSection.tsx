import { AgentMd } from './AgentMd.tsx'
import { AlfredReports } from './AlfredReports.tsx'
import { Proposals } from './Proposals.tsx'
import { WorkingMethodEdits } from './WorkingMethodEdits.tsx'

export function GovernanceSection() {
  return (
    <>
      <AlfredReports />
      <Proposals />
      <WorkingMethodEdits />
      <AgentMd />
    </>
  )
}
