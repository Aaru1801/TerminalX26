import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { Home } from './components/Home';
import './styles.css';

// Two places: the home page (#/) and the dashboard (#/app).
const isApp = () => window.location.hash.startsWith('#/app');

function Root() {
  const [app, setApp] = useState(isApp);
  useEffect(() => {
    const onHash = () => {
      const next = isApp();
      setApp((was) => {
        if (was !== next) window.scrollTo(0, 0);
        return next;
      });
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('on-home', !app);
  }, [app]);
  return app ? <App /> : <Home />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
