import { Navigate } from 'react-router-dom';
import { AdminRouteGuard } from '../components/common/AdminRouteGuard.jsx';
import { AdminLayout } from '../layouts/AdminLayout.jsx';
import { AdminLoginPage } from '../pages/AdminLoginPage.jsx';
import { AdminScreenPage } from '../pages/AdminScreenPage.jsx';
import { ADMIN_SCREENS } from './adminScreens.js';

const routeScreens = ADMIN_SCREENS.filter((screen) => screen.route !== 'documents/:documentId' && screen.route !== 'bookings/:bookingId');

export function AppRoutes() {
  return [
    { path: '/login', element: <AdminLoginPage /> },
    { path: '/', element: <Navigate to="/admin/dashboard" replace /> },
    {
      path: '/admin',
      element: <AdminRouteGuard><AdminLayout /></AdminRouteGuard>,
      children: [
        { index: true, element: <Navigate to="/admin/dashboard" replace /> },
        ...routeScreens.map((screen) => ({
          path: screen.route,
          element: <AdminRouteGuard permission={screen.permission}><AdminScreenPage screen={screen} /></AdminRouteGuard>,
        })),
        {
          path: 'documents/:documentId',
          element: <AdminRouteGuard permission="workers:verify"><AdminScreenPage screen={ADMIN_SCREENS.find((screen) => screen.number === '06')} /></AdminRouteGuard>,
        },
        {
          path: 'bookings/:bookingId',
          element: <AdminRouteGuard permission="bookings:manage"><AdminScreenPage screen={ADMIN_SCREENS.find((screen) => screen.number === '12')} /></AdminRouteGuard>,
        },
        { path: '*', element: <Navigate to="/admin/dashboard" replace /> },
      ],
    },
  ];
}
