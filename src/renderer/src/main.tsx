import { createRoot } from 'react-dom/client'
import '@fontsource-variable/sofia-sans'
import '@fontsource-variable/unbounded'
import './styles.css'
import { App } from './App'

createRoot(document.getElementById('root')!).render(<App />)
