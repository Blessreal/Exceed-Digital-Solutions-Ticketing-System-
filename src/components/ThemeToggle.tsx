import { useState } from 'react'
import { Moon, Sun } from 'lucide-react'

type Theme = 'light' | 'dark'
const themeKey = 'exceed.theme'

export function savedTheme(): Theme {
  return localStorage.getItem(themeKey) === 'dark' ? 'dark' : 'light'
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
}

export function ThemeToggle() {
  const [theme, setTheme] = useState(savedTheme)
  const ThemeIcon = theme === 'light' ? Moon : Sun
  const label = theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'
  return <button className="button secondary icon-button theme-toggle" aria-label={label} title={label} onClick={() => {
    const next = theme === 'light' ? 'dark' : 'light'
    localStorage.setItem(themeKey, next)
    applyTheme(next)
    setTheme(next)
  }}><ThemeIcon size={18}/></button>
}
