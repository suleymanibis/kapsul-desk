import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';

const App = lazy(() => import('./App').then((m) => ({ default: m.App })));
const DesktopOverlayApp = lazy(() =>
  import('./components/DesktopOverlayApp').then((m) => ({ default: m.DesktopOverlayApp }))
);

const isOverlayRoute = window.location.hash === '#overlay';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}>
      {isOverlayRoute ? <DesktopOverlayApp /> : <App />}
    </Suspense>
  </StrictMode>
);
