import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relative asset paths work at both the custom domain and username.github.io/Centi/.
export default defineConfig({ base: './', plugins: [react()] })
