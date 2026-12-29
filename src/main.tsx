import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/noto-sans-thai'
import 'katex/dist/katex.min.css'
import './style.css'
import { App } from './App'
createRoot(document.getElementById('root')!).render(<App />)
