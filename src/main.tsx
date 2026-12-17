import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './app/App'
import { ToastViewport } from './components/ui'
import { applyTheme, savedTheme } from './components/ThemeToggle'
import { getSession } from './services/auth'
import './styles/base.css'
import './styles/theme.css'
import './styles/workspace-design.css'

const onAuthenticationPage = /^\/(login|forgot-password|reset-password)\/?$/i.test(location.pathname)
applyTheme(!onAuthenticationPage && getSession() ? savedTheme() : 'light')
createRoot(document.getElementById('root')!).render(<BrowserRouter><App/><ToastViewport/></BrowserRouter>)
