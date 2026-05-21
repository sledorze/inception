import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import { TooltipProvider } from '@app/design-system/tooltip'
import '@fontsource-variable/inter'
import './index.css'
import { App } from './App.tsx'

const root = document.querySelector<HTMLElement>('#root')
if (root) {
  ReactDOM.createRoot(root).render(
    <StrictMode>
      <TooltipProvider delayDuration={3000} disableHoverableContent={false}>
        <App />
      </TooltipProvider>
    </StrictMode>,
  )
}
