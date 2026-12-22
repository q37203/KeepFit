import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

function privateFoodsMiddlewarePlugin(): Plugin {
  const privateFoodsPath = path.resolve(process.cwd(), 'private-data', 'foods.json')

  return {
    name: 'keepfit-private-foods-dev-middleware',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = req.url?.split('?')[0]
        if (pathname !== '/private-data/foods.json') {
          next()
          return
        }

        if (fs.existsSync(privateFoodsPath)) {
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-cache')
          fs.createReadStream(privateFoodsPath).pipe(res)
          return
        }

        res.statusCode = 404
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ error: 'private-data/foods.json not found' }))
      })
    },
  }
}

export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/KeepFit/' : '/',
  plugins: [
    vue(),
    privateFoodsMiddlewarePlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['pwa-icon.svg', 'pwa-192.png', 'pwa-512.png'],
      manifest: {
        name: 'KeepFit 健身助手',
        short_name: 'KeepFit',
        description: '个人离线健身饮食与训练助手',
        theme_color: '#10b981',
        background_color: '#f6f7fb',
        display: 'standalone',
        icons: [
          {
            src: 'pwa-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'pwa-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: 'pwa-icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,json}'],
        globIgnores: ['**/data/tutorial-images/**'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /\/data\/tutorial-images\/.*\.(?:webp|jpg|jpeg|png)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'keepfit-tutorial-images',
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
