// Um vite.config.ts de antes da 1.27: não diz ao framework qual é a pasta do projeto.
import { resolve } from 'path'
import { fluxstackVitePlugins } from '../../core/build/vite-plugins'

export default { root: resolve(import.meta.dirname, '../../app/client'), plugins: [fluxstackVitePlugins()] }
