import type {
  CustomizationFieldValue,
  CustomizationFormField,
  CustomizationFormValues,
  CustomizationLayer,
} from "@trophy/customization";
import { resolveLocalizedInput } from "@trophy/customization";

export type OrderAddressSnapshot = {
  line1: string;
  line2?: string;
  /** GSO ward code from the active ward zoning (checkout since upload-driven pricing). */
  wardCode?: string;
  provinceCode?: string;
  /** Ward name. */
  city?: string;
  province?: string;
  postalCode?: string;
  country?: string;
};

export type DifferentShippingAddressSnapshot = {
  recipientName: string;
  recipientPhone: string;
  address: OrderAddressSnapshot;
};

export type VatDetailsSnapshot = {
  name: string;
  taxId: string;
  email: string;
  address: string;
};

export type StoredProductSnapshot = {
  id: number;
  title: string;
  handle: string;
  status: string;
  thumbnail: string | null;
};

export type StoredVariantSnapshot = {
  id: number;
  title: string;
  sku: string | null;
  priceAmount: number | null;
  misaProductCode?: string | null;
};

export type StoredBackgroundSnapshot = {
  assetId: string;
  previewUrl: string;
  contentUrl?: string | null;
  mimeType?: string | null;
  widthPx: number | null;
  heightPx: number | null;
};

export type StoredCustomizationSnapshot = {
  values: CustomizationFormValues;
  design: object;
  templateSnapshot: {
    layers: CustomizationLayer[];
    formFields: CustomizationFormField[];
    canvasWidthPx: number | null;
    canvasHeightPx: number | null;
  };
};

export type CustomizationValueSummary = {
  fieldId: string;
  label: string;
  valueSummary: string;
};

function safeParseJson<T>(value: string | null): T | null {
  if (!value) {
    return null;
  }

  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

export function normalizePhoneForLookup(value: string) {
  return value.replace(/\D+/g, "");
}

export function normalizeVietnamTaxId(value: string) {
  return value.replace(/[\s-]+/g, "");
}

export function maskPhone(value: string) {
  const normalized = normalizePhoneForLookup(value);
  if (normalized.length <= 4) {
    return normalized;
  }

  return `${"*".repeat(Math.max(0, normalized.length - 4))}${normalized.slice(-4)}`;
}

export function parseOrderAddress(value: string) {
  return safeParseJson<OrderAddressSnapshot>(value);
}

export function parseDifferentShippingAddress(value: string | null) {
  return safeParseJson<DifferentShippingAddressSnapshot>(value);
}

export function parseVatDetails(value: string | null) {
  return safeParseJson<VatDetailsSnapshot>(value);
}

export function parseProductSnapshot(value: string) {
  return safeParseJson<StoredProductSnapshot>(value);
}

export function parseVariantSnapshot(value: string) {
  return safeParseJson<StoredVariantSnapshot>(value);
}

export function parseBackgroundSnapshot(value: string | null) {
  return safeParseJson<StoredBackgroundSnapshot>(value);
}

export function parseCustomizationSnapshot(value: string | null) {
  return safeParseJson<StoredCustomizationSnapshot>(value);
}

function summarizeCustomizationValue(value: CustomizationFieldValue) {
  if (!value) {
    return "No value";
  }

  if (typeof value === "object" && "text" in value && typeof value.text === "string") {
    return value.text;
  }

  if (typeof value === "object" && "assetId" in value) {
    return "Uploaded image";
  }

  if (typeof value === "object" && "source" in value && value.source === "clipart") {
    return typeof (value as { clipartAssetName?: unknown }).clipartAssetName === "string"
      ? (value as { clipartAssetName: string }).clipartAssetName
      : "Selected clipart";
  }

  return "Custom value";
}

export function buildCustomizationValueSummaries(
  snapshot: StoredCustomizationSnapshot | null,
): CustomizationValueSummary[] {
  if (!snapshot) {
    return [];
  }

  const labelsByFieldId = new Map(
    snapshot.templateSnapshot.formFields.map((field) => [field.id, field.label]),
  );

  return Object.entries(snapshot.values).map(([fieldId, value]) => ({
    fieldId,
    label: resolveLocalizedInput(labelsByFieldId.get(fieldId) ?? fieldId),
    valueSummary: summarizeCustomizationValue(value),
  }));
}
