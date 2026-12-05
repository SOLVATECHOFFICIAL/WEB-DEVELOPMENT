import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './index.css';
import App from './App';

if (typeof document !== 'undefined') {
  const preventGestureZoom = (event: Event) => {
    event.preventDefault();
  };
  document.addEventListener('gesturestart', preventGestureZoom, {
    passive: false,
  });
  document.addEventListener('gesturechange', preventGestureZoom, {
    passive: false,
  });
  document.addEventListener('gestureend', preventGestureZoom, {
    passive: false,
  });
  document.addEventListener(
    'touchstart',
    (event: TouchEvent) => {
      if (event.touches && event.touches.length > 1) {
        event.preventDefault();
      }
    },
    { passive: false }
  );
  document.addEventListener(
    'touchmove',
    (event: TouchEvent) => {
      if (event.touches && event.touches.length > 1) {
        event.preventDefault();
      }
    },
    { passive: false }
  );
  document.addEventListener(
    'wheel',
    (event: WheelEvent) => {
      if (event.ctrlKey) {
        event.preventDefault();
      }
    },
    { passive: false }
  );
}

if ('serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisterError() {
      // Non-fatal in restricted/iframe contexts
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
