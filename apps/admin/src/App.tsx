import { Toaster, TooltipProvider } from "@medusajs/ui";
import { Navigate, createBrowserRouter, RouterProvider, Outlet, useLocation } from "react-router";
import { AuthScreenState } from "./components/ui/medusa/auth-screen-state";
import { AdminShell } from "./components/layout/admin-shell";
import { AuthProvider, useAuth } from "./hooks/use-auth";
import { CatalogProvider } from "./hooks/use-catalog";
import { BreadcrumbProvider } from "./hooks/use-breadcrumbs";
import { LoginPage } from "./pages/login";
import { OnboardingPage } from "./pages/onboarding";
import { TeamPage } from "./pages/team";
import { SecurityPage } from "./pages/security";
import { PaymentSettingsPage } from "./pages/payment-settings";
import { PricingConfigPage } from "./pages/pricing-config";
import { SuperAdminRecoveryPage } from "./pages/super-admin-recovery";
import { OrdersListPage } from "./pages/orders-list";
import { UnmatchedTransfersPage } from "./pages/unmatched-transfers";
import { OrderDetailPage } from "./pages/order-detail";
import { ProductsListPage } from "./pages/products-list";
import { ProductsTrashPage } from "./pages/products-trash";
import { CreateProductPage } from "./pages/create-product";
import { ProductDetailPage } from "./pages/product-detail";
import { ProductCustomizationEditor } from "./pages/product-customization-editor";
import { CollectionsListPage } from "./pages/collections/index";
import { CollectionDetailPage } from "./pages/collections/detail";
import { CategoriesListPage } from "./pages/categories/index";
import { CategoryDetailPage } from "./pages/categories/detail";
import { PlaceholderIndexPage } from "./pages/placeholder-index";
import { BrandColorsPage } from "./pages/brand-colors";
import { BrandFontsPage } from "./pages/brand-fonts";
import { ClipartPage } from "./pages/clipart";
import { ClipartDetailPage } from "./pages/clipart-detail";
import { ArticlesListPage } from "./pages/articles-list";
import { ArticleEditorPage } from "./pages/article-editor";

function ProtectedRoute() {
  const auth = useAuth();
  const location = useLocation();

  if (auth.isLoading) {
    return <AuthScreenState title="Loading session" description="Checking your admin access." />;
  }

  if (!auth.isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <Outlet />;
}

const router = createBrowserRouter([
  { path: "/login", Component: LoginPage },
  { path: "/onboarding", Component: OnboardingPage },
  {
    Component: ProtectedRoute,
    children: [
      {
        Component: AdminShell,
        children: [
          { index: true, Component: () => <Navigate to="/orders" replace /> },
          { path: "orders", Component: OrdersListPage },
          { path: "orders/:orderNumber", Component: OrderDetailPage },
          { path: "unmatched-transfers", Component: UnmatchedTransfersPage },
          { path: "products", Component: ProductsListPage },
          { path: "products/trash", Component: ProductsTrashPage },
          { path: "products/new", Component: CreateProductPage },
          { path: "products/:productId", Component: ProductDetailPage },
          { path: "products/:productId/customization", Component: ProductCustomizationEditor },
          { path: "collections", Component: CollectionsListPage },
          { path: "collections/:id", Component: CollectionDetailPage },
          { path: "categories", Component: CategoriesListPage },
          { path: "categories/:id", Component: CategoryDetailPage },
          {
            path: "customers",
            Component: () => (
              <PlaceholderIndexPage
                eyebrow="Customers"
                title="Customers"
                description="Review customer history, account status, and segments after the admin shell expands beyond operator-only flows."
              />
            ),
          },
          {
            path: "promotions",
            Component: () => (
              <PlaceholderIndexPage
                eyebrow="Promotions"
                title="Promotions"
                description="Manage discounts and campaign rules here once pricing logic is connected to live backend contracts."
              />
            ),
          },
          {
            path: "price-lists",
            Component: () => (
              <PlaceholderIndexPage
                eyebrow="Pricing"
                title="Price Lists"
                description="Configure channel-specific or customer-specific pricing here in a future merchandising iteration."
              />
            ),
          },
          { path: "team", Component: TeamPage },
          { path: "settings", Component: () => <Navigate to="/settings/security" replace /> },
          { path: "settings/security", Component: SecurityPage },
          { path: "settings/payments", Component: PaymentSettingsPage },
          { path: "settings/pricing", Component: PricingConfigPage },
          { path: "super-admin/recovery", Component: SuperAdminRecoveryPage },
          { path: "customization/clipart", Component: ClipartPage },
          { path: "customization/clipart/:categoryId", Component: ClipartDetailPage },
          { path: "articles", Component: ArticlesListPage },
          { path: "articles/new", Component: ArticleEditorPage },
          { path: "articles/:id", Component: ArticleEditorPage },
          { path: "customization/colors", Component: BrandColorsPage },
          { path: "customization/fonts", Component: BrandFontsPage },
          { path: "customization/brand-assets", Component: () => <Navigate to="/customization/colors" replace /> },
        ],
      },
    ],
  },
  { path: "*", Component: () => <Navigate to="/orders" replace /> },
], {
  basename: import.meta.env.BASE_URL
});

function App() {
  return (
    <AuthProvider>
      <CatalogProvider>
        <BreadcrumbProvider>
          <TooltipProvider>
            <RouterProvider router={router} />
            <Toaster />
          </TooltipProvider>
        </BreadcrumbProvider>
      </CatalogProvider>
    </AuthProvider>
  );
}

export default App;
