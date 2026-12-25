import { type RouteConfig, index, route, layout } from "@react-router/dev/routes";

export default [
  layout("components/layout/storefront-layout.tsx", [
    index("routes/home.tsx"),
    route("products", "routes/products.tsx"),
    route("categories/:categoryHandle", "routes/categories.$categoryHandle.tsx"),
    route(
      "categories/:categoryHandle/products/:productHandle",
      "routes/categories.$categoryHandle.products.$productHandle.tsx",
    ),
    route("product/:handle", "routes/product.$handle.tsx"),
    route("contact", "routes/contact.tsx"),
    route("about", "routes/about.tsx"),
    route("news", "routes/news.tsx"),
    route("news/:slug", "routes/news.$slug.tsx"),
    route("cart", "routes/cart.tsx"),
    route("order-confirmation", "routes/order-confirmation.tsx"),
    route("order-lookup", "routes/order-lookup.tsx"),
    route("collections/:handle", "routes/collections.$handle.tsx"),
    route("sitemap-articles.xml", "routes/sitemap-articles.xml.ts"),
    route("chinh-sach-bao-mat", "routes/chinh-sach-bao-mat.tsx"),
    route("chinh-sach-doi-tra-hang", "routes/chinh-sach-doi-tra-hang.tsx"),
    route("huong-dan-dat-hang", "routes/huong-dan-dat-hang.tsx"),
    route("*", "routes/catchall.tsx"),
  ]),
  route("checkout", "routes/checkout.tsx"),
  route("api/locale", "routes/api.locale.ts"),
] satisfies RouteConfig;
