import type { ComponentType } from "react";
import { Banknote, Boxes, Calculator, Landmark, Newspaper, Package, Palette, Settings, ShieldCheck, ShoppingCart, Tag, Type, Users } from "lucide-react";

export type SidebarNavItem = {
  label: string;
  to: string;
  icon: ComponentType<{ className?: string }>;
  prefixes: string[];
  children?: SidebarNavItem[];
  requiresSuperAdmin?: boolean;
  /** Shows the "N chờ duyệt" badge for pending pricing config versions. */
  showsPricingPendingBadge?: boolean;
};

export const primarySidebarItems: SidebarNavItem[] = [
  {
    label: "Orders",
    to: "/orders",
    icon: ShoppingCart,
    prefixes: ["/orders", "/unmatched-transfers"],
    children: [
      {
        label: "Unmatched transfers",
        to: "/unmatched-transfers",
        icon: Banknote,
        prefixes: ["/unmatched-transfers"],
      },
    ],
  },
  {
    label: "Products",
    to: "/products",
    icon: Package,
    prefixes: ["/products", "/collections", "/categories"],
    children: [
      {
        label: "Collections",
        to: "/collections",
        icon: Tag,
        prefixes: ["/collections"],
      },
      {
        label: "Categories",
        to: "/categories",
        icon: Boxes,
        prefixes: ["/categories"],
      },
    ],
  },
  {
    label: "News",
    to: "/articles",
    icon: Newspaper,
    prefixes: ["/articles"],
  },
];

export const operationsSidebarItems: SidebarNavItem[] = [
  {
    label: "Customization",
    to: "/customization/clipart",
    icon: Palette,
    prefixes: ["/customization"],
    children: [
      {
        label: "Clipart",
        to: "/customization/clipart",
        icon: Palette,
        prefixes: ["/customization/clipart"],
      },
      {
        label: "Colors",
        to: "/customization/colors",
        icon: Palette,
        prefixes: ["/customization/colors"],
      },
      {
        label: "Fonts",
        to: "/customization/fonts",
        icon: Type,
        prefixes: ["/customization/fonts"],
      },
    ],
  },
  {
    label: "Team",
    to: "/team",
    icon: Users,
    prefixes: ["/team"],
    requiresSuperAdmin: true,
  },
];

export const bottomSidebarItems: SidebarNavItem[] = [
  {
    label: "Settings",
    to: "/settings",
    icon: Settings,
    prefixes: ["/settings"],
    showsPricingPendingBadge: true,
    children: [
      {
        label: "Security",
        to: "/settings/security",
        icon: ShieldCheck,
        prefixes: ["/settings/security"],
      },
      {
        label: "Payments",
        to: "/settings/payments",
        icon: Landmark,
        prefixes: ["/settings/payments"],
      },
      {
        label: "Bảng giá & phân vùng",
        to: "/settings/pricing",
        icon: Calculator,
        prefixes: ["/settings/pricing"],
        showsPricingPendingBadge: true,
      },
    ],
  },
];

export const shellSections = [
  { label: "Orders", prefixes: ["/orders", "/unmatched-transfers"] },
  { label: "Products", prefixes: ["/products", "/collections", "/categories"] },
  { label: "News", prefixes: ["/articles"] },
  { label: "Customization", prefixes: ["/customization"] },
  { label: "Team", prefixes: ["/team"] },
  { label: "Settings", prefixes: ["/settings"] },
];
