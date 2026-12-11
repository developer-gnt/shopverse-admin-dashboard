/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AdminLayout } from './components/AdminLayout';
import { AuthGate } from './components/AuthGate';
import { ToastContainer } from './components/ToastContainer';
import { AbandonedCartsPage } from './pages/AbandonedCartsPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { ComplaintsPage } from './pages/ComplaintsPage';
import { CustomersPage } from './pages/CustomersPage';
import { DashboardPage } from './pages/DashboardPage';
import { InventoryPage } from './pages/InventoryPage';
import { OrderDetailPage } from './pages/OrderDetailPage';
import { OrdersPage } from './pages/OrdersPage';
import { ProductsPage } from './pages/ProductsPage';
import { ProductVariantsPage } from './pages/ProductVariantsPage';
import { PromotionsPage } from './pages/PromotionsPage';
import { ReportsPage } from './pages/ReportsPage';
import { ReturnsPage } from './pages/ReturnsPage';
import { ReviewsPage } from './pages/ReviewsPage';
import { SettingsPage } from './pages/SettingsPage';
import { ShippingPage } from './pages/ShippingPage';
import { StockHistoryPage } from './pages/StockHistoryPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { UiStressPage } from './pages/UiStressPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      refetchOnWindowFocus: false,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          {import.meta.env.DEV && <Route path="/dev/ui-stress" element={<UiStressPage />} />}
          <Route
            path="/admin"
            element={
              <AuthGate>
                <AdminLayout />
              </AuthGate>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="orders" element={<OrdersPage />} />
            <Route path="orders/supplier" element={<Navigate to="/admin/suppliers" replace />} />
            <Route path="orders/:id" element={<OrderDetailPage />} />
            <Route path="products" element={<ProductsPage />} />
            <Route path="products/variants" element={<ProductVariantsPage />} />
            <Route path="categories" element={<CategoriesPage />} />
            <Route path="inventory" element={<InventoryPage />} />
            <Route path="inventory/history" element={<StockHistoryPage />} />
            <Route path="customers" element={<CustomersPage />} />
            <Route path="abandoned-carts" element={<AbandonedCartsPage />} />
            <Route path="promotions" element={<PromotionsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="reviews" element={<ReviewsPage />} />
            <Route path="returns" element={<ReturnsPage />} />
            <Route path="complaints" element={<ComplaintsPage />} />
            <Route path="suppliers" element={<SuppliersPage />} />
            <Route path="shipping" element={<ShippingPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
        <ToastContainer />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
