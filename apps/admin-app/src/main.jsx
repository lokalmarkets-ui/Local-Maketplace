import React from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { router } from './app/router.jsx';
import { AdminStateProvider } from './context/AdminStateContext.jsx';
import './styles/index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AdminStateProvider>
      <RouterProvider router={router} />
    </AdminStateProvider>
  </React.StrictMode>,
);
