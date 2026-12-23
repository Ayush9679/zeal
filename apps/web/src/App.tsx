import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const queryClient = new QueryClient();

const pages = [
  ['/', 'Home'],
  ['/events', 'Events'],
  ['/events/:slug', 'Event details'],
  ['/register', 'Registration'],
  ['/payment', 'Payment'],
  ['/application-submitted', 'Application submitted'],
  ['/application-status', 'Application status'],
  ['/admin/login', 'Admin login'],
  ['/admin', 'Admin dashboard'],
  ['/admin/events', 'Admin events'],
  ['/admin/registrations', 'Admin registrations'],
  ['/admin/payment-reviews', 'Payment reviews'],
  ['/admin/departments', 'Departments'],
  ['/admin/settings', 'Settings'],
] as const;

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          {pages.map(([path, name]) => (
            <Route
              key={path}
              path={path}
              element={
                <main>
                  <h1>{name}</h1>
                  <p>ZEAL 20.0 portal setup is ready.</p>
                </main>
              }
            />
          ))}
          <Route
            path="*"
            element={
              <main>
                <h1>Page not found</h1>
              </main>
            }
          />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
