import { Tab, TabList, TabPanel, Tabs } from '@app/design-system/tabs'
import { Metrics } from './Metrics.tsx'
import { PainBoard } from './PainBoard.tsx'
import { Sessions } from './Sessions.tsx'
import { WorkBoard } from './WorkBoard.tsx'

export function ObservabilitySection() {
  return (
    <Tabs defaultValue="overview">
      <TabList>
        <Tab value="overview">Overview</Tab>
        <Tab value="pain">PAIN</Tab>
        <Tab value="work">Work</Tab>
        <Tab value="sessions">Sessions</Tab>
      </TabList>
      <TabPanel value="overview">
        <Metrics />
      </TabPanel>
      <TabPanel value="pain">
        <PainBoard />
      </TabPanel>
      <TabPanel value="work">
        <WorkBoard />
      </TabPanel>
      <TabPanel value="sessions">
        <Sessions />
      </TabPanel>
    </Tabs>
  )
}
