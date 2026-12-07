import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ConsoleProvider } from './console';
import './estilo.css';

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <ConsoleProvider>
      <App />
    </ConsoleProvider>
  </StrictMode>,
);
