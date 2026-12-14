import React from 'react';
import { createRoot } from 'react-dom/client';
// Ablaj is the brand typeface for Arabic and English (src/fonts.css).
import './fonts.css';
import './glass.css';
import './styles.css';
import App from './App';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
