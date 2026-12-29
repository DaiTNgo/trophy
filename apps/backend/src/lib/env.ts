import { getStorage } from "./storage";

export type AppBindings = {
  CUSTOMIZATION_ASSETS?: any;
  DATABASE_URL?: string;
  STORAGE_DIR?: string;
  PORT?: string | number;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  ADMIN_APP_ORIGIN?: string;
  STOREFRONT_APP_ORIGIN?: string;
  MISA_CLIENT_ID?: string;
  MISA_CLIENT_SECRET?: string;
  MISA_API_BASE_URL?: string;
  MISA_API_KEY?: string;
  /** Appended to MISA order numbers outside production (`DPT24_Local`): every database counts from 1. */
  MISA_ORDER_SUFFIX?: string;
  /** Whole percent of the VAT-included unit price used for the MISA product code (default 70). */
  MISA_PRODUCT_COST_PERCENT?: string;
  MISA_PRODUCT_CODE_MIN?: string;
  MISA_PRODUCT_CODE_MAX?: string;
  JETPAY_AUTH_URL?: string;
  JETPAY_BANKHUB_URL?: string;
  JETPAY_CLIENT_ID?: string;
  JETPAY_CLIENT_SECRET?: string;
  JETPAY_WEBHOOK_KEY?: string;
};

export type AppEnv = {
  Bindings: AppBindings;
};

/**
 * Consolidates environment variable fallback resolution and resource initialization.
 */
export function getAppBindings(base: Partial<AppBindings> = {}): AppBindings {
  const storageDir = base.STORAGE_DIR || process.env.STORAGE_DIR;
  return {
    ...base,
    DATABASE_URL: base.DATABASE_URL || process.env.DATABASE_URL,
    STORAGE_DIR: storageDir,
    PORT: base.PORT || process.env.PORT,
    BETTER_AUTH_SECRET: base.BETTER_AUTH_SECRET || process.env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: base.BETTER_AUTH_URL || process.env.BETTER_AUTH_URL,
    ADMIN_APP_ORIGIN: base.ADMIN_APP_ORIGIN || process.env.ADMIN_APP_ORIGIN,
    STOREFRONT_APP_ORIGIN: base.STOREFRONT_APP_ORIGIN || process.env.STOREFRONT_APP_ORIGIN,
    MISA_CLIENT_ID: base.MISA_CLIENT_ID || process.env.MISA_CLIENT_ID,
    MISA_CLIENT_SECRET: base.MISA_CLIENT_SECRET || process.env.MISA_CLIENT_SECRET,
    MISA_API_BASE_URL: base.MISA_API_BASE_URL || process.env.MISA_API_BASE_URL,
    MISA_API_KEY: base.MISA_API_KEY || process.env.MISA_API_KEY,
    MISA_ORDER_SUFFIX: base.MISA_ORDER_SUFFIX || process.env.MISA_ORDER_SUFFIX,
    MISA_PRODUCT_COST_PERCENT:
      base.MISA_PRODUCT_COST_PERCENT || process.env.MISA_PRODUCT_COST_PERCENT,
    MISA_PRODUCT_CODE_MIN: base.MISA_PRODUCT_CODE_MIN || process.env.MISA_PRODUCT_CODE_MIN,
    MISA_PRODUCT_CODE_MAX: base.MISA_PRODUCT_CODE_MAX || process.env.MISA_PRODUCT_CODE_MAX,
    JETPAY_AUTH_URL: base.JETPAY_AUTH_URL || process.env.JETPAY_AUTH_URL,
    JETPAY_BANKHUB_URL: base.JETPAY_BANKHUB_URL || process.env.JETPAY_BANKHUB_URL,
    JETPAY_CLIENT_ID: base.JETPAY_CLIENT_ID || process.env.JETPAY_CLIENT_ID,
    JETPAY_CLIENT_SECRET: base.JETPAY_CLIENT_SECRET || process.env.JETPAY_CLIENT_SECRET,
    JETPAY_WEBHOOK_KEY: base.JETPAY_WEBHOOK_KEY || process.env.JETPAY_WEBHOOK_KEY,
    CUSTOMIZATION_ASSETS: base.CUSTOMIZATION_ASSETS || getStorage(storageDir),
  };
}
