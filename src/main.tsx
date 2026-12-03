import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { startHeightReporter } from './lib/embed';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
startHeightReporter();
