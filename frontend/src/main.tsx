import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createRouter } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { AuthProvider } from '@/lib/auth'
import { AppStateProvider } from '@/lib/storage'
import { routeTree } from './routeTree.gen'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

const rawBase = import.meta.env.BASE_URL || '/'
const normalizedBase = rawBase === '/' ? '/' : rawBase.replace(/\/$/, '')

const router = createRouter({
  routeTree,
  basepath: normalizedBase,
  defaultPreload: 'intent',
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AppStateProvider>
          <RouterProvider router={router} />
        </AppStateProvider>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)
