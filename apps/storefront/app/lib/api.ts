import type { LocalizedTextValue } from "./translation";
import type { CustomizationFormValues, CustomizationTemplate } from "@trophy/customization";
import { fetchBackendWithLog, type BackendFetch } from "./observability";

const BACKEND_URL =
  (import.meta.env.VITE_BACKEND_URL as string | undefined)?.replace(/\/$/, "") ??
  "http://localhost:8787";

function backendUrl(path: string) {
  return `${BACKEND_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

export function backendAssetUrl(path: string | null | undefined) {
  if (!path) return "";
  if (/^https?:\/\//i.test(path)) return path;
  return backendUrl(path);
}

export function backendFontUrl(assetId: string) {
  return backendUrl(`/api/storefront/brand-assets/fonts/file/${encodeURIComponent(assetId)}`);
}

export function backendStaticFontUrl(fileName: string) {
  return backendUrl(`/fonts/${encodeURIComponent(fileName)}`);
}

import { renderPdfBufferToDataUrl } from "@trophy/customization-react/pdf-preview";

export type StorefrontCustomizationAsset = {
  id: string;
  widthPx: number;
  heightPx: number;
  contentUrl: string;
};

export async function uploadStorefrontCustomizationAsset(
  file: File,
  uploadToken: string,
  shopperDraftId: string,
  shopperFieldId: string,
): Promise<StorefrontCustomizationAsset> {
  const isMultipart = file.type === "application/pdf";
  const headers: Record<string, string> = {
    "X-Upload-Token": uploadToken,
    "X-Shopper-Draft-Id": shopperDraftId,
    "X-Shopper-Field-Id": shopperFieldId,
  };
  let body: BodyInit;

  if (isMultipart) {
    const formData = new FormData();
    formData.append("file", file);

    const arrayBuffer = await file.arrayBuffer();
    const result = await renderPdfBufferToDataUrl(arrayBuffer, 2.0, "image/webp", 0.9);

    const thumbnailRes = await fetch(result.dataUrl);
    const thumbnailBlob = await thumbnailRes.blob();
    formData.append("thumbnail", thumbnailBlob, "preview.webp");

    formData.append("width", String(Math.round(result.width / 2)));
    formData.append("height", String(Math.round(result.height / 2)));
    formData.append("pageCount", String(result.numPages));

    body = formData;
  } else {
    headers["Content-Type"] = file.type;
    body = file;
  }

  const response = await fetchBackendWithLog("uploadStorefrontCustomizationAsset", backendUrl("/api/storefront/customizations/assets"), {
    method: "POST",
    headers,
    body,
  });
  const payload = (await response.json()) as {
    asset?: StorefrontCustomizationAsset & { widthPt?: number; heightPt?: number; previewUrl?: string };
    error?: string;
  };
  if (!response.ok || !payload.asset) {
    throw new Error(payload.error ?? "Upload failed.");
  }

  return {
    ...payload.asset,
    widthPx: Number.isFinite(payload.asset.widthPx) ? payload.asset.widthPx! : Number.isFinite(payload.asset.widthPt) ? payload.asset.widthPt! : 1,
    heightPx: Number.isFinite(payload.asset.heightPx) ? payload.asset.heightPx! : Number.isFinite(payload.asset.heightPt) ? payload.asset.heightPt! : 1,
    contentUrl: backendAssetUrl(payload.asset.previewUrl ?? payload.asset.contentUrl),
  };
}

export async function deleteStorefrontCustomizationAsset(
  assetId: string,
  uploadToken: string,
  shopperDraftId: string,
  shopperFieldId: string,
) {
  const response = await fetchBackendWithLog(
    "deleteStorefrontCustomizationAsset",
    backendUrl(`/api/storefront/customizations/assets/${encodeURIComponent(assetId)}`),
    {
      method: "DELETE",
      headers: {
        "X-Upload-Token": uploadToken,
        "X-Shopper-Draft-Id": shopperDraftId,
        "X-Shopper-Field-Id": shopperFieldId,
      },
    },
  );
  const payload = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    throw new Error(payload.error ?? "Could not remove image.");
  }
}

export type StorefrontProductItem = {
  id: number;
  title: LocalizedTextValue;
  subtitle: LocalizedTextValue;
  handle: string;
  /** Display price (giá hiển thị); null = no price shown. */
  priceAmount: number | null;
  priceFrom: boolean;
  /** False = "Liên hệ" (no reference price; cannot be ordered online). */
  purchasable: boolean;
  thumbnail: string | null;
  hoverImage: string | null;
  categorySummary: LocalizedTextValue;
  typeValue: LocalizedTextValue;
  customizable: boolean;
};

export type StorefrontListingResponse = {
  items: StorefrontProductItem[];
  page: number;
  limit: number;
  total: number;
  availableCategories?: Array<{
    id: number;
    name: LocalizedTextValue;
    handle: string;
  }>;
  availableCollections?: Array<{
    id: number;
    title: LocalizedTextValue;
    handle: string;
  }>;
};

export type StorefrontDetailResponse = {
  item: {
    id: number;
    title: LocalizedTextValue;
    subtitle: LocalizedTextValue;
    handle: string;
    description: LocalizedTextValue;
    whyThisProductHtml: LocalizedTextValue;
    specificationsHtml: LocalizedTextValue;
    shippingHtml: LocalizedTextValue;
    thumbnail: string | null;
    hoverImage: string | null;
    media: Array<{
      id: number;
      url: string;
      alt: string | null;
      position: number;
    }>;
    hasVariants: boolean;
    type: { id: number; value: LocalizedTextValue } | null;
    categories: Array<{ id: number; name: LocalizedTextValue; handle: string; parentId: number | null }>;
    attributes: Array<{ id: number; productId: number; name: LocalizedTextValue; value: LocalizedTextValue; unit: string | null; position: number }>;
    options: Array<{
      id: number;
      productId: number;
      title: LocalizedTextValue;
      position: number;
      displayType?: "text" | "color" | "image" | null;
      values: Array<{
        id: number;
        optionId: number;
        value: LocalizedTextValue;
        position: number;
        colorHex?: string | null;
        swatchAssetId?: string | null;
        swatchAssetUrl?: string | null;
      }>;
    }>;
    variants: Array<{
      id: number;
      title: LocalizedTextValue;
      sku: string | null;
      priceAmount: number | null;
      purchasable: boolean;
      isDefault: boolean;
      position: number;
      media: Array<{
        id: string;
        assetId: string;
        fileName: string;
        mimeType: string;
        widthPx: number | null;
        heightPx: number | null;
        byteSize: number;
        position: number;
        contentUrl: string;
      }>;
      customizationMedia: {
        id: string;
        assetId: string;
        fileName: string;
        mimeType: string;
        widthPx: number | null;
        heightPx: number | null;
        byteSize: number;
        contentUrl: string;
      } | null;
      optionValues: Array<{ id: number; value: LocalizedTextValue; optionId: number; optionTitle: LocalizedTextValue }>;
    }>;
    customization: {
      enabled: boolean;
      canvasWidthPx: number | null;
      canvasHeightPx: number | null;
      layers: Array<Record<string, unknown>>;
      formFields: unknown[];
    } | null;
  };
};

export type StorefrontDynamicFont = {
  id: string;
  name: string;
  regularAssetId: string | null;
  boldAssetId: string | null;
  italicAssetId: string | null;
  boldItalicAssetId: string | null;
};

export async function fetchStorefrontProducts(params: {
  q?: string;
  category?: string;
  page?: number;
  limit?: number;
  locale?: string;
}, backendFetch?: BackendFetch): Promise<StorefrontListingResponse> {
  const searchParams = new URLSearchParams();
  if (params.q) searchParams.set("q", params.q);
  if (params.category) searchParams.set("category", params.category);
  if (params.page) searchParams.set("page", String(params.page));
  if (params.limit) searchParams.set("limit", String(params.limit));
  if (params.locale) searchParams.set("locale", params.locale);

  const qs = searchParams.toString();
  const url = backendUrl(`/api/storefront/products${qs ? `?${qs}` : ""}`);

  const res = await fetchBackendWithLog("fetchStorefrontProducts", url, undefined, backendFetch);

  if (!res.ok) {
    throw new Response("Failed to load products", { status: res.status });
  }

  const data: StorefrontListingResponse = await res.json();

  return {
    ...data,
    items: data.items.map((item) => ({
      ...item,
      thumbnail: backendAssetUrl(item.thumbnail) || null,
      hoverImage: backendAssetUrl(item.hoverImage) || null,
    })),
  };
}

export async function fetchStorefrontProduct(handle: string, locale?: string, backendFetch?: BackendFetch): Promise<StorefrontDetailResponse["item"]> {
  const url = backendUrl(`/api/storefront/products/${encodeURIComponent(handle)}${locale ? `?locale=${locale}` : ''}`);

  const res = await fetchBackendWithLog("fetchStorefrontProduct", url, {
    headers: { "Cache-Control": "no-store" },
  }, backendFetch);

  if (!res.ok) {
    if (res.status === 404) {
      throw new Response("Not Found", { status: 404 });
    }
    throw new Response("Failed to load product", { status: res.status });
  }

  const data: StorefrontDetailResponse = await res.json();
  return {
    ...data.item,
    thumbnail: backendAssetUrl(data.item.thumbnail) || null,
    hoverImage: backendAssetUrl(data.item.hoverImage) || null,
    media: data.item.media.map((media) => ({
      ...media,
      url: backendAssetUrl(media.url),
    })),
    variants: data.item.variants.map((variant) => ({
      ...variant,
      media: variant.media.map((media) => ({
        ...media,
        contentUrl: backendAssetUrl(media.contentUrl),
        previewUrl: (media as any).previewUrl ? backendAssetUrl((media as any).previewUrl) : null,
      })),
      customizationMedia: variant.customizationMedia
        ? {
            ...variant.customizationMedia,
            contentUrl: backendAssetUrl(variant.customizationMedia.contentUrl),
            previewUrl: (variant.customizationMedia as any).previewUrl
              ? backendAssetUrl((variant.customizationMedia as any).previewUrl)
              : null,
          }
        : null,
    })),
  };
}

export async function fetchStorefrontDynamicFonts(backendFetch?: BackendFetch): Promise<StorefrontDynamicFont[]> {
  const res = await fetchBackendWithLog("fetchStorefrontDynamicFonts", backendUrl("/api/storefront/brand-assets/fonts"), undefined, backendFetch);

  if (!res.ok) {
    throw new Response("Failed to load fonts", { status: res.status });
  }

  const data = (await res.json()) as { fonts?: StorefrontDynamicFont[] };
  return data.fonts ?? [];
}

export type StorefrontCategory = {
  id: number;
  name: LocalizedTextValue;
  handle: string;
  description: LocalizedTextValue;
  imageUrl: string | null;
  parentId: number | null;
};

export async function fetchStorefrontCategories(locale?: string, backendFetch?: BackendFetch): Promise<StorefrontCategory[]> {
  const res = await fetchBackendWithLog("fetchStorefrontCategories", backendUrl(`/api/storefront/categories${locale ? `?locale=${locale}` : ''}`), undefined, backendFetch);

  if (!res.ok) {
    throw new Response("Failed to load categories", { status: res.status });
  }

  const data = (await res.json()) as { items: StorefrontCategory[] };
  return data.items;
}

export type StorefrontCollection = {
  id: number;
  title: LocalizedTextValue;
  handle: string;
  description: LocalizedTextValue;
  imageUrl: string | null;
};

export async function fetchStorefrontCollections(locale?: string, backendFetch?: BackendFetch): Promise<StorefrontCollection[]> {
  const res = await fetchBackendWithLog("fetchStorefrontCollections", backendUrl(`/api/storefront/collections${locale ? `?locale=${locale}` : ''}`), undefined, backendFetch);

  if (!res.ok) {
    throw new Response("Failed to load collections", { status: res.status });
  }

  const data = (await res.json()) as { items: StorefrontCollection[] };
  return data.items;
}

export async function fetchStorefrontCollectionProducts(
  handle: string,
  params?: {
    page?: number;
    limit?: number;
    locale?: string;
    customizable?: "all" | "true" | "false";
    category?: string;
  },
  backendFetch?: BackendFetch,
): Promise<StorefrontListingResponse> {
  const searchParams = new URLSearchParams();
  if (params?.page) searchParams.set("page", String(params.page));
  if (params?.limit) searchParams.set("limit", String(params.limit));
  if (params?.locale) searchParams.set("locale", params.locale);
  if (params?.customizable) searchParams.set("customizable", params.customizable);
  if (params?.category) searchParams.set("category", params.category);

  const qs = searchParams.toString();
  const url = backendUrl(`/api/storefront/collections/${encodeURIComponent(handle)}/products${qs ? `?${qs}` : ""}`);

  const res = await fetchBackendWithLog("fetchStorefrontCollectionProducts", url, undefined, backendFetch);

  if (!res.ok) {
    throw new Response("Failed to load collection products", { status: res.status });
  }

  const data: StorefrontListingResponse = await res.json();

  return {
    ...data,
    availableCategories: data.availableCategories ?? [],
    items: data.items.map((item) => ({
      ...item,
      thumbnail: backendAssetUrl(item.thumbnail) || null,
      hoverImage: backendAssetUrl(item.hoverImage) || null,
    })),
  };
}

export async function fetchStorefrontCategoryProducts(
  handle: string,
  params?: {
    page?: number;
    limit?: number;
    locale?: string;
    customizable?: "all" | "true" | "false";
    collection?: string;
  },
  backendFetch?: BackendFetch,
): Promise<StorefrontListingResponse> {
  const searchParams = new URLSearchParams();
  if (params?.page) searchParams.set("page", String(params.page));
  if (params?.limit) searchParams.set("limit", String(params.limit));
  if (params?.locale) searchParams.set("locale", params.locale);
  if (params?.customizable) searchParams.set("customizable", params.customizable);
  if (params?.collection) searchParams.set("collection", params.collection);

  const qs = searchParams.toString();
  const url = backendUrl(`/api/storefront/categories/${encodeURIComponent(handle)}/products${qs ? `?${qs}` : ""}`);

  const res = await fetchBackendWithLog("fetchStorefrontCategoryProducts", url, undefined, backendFetch);

  if (!res.ok) {
    throw new Response("Failed to load category products", { status: res.status });
  }

  const data: StorefrontListingResponse = await res.json();

  return {
    ...data,
    availableCollections: data.availableCollections ?? [],
    items: data.items.map((item) => ({
      ...item,
      thumbnail: backendAssetUrl(item.thumbnail) || null,
      hoverImage: backendAssetUrl(item.hoverImage) || null,
    })),
  };
}

export type StorefrontOrderRequest = {
  locale?: 'vi' | 'en';
  customer: {
    name: string;
    phone: string;
    email?: string;
  };
  shipping: {
    /** Street in line1; ward/province come from the selected GSO ward code. */
    primaryAddress: {
      line1: string;
      line2?: string;
      wardCode: string;
    };
    shipToDifferentAddress: boolean;
    differentAddress?: {
      recipientName: string;
      recipientPhone: string;
      address: {
        line1: string;
        line2?: string;
        wardCode: string;
      };
    };
  };
  /** Production time option key from the checkout quote, e.g. "3-5". */
  daysOptionKey: string;
  /** Total (incl. VAT) the shopper saw; the backend answers 409 quote_changed when it differs. */
  expectedTotalAmount: number;
  payment: {
    method: "bank_transfer" | "cash_on_delivery";
  };
  notes?: string;
  vatRequested?: boolean;
  vat?: {
    name: string;
    taxId: string;
    email: string;
    address: string;
  };
  items: Array<{
    productId: number;
    variantId: number;
    quantity: number;
    customization?: {
      values: Record<string, unknown>;
    };
  }>;
};

export type StorefrontOrderResponse = {
  order: {
    id: number;
    orderNumber: string;
    status: string;
    paymentStatus: string;
    fulfillmentStatus: string;
    subtotalAmount: number;
    vatAmount: number;
    totalAmount: number;
    currencyCode: string;
    itemCount: number;
    createdAt: string;
    checkoutAccessToken: string;
    checkoutAccessExpiresAt: string;
  };
};

export class StorefrontOrderError extends Error {
  readonly field: string | null;
  readonly code: string | null;
  /** Present with code "quote_changed": the fresh server-side quote. */
  readonly quote: CheckoutQuote | null;

  constructor(message: string, field?: string | null, code?: string | null, quote?: CheckoutQuote | null) {
    super(message);
    this.name = "StorefrontOrderError";
    this.field = field ?? null;
    this.code = code ?? null;
    this.quote = quote ?? null;
  }
}

// ─── Checkout pricing (province/ward zoning + quote) ─────────────────────────

export type CheckoutProvince = { code: string; name: string };
export type CheckoutWard = { code: string; name: string };

export type CheckoutDaysOption = {
  key: string;
  daysMin: number;
  daysMax: number | null;
  /** Order total incl. VAT for this option. Only selectable options are returned. */
  totalAmount: number;
};

export type CheckoutQuoteLine = {
  variantId: number;
  quantity: number;
  unitPriceAmount: number;
  lineSubtotalAmount: number;
  vatRate: string | null;
  vatAmount: number;
};

export type CheckoutQuote = {
  status: "ok" | "contact_required";
  reason: "quantity_exceeds_limit" | "region_not_served" | null;
  ward: { code: string; name: string; provinceName: string };
  totalQuantity: number;
  quantityBand: { min: number; max: number | null } | null;
  daysOptions: CheckoutDaysOption[];
  selection: {
    daysOptionKey: string;
    daysMin: number;
    daysMax: number | null;
    lines: CheckoutQuoteLine[];
    subtotalAmount: number;
    vatAmount: number;
    totalAmount: number;
  } | null;
};

export type CheckoutQuoteErrorCode =
  | "ward_unknown"
  | "days_option_unavailable"
  | "variant_unpurchasable"
  | "product_unavailable"
  | "pricing_unavailable"
  | "unknown";

export class CheckoutQuoteError extends Error {
  readonly code: CheckoutQuoteErrorCode;
  readonly variantIds: number[];

  constructor(message: string, code: CheckoutQuoteErrorCode, variantIds: number[] = []) {
    super(message);
    this.name = "CheckoutQuoteError";
    this.code = code;
    this.variantIds = variantIds;
  }
}

async function readCheckoutError(res: Response, fallback: string) {
  const body = (await res.json().catch(() => null)) as
    | { error?: string; code?: CheckoutQuoteErrorCode; variantIds?: number[] }
    | null;
  return new CheckoutQuoteError(body?.error ?? fallback, body?.code ?? "unknown", body?.variantIds ?? []);
}

export async function fetchCheckoutProvinces(): Promise<CheckoutProvince[]> {
  const res = await fetchBackendWithLog("fetchCheckoutProvinces", backendUrl("/api/storefront/checkout/provinces"));
  if (!res.ok) throw await readCheckoutError(res, "Không tải được danh sách tỉnh/thành phố.");
  return ((await res.json()) as { provinces: CheckoutProvince[] }).provinces;
}

export async function fetchCheckoutWards(provinceCode: string): Promise<CheckoutWard[]> {
  const res = await fetchBackendWithLog(
    "fetchCheckoutWards",
    backendUrl(`/api/storefront/checkout/provinces/${encodeURIComponent(provinceCode)}/wards`),
  );
  if (!res.ok) throw await readCheckoutError(res, "Không tải được danh sách xã/phường.");
  return ((await res.json()) as { wards: CheckoutWard[] }).wards;
}

export async function fetchCheckoutQuote(payload: {
  items: Array<{ productId: number; variantId: number; quantity: number }>;
  wardCode: string;
  daysOptionKey?: string | null;
}): Promise<CheckoutQuote> {
  const res = await fetchBackendWithLog("fetchCheckoutQuote", backendUrl("/api/storefront/checkout/quote"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await readCheckoutError(res, "Không tính được giá đơn hàng.");
  return ((await res.json()) as { quote: CheckoutQuote }).quote;
}

export type StorefrontBankhubStatus = "pending" | "initialized" | "failed" | "not_configured";

export type StorefrontPaymentBank = {
  bankCode: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  branchName: string | null;
  bankLogoUrl: string | null;
};

export type StorefrontPaymentInstructionsResponse = {
  order: {
    orderNumber: string;
    totalAmount: number;
    paidAmount: number;
    currencyCode: string;
    paymentMethod: "bank_transfer" | "cash_on_delivery" | string;
    paymentStatus: string;
    createdAt: string;
    bankhubStatus: StorefrontBankhubStatus;
    paymentDescription: string | null;
    vietQrUrl: string | null;
  };
  bank: StorefrontPaymentBank | null;
};

export type StorefrontPaymentStatusResponse = {
  paymentStatus: string;
  paidAmount: number;
  totalAmount: number;
  paidAt: string | null;
};

export type StorefrontResolvedCartLine = {
  productId: number;
  variantId: number;
  valid: boolean;
  reason: "product_unavailable" | "variant_missing" | "variant_mismatch" | "contact_price" | null;
  product?: {
    title: LocalizedTextValue;
    handle: string;
    variantTitle: LocalizedTextValue;
    sku: string | null;
    thumbnail: string | null;
    priceAmount: number | null;
    purchasable: boolean;
    customizable: boolean;
    requiresCustomization: boolean;
    isContactPrice: boolean;
    customization?: {
      enabled: boolean;
      formFields: Array<{
        id: string;
        label: string;
      }>;
    } | null;
  };
};

export type StorefrontResolvedCartResponse = {
  items: StorefrontResolvedCartLine[];
};

export type StorefrontOrderLookupResponse = {
  order: {
    orderNumber: string;
    status: string;
    paymentStatus: string;
    fulfillmentStatus: string;
    totalAmount: number;
    currencyCode: string;
    itemCount: number;
    createdAt: string;
    customer: {
      name: string;
      phoneMasked: string;
      email: string | null;
    };
    primaryAddress: {
      line1: string;
      line2?: string;
      city: string;
      province?: string;
      postalCode?: string;
      country: string;
    } | null;
    shippingAddress: {
      recipientName: string;
      recipientPhone: string;
      address: {
        line1: string;
        line2?: string;
        city: string;
        province?: string;
        postalCode?: string;
        country: string;
      };
    } | null;
    items: Array<{
      quantity: number;
      unitPriceAmount: number;
      lineSubtotalAmount: number;
      productTitle: string;
      productHandle: string | null;
      previewImageUrl: string | null;
      customizationPreview: {
        values: CustomizationFormValues;
        template: CustomizationTemplate;
      } | null;
      variantTitle: string;
      sku: string | null;
      customizationValues: Array<{
        fieldId: string;
        label: string;
        valueSummary: string;
      }>;
    }>;
  };
};

export async function createStorefrontOrder(
  payload: StorefrontOrderRequest,
  idempotencyKey?: string,
): Promise<StorefrontOrderResponse> {
  const url = backendUrl("/api/storefront/orders");

  const res = await fetchBackendWithLog("createStorefrontOrder", url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => null) as
      | { error?: string; field?: string; code?: string; quote?: CheckoutQuote }
      | null;
    if (errData?.error) {
      throw new StorefrontOrderError(errData.error, errData.field, errData.code, errData.quote);
    }
    throw new Response("Failed to create order", { status: res.status });
  }

  return res.json();
}

export async function fetchStorefrontPaymentInstructions(payload: {
  orderNumber: string;
  accessToken: string;
}): Promise<StorefrontPaymentInstructionsResponse> {
  const search = new URLSearchParams({
    orderNumber: payload.orderNumber,
    accessToken: payload.accessToken,
  });
  const res = await fetchBackendWithLog(
    "fetchStorefrontPaymentInstructions",
    backendUrl(`/api/storefront/orders/payment-instructions?${search}`),
  );
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? "Không thể tải hướng dẫn thanh toán.");
  }
  return res.json();
}

export async function fetchStorefrontPaymentStatus(payload: {
  orderNumber: string;
  accessToken: string;
}): Promise<StorefrontPaymentStatusResponse> {
  const search = new URLSearchParams({
    orderNumber: payload.orderNumber,
    accessToken: payload.accessToken,
  });
  const res = await fetchBackendWithLog(
    "fetchStorefrontPaymentStatus",
    backendUrl(`/api/storefront/orders/payment-status?${search}`),
  );
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? "Không thể kiểm tra trạng thái thanh toán.");
  }
  return res.json();
}

export type StorefrontBankApp = {
  bankAppCode: string;
  appName: string;
  bankShortName: string;
  logoSmall: string | null;
  isDeepLinkSupport: boolean;
};

export async function fetchStorefrontBankApps(): Promise<StorefrontBankApp[]> {
  const res = await fetchBackendWithLog(
    "fetchStorefrontBankApps",
    backendUrl("/api/storefront/payments/bank-apps"),
  );
  if (!res.ok) throw new Error("Không thể tải danh sách ngân hàng.");
  const body = (await res.json()) as { apps: StorefrontBankApp[] };
  return body.apps;
}

export async function createStorefrontPaymentDeeplink(payload: {
  orderNumber: string;
  accessToken: string;
  bankAppCode: string;
  redirectUrl: string;
}): Promise<{ deepLinkUrl: string | null; qrCodeData: string | null }> {
  const res = await fetchBackendWithLog(
    "createStorefrontPaymentDeeplink",
    backendUrl("/api/storefront/payments/deeplink"),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? "Không thể mở ứng dụng ngân hàng.");
  }
  return res.json();
}

export async function resolveStorefrontCartLines(
  payload: { items: Array<{ productId: number; variantId: number }>, locale?: string },
): Promise<StorefrontResolvedCartResponse> {
  const res = await fetchBackendWithLog("resolveStorefrontCartLines", backendUrl("/api/storefront/orders/resolve"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    throw new Response("Failed to resolve cart lines", { status: res.status });
  }

  const data: StorefrontResolvedCartResponse = await res.json();
  return {
    items: data.items.map((item) => ({
      ...item,
      product: item.product
        ? {
            ...item.product,
            thumbnail: backendAssetUrl(item.product.thumbnail) || null,
          }
        : undefined,
    })),
  };
}

// ─── Articles (Storefront) ─────────────────────────────────────────────────────

export type StorefrontArticleListItem = {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  featuredImageUrl: string | null;
  featuredImageAlt: string | null;
  status: string;
  featured: boolean;
  publishedAt: number | null;
  categories: Array<{ id: string; name: string; slug: string }>;
  authorName: string | null;
  readingTimeMinutes: number;
};

export type StorefrontArticleListResponse = {
  items: StorefrontArticleListItem[];
  page: number;
  limit: number;
  total: number;
};

export type StorefrontArticleDetail = {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  contentHtml: string;
  featuredImageUrl: string | null;
  featuredImageAlt: string | null;
  status: string;
  featured: boolean;
  publishedAt: number | null;
  metaTitle: string | null;
  metaDescription: string | null;
  ogImageUrl: string | null;
  canonicalUrl: string | null;
  viewCount: number;
  authorName: string | null;
  categories: Array<{ id: string; name: string; slug: string }>;
  linkedProducts: Array<{
    id: number;
    title: string;
    handle: string;
    thumbnailUrl: string | null;
    minPrice: number | null;
  }>;
  readingTimeMinutes: number;
  createdAt: number;
  updatedAt: number;
};

export type StorefrontArticleCategory = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  displayOrder: number;
  articleCount: number;
};

export async function fetchStorefrontArticleCategories(locale: string = "vi", backendFetch?: BackendFetch): Promise<StorefrontArticleCategory[]> {
  const res = await fetchBackendWithLog("fetchStorefrontArticleCategories", backendUrl(`/api/storefront/articles/categories?locale=${encodeURIComponent(locale)}`), undefined, backendFetch);

  if (!res.ok) {
    throw new Response("Failed to load article categories", { status: res.status });
  }

  const data = (await res.json()) as { items: StorefrontArticleCategory[] };
  return data.items;
}

export async function fetchStorefrontArticles(params: {
  page?: number;
  limit?: number;
  category?: string;
  q?: string;
  locale?: string;
}, backendFetch?: BackendFetch): Promise<StorefrontArticleListResponse> {
  const searchParams = new URLSearchParams();
  if (params.page) searchParams.set("page", String(params.page));
  if (params.limit) searchParams.set("limit", String(params.limit));
  if (params.category) searchParams.set("category", params.category);
  if (params.q) searchParams.set("q", params.q);
  if (params.locale) searchParams.set("locale", params.locale);

  const qs = searchParams.toString();
  const url = backendUrl(`/api/storefront/articles${qs ? `?${qs}` : ""}`);

  const res = await fetchBackendWithLog("fetchStorefrontArticles", url, undefined, backendFetch);

  if (!res.ok) {
    throw new Response("Failed to load articles", { status: res.status });
  }

  const data: StorefrontArticleListResponse = await res.json();

  return {
    ...data,
    items: data.items.map((item) => ({
      ...item,
      featuredImageUrl: backendAssetUrl(item.featuredImageUrl) || null,
    })),
  };
}

export async function fetchStorefrontArticle(
  slug: string,
  locale: string = "vi",
  backendFetch?: BackendFetch,
): Promise<StorefrontArticleDetail> {
  const url = backendUrl(`/api/storefront/articles/${encodeURIComponent(slug)}${locale ? `?locale=${locale}` : ""}`);

  const res = await fetchBackendWithLog("fetchStorefrontArticle", url, {
    headers: { "Cache-Control": "no-store" },
  }, backendFetch);

  if (!res.ok) {
    if (res.status === 404) {
      throw new Response("Not Found", { status: 404 });
    }
    throw new Response("Failed to load article", { status: res.status });
  }

  const data: StorefrontArticleDetail = await res.json();

  return {
    ...data,
    featuredImageUrl: backendAssetUrl(data.featuredImageUrl) || null,
    ogImageUrl: backendAssetUrl(data.ogImageUrl) || null,
    linkedProducts: data.linkedProducts.map((p) => ({
      ...p,
      thumbnailUrl: backendAssetUrl(p.thumbnailUrl) || null,
    })),
  };
}

export async function lookupStorefrontOrder(payload: {
  orderNumber: string;
  phone: string;
}): Promise<StorefrontOrderLookupResponse> {
  const res = await fetchBackendWithLog("lookupStorefrontOrder", backendUrl("/api/storefront/orders/lookup"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errData = (await res.json().catch(() => null)) as { error?: string } | null;
    if (errData?.error) {
      throw new Error(errData.error);
    }
    throw new Response("Failed to look up order", { status: res.status });
  }

  return res.json();
}
