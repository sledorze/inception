import { AgentMd } from './AgentMd.tsx'
import { Proposals } from './Proposals.tsx'
import { WorkingMethodEdits } from './WorkingMethodEdits.tsx'

export function GovernanceSection() {
  return (
    <>
      <Proposals />
      <WorkingMethodEdits />
      <AgentMd />
    </>
  )
}
