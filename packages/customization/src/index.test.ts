import { describe, expect, it } from "vite-plus/test";
import {
  DEFAULT_TEMPLATE,
  FONT_FILES,
  buildDesignFromForm,
  buildRuntimeImageClipartLayer,
  createDefaultFormValues,
  fitTextToLayer,
  getCropPanFromImagePosition,
  getOrderedFormFields,
  getShapeClipPath,
  getShapeSvgClip,
  getTextPathLengthPx,
  getTextPathRenderAttributes,
  getTextPathSvgD,
  getVisibleLayers,
  getFontStyleCapabilities,
  getUsableFontOptions,
  hasAvailableFontFormat,
  getUnavailableFontFamilyIds,
  isDefaultFontFamilyId,
  isUsableFontFamily,
  getLayerPixelRect,
  getLayerVisualHeightPx,
  layerGeometryToPixels,
  layerPixelRectToGeometry,
  normalizeFontStyle,
  resolveFontVariant,
  normalizeTextPath,
  pixelRectToLayerGeometry,
  resolveLocalizedInput,
  validateCustomizationValues,
  vectorPointsToCssPolygon,
  validateProductCustomizationForPublish,
  validateTemplateForPublish,
  type CustomizationClipartAsset,
  type CustomizationTemplate,
  type ProductCustomization,
  type TextEditorLayer,
} from "./index";

const STAR_CLIPART: CustomizationClipartAsset = {
  id: "clipart_star",
  sourceAssetId: "asset_star",
  name: "Star",
  fileName: "star.svg",
  categoryId: "sports",
  previewUrl: "https://example.test/clipart/star.svg",
  mimeType: "image/svg+xml",
  sourceWidthPx: 200,
  sourceHeightPx: 200,
  active: true,
};

const SHIELD_CLIPART: CustomizationClipartAsset = {
  id: "clipart_shield",
  sourceAssetId: "asset_shield",
  name: "Shield",
  fileName: "shield.png",
  categoryId: "sports",
  previewUrl: "https://example.test/clipart/shield.png",
  mimeType: "image/png",
  sourceWidthPx: 300,
  sourceHeightPx: 300,
  active: true,
};

const OTHER_CATEGORY_CLIPART: CustomizationClipartAsset = {
  id: "clipart_crown",
  sourceAssetId: "asset_crown",
  name: "Crown",
  fileName: "crown.webp",
  categoryId: "royal",
  previewUrl: "https://example.test/clipart/crown.webp",
  mimeType: "image/webp",
  sourceWidthPx: 280,
  sourceHeightPx: 280,
  active: true,
};

const CLIPART_CATEGORY_TEMPLATE: CustomizationTemplate = {
  ...DEFAULT_TEMPLATE,
  layers: DEFAULT_TEMPLATE.layers.map((layer) =>
    layer.id === "badge_shape" && layer.type === "image_shape"
      ? {
          ...layer,
          sourcePolicy: "clipart_category_only" as const,
          clipartCategoryMode: "fixed" as const,
          clipartCategory: { id: "sports", name: "Sports" },
        }
      : layer,
  ),
};

const UPLOAD_OR_CLIPART_TEMPLATE: CustomizationTemplate = {
  ...DEFAULT_TEMPLATE,
  layers: DEFAULT_TEMPLATE.layers.map((layer) =>
    layer.id === "badge_shape" && layer.type === "image_shape"
      ? {
          ...layer,
          sourcePolicy: "upload_or_clipart_category" as const,
          presentation: "source_select" as const,
          clipartCategoryMode: "allow_list" as const,
          allowedClipartCategories: [
            { id: "sports", name: "Sports" },
            { id: "royal", name: "Royal" },
          ],
        }
      : layer,
  ),
};

const UPLOAD_ONLY_TEMPLATE: CustomizationTemplate = {
  ...DEFAULT_TEMPLATE,
  layers: DEFAULT_TEMPLATE.layers.map((layer) =>
    layer.id === "badge_shape" && layer.type === "image_shape"
      ? {
          ...layer,
          sourcePolicy: "upload_only" as const,
          clipartCategoryMode: undefined,
          clipartCategory: null,
          allowedClipartCategories: [],
          clipartAssets: [],
        }
      : layer,
  ),
};

describe("editor-model customization", () => {
  it("separates visual layer stack from shopper form order", () => {
    expect(getVisibleLayers(DEFAULT_TEMPLATE).map((layer) => layer.id)).toEqual([
      "badge_shape",
      "line_1",
      "curved_name",
    ]);
    expect(getOrderedFormFields(DEFAULT_TEMPLATE).map((field) => field.layerId)).toEqual([
      "line_1",
      "badge_shape",
      "curved_name",
    ]);
  });

  it("starts clipart-backed layers without a persisted default selection", () => {
    const values = createDefaultFormValues(CLIPART_CATEGORY_TEMPLATE);
    expect(values.field_badge_shape).toBeNull();
  });

  it("starts upload-or-clipart layers without a persisted default selection", () => {
    const values = createDefaultFormValues(UPLOAD_OR_CLIPART_TEMPLATE);
    expect(values.field_badge_shape).toBeNull();
  });

  it("renders selected clipart values through the image shape runtime", () => {
    const values = createDefaultFormValues(CLIPART_CATEGORY_TEMPLATE);
    values.field_badge_shape = {
      source: "clipart",
      clipartAssetId: "clipart_shield",
      clipartAssetName: "Shield",
      sourceAssetId: "asset_shield",
      previewUrl: "https://example.test/clipart/shield.png",
      mimeType: "image/png",
      sourceWidthPx: 300,
      sourceHeightPx: 300,
      categoryId: "sports",
    };

    const design = buildDesignFromForm({
      template: CLIPART_CATEGORY_TEMPLATE,
      values,
      designId: "clipart_selection_design",
    });

    const imageLayer = design.layers.find((layer) => layer.layerId === "badge_shape");
    expect(imageLayer).toMatchObject({
      type: "image_shape",
      assetId: "asset_shield",
      contentSource: "clipart",
      clipartAssetId: "clipart_shield",
      clipartAssetName: "Shield",
      categoryId: "sports",
    });
  });

  it("does not render a clipart layer when no explicit clipart value is provided", () => {
    const design = buildDesignFromForm({
      template: CLIPART_CATEGORY_TEMPLATE,
      values: { ...createDefaultFormValues(CLIPART_CATEGORY_TEMPLATE), field_badge_shape: null },
      designId: "clipart_default_design",
    });

    expect(design.layers.find((layer) => layer.layerId === "badge_shape")).toBeUndefined();
  });

  it("excludes hidden layers from form order, rendering, and required validation", () => {
    const hiddenTemplate: CustomizationTemplate = {
      ...DEFAULT_TEMPLATE,
      layers: DEFAULT_TEMPLATE.layers.map((layer) =>
        layer.id === "curved_name" ? { ...layer, hidden: true } : layer,
      ),
    };
    const values = createDefaultFormValues(hiddenTemplate);
    values.field_curved_name = { text: "" };

    expect(getOrderedFormFields(hiddenTemplate).map((field) => field.layerId)).not.toContain(
      "curved_name",
    );
    expect(validateCustomizationValues({ template: hiddenTemplate, values }).valid).toBe(true);
    expect(
      buildDesignFromForm({ template: hiddenTemplate, values }).layers.map(
        (layer) => layer.layerId,
      ),
    ).not.toContain("curved_name");
  });
});

describe("dynamic font capabilities", () => {
  const dynamicFonts = [
    {
      id: "inter",
      name: "Inter",
      regularAssetId: "font_inter_regular",
      boldAssetId: "font_inter_bold",
      italicAssetId: null,
      boldItalicAssetId: null,
    },
    {
      id: "missing-regular",
      name: "Missing regular",
      regularAssetId: null,
      boldAssetId: "font_missing_bold",
      italicAssetId: null,
      boldItalicAssetId: null,
    },
  ];

  it("exposes only the uploaded style variants for a dynamic family", () => {
    expect(getFontStyleCapabilities("inter", dynamicFonts)).toEqual({
      usable: true,
      bold: true,
      italic: false,
      boldItalic: false,
    });
    expect(isUsableFontFamily("inter", dynamicFonts)).toBe(true);
    expect(isUsableFontFamily("missing-regular", dynamicFonts)).toBe(false);
    expect(
      getUsableFontOptions(
        [
          { value: "inter", label: "Inter" },
          { value: "missing-regular", label: "Missing regular" },
        ],
        dynamicFonts,
      ),
    ).toEqual([{ value: "inter", label: "Inter" }]);
  });

  it("normalizes unsupported shopper styles to an uploaded variant", () => {
    expect(
      normalizeFontStyle({ fontFamily: "inter", isBold: true, isItalic: true, dynamicFonts }),
    ).toEqual({
      isBold: true,
      isItalic: false,
    });
    expect(
      normalizeFontStyle({ fontFamily: "inter", isBold: false, isItalic: true, dynamicFonts }),
    ).toEqual({
      isBold: false,
      isItalic: false,
    });
    expect(hasAvailableFontFormat(["missing-regular"], dynamicFonts)).toBe(false);
    expect(hasAvailableFontFormat(["inter"], dynamicFonts)).toBe(true);
  });
});

describe("vector CSS clipping", () => {
  it("creates an inline polygon clip path for closed corner-only vectors", () => {
    expect(
      vectorPointsToCssPolygon(
        [
          { id: "top", type: "corner", xRatio: 0.5, yRatio: 0 },
          { id: "right", type: "corner", xRatio: 1, yRatio: 1 },
          { id: "left", type: "corner", xRatio: 0, yRatio: 1 },
        ],
        true,
      ),
    ).toBe("polygon(50.0000% 0.0000%, 100.0000% 100.0000%, 0.0000% 100.0000%)");
  });

  it("keeps SVG clipping for curved or open vectors", () => {
    expect(
      vectorPointsToCssPolygon(
        [
          { id: "start", type: "smooth", xRatio: 0, yRatio: 0 },
          { id: "right", type: "corner", xRatio: 1, yRatio: 0 },
          { id: "bottom", type: "corner", xRatio: 0.5, yRatio: 1 },
        ],
        true,
      ),
    ).toBeNull();
  });

  it("keeps SVG clipping for corner-radius vectors", () => {
    expect(
      vectorPointsToCssPolygon(
        [
          { id: "top", type: "corner", xRatio: 0.5, yRatio: 0, cornerRadius: 0.08 },
          { id: "right", type: "corner", xRatio: 1, yRatio: 1 },
          { id: "left", type: "corner", xRatio: 0, yRatio: 1 },
        ],
        true,
      ),
    ).toBeNull();
  });
});

describe("publish validation", () => {
  it("rejects templates without a background", () => {
    const result = validateTemplateForPublish({ ...DEFAULT_TEMPLATE, background: null });
    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain("BACKGROUND_REQUIRED");
  });

  it("rejects invalid layer and field references", () => {
    const result = validateTemplateForPublish({
      ...DEFAULT_TEMPLATE,
      formFields: [{ ...DEFAULT_TEMPLATE.formFields[0], layerId: "missing_layer" }],
    });
    expect(result.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["FIELD_LAYER_MISSING", "LAYER_FIELD_MISSING"]),
    );
  });

  it("requires path text to be one line", () => {
    const invalidTemplate: CustomizationTemplate = {
      ...DEFAULT_TEMPLATE,
      layers: DEFAULT_TEMPLATE.layers.map((layer) =>
        layer.id === "curved_name" && layer.type === "text"
          ? { ...layer, text: { ...layer.text, maxLines: 2 } }
          : layer,
      ),
    };
    expect(validateTemplateForPublish(invalidTemplate).issues.map((issue) => issue.code)).toContain(
      "TEXT_PATH_REQUIRES_SINGLE_LINE",
    );
  });
});

describe("product-owned customization validation", () => {
  const productCustomization: ProductCustomization = {
    productId: "product_123",
    enabled: true,
    canvasWidthPx: 1200,
    canvasHeightPx: 900,
    layers: DEFAULT_TEMPLATE.layers,
    formFields: DEFAULT_TEMPLATE.formFields,
  };

  it("requires canvas dimensions for publish-ready customization", () => {
    const result = validateProductCustomizationForPublish({
      ...productCustomization,
      canvasWidthPx: null,
      canvasHeightPx: null,
    });

    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain("CANVAS_DIMENSIONS_REQUIRED");
  });

  it("blocks publish when clipart category layers are missing a category", () => {
    const invalidCustomization: ProductCustomization = {
      ...productCustomization,
      layers: CLIPART_CATEGORY_TEMPLATE.layers.map((layer) =>
        layer.id === "badge_shape" && layer.type === "image_shape"
          ? { ...layer, clipartCategory: null }
          : layer,
      ),
      formFields: CLIPART_CATEGORY_TEMPLATE.formFields,
    };

    expect(
      validateProductCustomizationForPublish(invalidCustomization).issues.map(
        (issue) => issue.code,
      ),
    ).toContain("CLIPART_POLICY_INVALID");
  });

  it("blocks publish when allowed-category clipart layers have no categories", () => {
    const invalidCustomization: ProductCustomization = {
      ...productCustomization,
      layers: UPLOAD_OR_CLIPART_TEMPLATE.layers.map((layer) =>
        layer.id === "badge_shape" && layer.type === "image_shape"
          ? {
              ...layer,
              allowedClipartCategories: [],
            }
          : layer,
      ),
      formFields: UPLOAD_OR_CLIPART_TEMPLATE.formFields,
    };

    expect(
      validateProductCustomizationForPublish(invalidCustomization).issues.map(
        (issue) => issue.code,
      ),
    ).toContain("CLIPART_POLICY_INVALID");
  });

  it("rejects fixed clipart as a source policy", () => {
    const invalidCustomization: ProductCustomization = {
      ...productCustomization,
      layers: productCustomization.layers.map((layer) =>
        layer.id === "badge_shape" && layer.type === "image_shape"
          ? { ...layer, sourcePolicy: "fixed_clipart" as never }
          : layer,
      ),
    };

    expect(
      validateProductCustomizationForPublish(invalidCustomization).issues.map(
        (issue) => issue.code,
      ),
    ).toContain("CLIPART_POLICY_INVALID");
  });

  it("accepts customization when form field label has only Vietnamese", () => {
    const validCustomization: ProductCustomization = {
      ...productCustomization,
      formFields: productCustomization.formFields.map((field) => ({
        ...field,
        label: { vi: "Tên nhãn", en: "" },
        placeholder: { vi: "Nhập chữ", en: "" },
        helpText: undefined,
      })),
    };

    const result = validateProductCustomizationForPublish(validCustomization);
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("accepts customization when form field label has only English", () => {
    const validCustomization: ProductCustomization = {
      ...productCustomization,
      formFields: productCustomization.formFields.map((field) => ({
        ...field,
        label: { vi: "", en: "Field Label" },
        placeholder: undefined,
        helpText: { vi: "", en: "Help info" },
      })),
    };

    const result = validateProductCustomizationForPublish(validCustomization);
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("rejects customization when form field label is empty in both locales", () => {
    const invalidCustomization: ProductCustomization = {
      ...productCustomization,
      formFields: productCustomization.formFields.map((field) => ({
        ...field,
        label: { vi: "   ", en: "" },
      })),
    };

    const result = validateProductCustomizationForPublish(invalidCustomization);
    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain("LOCALIZATION_INCOMPLETE");
  });
});

describe("image clipart runtime serialization", () => {
  it("serializes fixed category scope and derived clipart assets for clipart-category layers", () => {
    const layer = CLIPART_CATEGORY_TEMPLATE.layers.find(
      (candidate) => candidate.id === "badge_shape" && candidate.type === "image_shape",
    );
    if (!layer || layer.type !== "image_shape") throw new Error("Missing image shape fixture");

    expect(
      buildRuntimeImageClipartLayer({
        layer,
        fieldId: "field_badge_shape",
        required: true,
        clipartAssets: [STAR_CLIPART, SHIELD_CLIPART, OTHER_CATEGORY_CLIPART],
      }),
    ).toMatchObject({
      sourcePolicy: "clipart_category_only",
      clipartCategoryMode: "fixed",
      clipartCategory: { id: "sports", name: "Sports" },
      allowedClipartCategories: [],
      clipartAssets: [{ id: "clipart_star" }, { id: "clipart_shield" }],
      upload: {
        enabled: false,
        fit: "contain",
        panEnabled: true,
        zoomEnabled: true,
      },
    });
  });

  it("serializes side-by-side presentation for upload-or-clipart layers", () => {
    const layer = UPLOAD_OR_CLIPART_TEMPLATE.layers.find(
      (candidate) => candidate.id === "badge_shape" && candidate.type === "image_shape",
    );
    if (!layer || layer.type !== "image_shape") throw new Error("Missing image shape fixture");

    expect(
      buildRuntimeImageClipartLayer({
        layer: { ...layer, presentation: "side_by_side" },
        fieldId: "field_badge_shape",
        required: true,
        clipartAssets: [STAR_CLIPART, SHIELD_CLIPART, OTHER_CATEGORY_CLIPART],
      }),
    ).toMatchObject({
      sourcePolicy: "upload_or_clipart_category",
      clipartCategoryMode: "allow_list",
      presentation: "side_by_side",
      allowedClipartCategories: [{ id: "sports" }, { id: "royal" }],
      upload: { enabled: true },
    });
  });

  it("filters inactive clipart assets out of the runtime clipart list", () => {
    const layer = CLIPART_CATEGORY_TEMPLATE.layers.find(
      (candidate) => candidate.id === "badge_shape" && candidate.type === "image_shape",
    );
    if (!layer || layer.type !== "image_shape") throw new Error("Missing image shape fixture");

    expect(
      buildRuntimeImageClipartLayer({
        layer,
        fieldId: "field_badge_shape",
        required: true,
        clipartAssets: [STAR_CLIPART, { ...SHIELD_CLIPART, active: false }],
      }).clipartAssets,
    ).toEqual([expect.objectContaining({ id: "clipart_star" })]);
  });
});

describe("clipart value validation", () => {
  it("accepts clipart selections from the configured fixed category", () => {
    const values = createDefaultFormValues(CLIPART_CATEGORY_TEMPLATE);
    values.field_badge_shape = {
      source: "clipart",
      clipartAssetId: "clipart_star",
      clipartAssetName: "Star",
      sourceAssetId: "asset_star",
      previewUrl: "https://example.test/clipart/star.svg",
      mimeType: "image/svg+xml",
      sourceWidthPx: 200,
      sourceHeightPx: 200,
      categoryId: "sports",
    };

    expect(validateCustomizationValues({ template: CLIPART_CATEGORY_TEMPLATE, values }).valid).toBe(
      true,
    );
  });

  it("rejects clipart selections from the wrong category", () => {
    const values = createDefaultFormValues(CLIPART_CATEGORY_TEMPLATE);
    values.field_badge_shape = {
      source: "clipart",
      clipartAssetId: "clipart_crown",
      clipartAssetName: "Crown",
      sourceAssetId: "asset_crown",
      previewUrl: "https://example.test/clipart/crown.webp",
      mimeType: "image/webp",
      sourceWidthPx: 280,
      sourceHeightPx: 280,
      categoryId: "royal",
    };

    expect(
      validateCustomizationValues({ template: CLIPART_CATEGORY_TEMPLATE, values }).issues.map(
        (issue) => issue.code,
      ),
    ).toContain("OPTION_NOT_ALLOWED");
  });

  it("rejects uploads for clipart-only layers", () => {
    const values = createDefaultFormValues(CLIPART_CATEGORY_TEMPLATE);
    values.field_badge_shape = {
      assetId: "upload_logo",
      previewUrl: "https://example.test/uploads/logo.png",
      sourceWidthPx: 800,
      sourceHeightPx: 600,
    };

    expect(
      validateCustomizationValues({ template: CLIPART_CATEGORY_TEMPLATE, values }).issues.map(
        (issue) => issue.code,
      ),
    ).toContain("OPTION_NOT_ALLOWED");
  });

  it("accepts uploads for upload-only layers", () => {
    const values = createDefaultFormValues(UPLOAD_ONLY_TEMPLATE);
    values.field_badge_shape = {
      assetId: "upload_logo",
      previewUrl: "https://example.test/uploads/logo.png",
      sourceWidthPx: 800,
      sourceHeightPx: 600,
      cropScale: 1.15,
      cropXRatio: 0.1,
      cropYRatio: -0.1,
    };

    expect(validateCustomizationValues({ template: UPLOAD_ONLY_TEMPLATE, values }).valid).toBe(
      true,
    );
  });

  it("accepts selected clipart values for upload-or-clipart layers", () => {
    const values = createDefaultFormValues(UPLOAD_OR_CLIPART_TEMPLATE);
    values.field_badge_shape = {
      source: "clipart",
      clipartAssetId: "clipart_shield",
      clipartAssetName: "Shield",
      sourceAssetId: "asset_shield",
      previewUrl: "https://example.test/clipart/shield.png",
      mimeType: "image/png",
      sourceWidthPx: 300,
      sourceHeightPx: 300,
      categoryId: "royal",
    };

    expect(
      validateCustomizationValues({ template: UPLOAD_OR_CLIPART_TEMPLATE, values }).valid,
    ).toBe(true);
  });

  it("keeps snapshot-friendly clipart metadata on rendered design layers", () => {
    const values = createDefaultFormValues(CLIPART_CATEGORY_TEMPLATE);
    values.field_badge_shape = {
      source: "clipart",
      clipartAssetId: "clipart_star",
      clipartAssetName: "Star",
      sourceAssetId: "asset_star",
      previewUrl: "https://example.test/clipart/star.svg",
      mimeType: "image/svg+xml",
      sourceWidthPx: 200,
      sourceHeightPx: 200,
      categoryId: "sports",
    };

    const design = buildDesignFromForm({
      template: CLIPART_CATEGORY_TEMPLATE,
      values,
      designId: "snapshot_metadata_design",
    });

    expect(design.layers.find((layer) => layer.layerId === "badge_shape")).toMatchObject({
      type: "image_shape",
      contentSource: "clipart",
      clipartAssetId: "clipart_star",
      clipartAssetName: "Star",
      mimeType: "image/svg+xml",
      categoryId: "sports",
    });
  });
});

describe("geometry helpers", () => {
  it("converts between background pixels and normalized geometry", () => {
    const background = DEFAULT_TEMPLATE.background;
    if (!background) throw new Error("Missing background fixture");

    const geometry = pixelRectToLayerGeometry({
      xPx: 180,
      yPx: 270,
      widthPx: 360,
      heightPx: 180,
      background,
    });
    expect(geometry).toMatchObject({
      xRatio: 0.4,
      yRatio: 0.4,
      widthRatio: 0.4,
      heightRatio: 0.2,
    });

    const rect = layerGeometryToPixels({ geometry, background });
    expect(rect.xPx).toBeCloseTo(180);
    expect(rect.yPx).toBeCloseTo(270);
    expect(rect.widthPx).toBeCloseTo(360);
    expect(rect.heightPx).toBeCloseTo(180);
  });

  it("calculates visual bounding box and converts back without drift for text layers", () => {
    const background = DEFAULT_TEMPLATE.background;
    if (!background) throw new Error("Missing background fixture");

    const textLayer = DEFAULT_TEMPLATE.layers.find((l) => l.type === "text")!;
    const rect = getLayerPixelRect({ layer: textLayer, background });

    // Visual height must equal lines * fontSize * 1.35
    const expectedHeight = getLayerVisualHeightPx(textLayer, background);
    expect(rect.heightPx).toBe(expectedHeight);
    expect(rect.yPx).toBeCloseTo(
      textLayer.geometry.yRatio * background.heightPx - expectedHeight / 2,
    );

    // Editing X should not shift Y
    const updatedRect = { ...rect, xPx: rect.xPx + 50 };
    const nextGeometry = layerPixelRectToGeometry({
      rect: updatedRect,
      layer: textLayer,
      background,
    });

    expect(nextGeometry.yRatio).toBeCloseTo(textLayer.geometry.yRatio, 5);
    expect(nextGeometry.heightRatio).toBeUndefined();
  });

  it("keeps cover image pan values within the normalized crop range", () => {
    const cropPan = getCropPanFromImagePosition({
      imageXPx: -130,
      imageYPx: -120,
      frameWidthPx: 200,
      frameHeightPx: 200,
      imageWidthPx: 320,
      imageHeightPx: 280,
    });

    expect(cropPan.cropXRatio).toBeGreaterThanOrEqual(-1);
    expect(cropPan.cropXRatio).toBeLessThanOrEqual(1);
    expect(cropPan.cropYRatio).toBeGreaterThanOrEqual(-1);
    expect(cropPan.cropYRatio).toBeLessThanOrEqual(1);
  });

  it("returns a path clip for decorative shapes", () => {
    expect(getShapeClipPath({ shape: "heart", widthPx: 200, heightPx: 160 })).toContain("path(");
    expect(getShapeClipPath({ shape: "star", widthPx: 200, heightPx: 160 })).toContain("polygon(");
    expect(getShapeClipPath({ shape: "circle", widthPx: 200, heightPx: 200 })).toContain(
      "ellipse(100 100 100 100)",
    );
    expect(getShapeClipPath({ shape: "rounded_rectangle", widthPx: 200, heightPx: 100 })).toContain(
      "roundRect(0 0 200 100 12)",
    );
    expect(getShapeClipPath({ shape: "rectangle", widthPx: 200, heightPx: 100 })).toBe(
      "rect(0 0 200 100)",
    );
  });

  it("returns valid SVG clip elements from getShapeSvgClip", () => {
    expect(getShapeSvgClip({ shape: "circle", widthPx: 200, heightPx: 200 })).toBe(
      '<ellipse cx="100" cy="100" rx="100" ry="100" />',
    );
    expect(getShapeSvgClip({ shape: "rounded_rectangle", widthPx: 200, heightPx: 100 })).toBe(
      '<rect width="200" height="100" rx="12" ry="12" />',
    );
    expect(getShapeSvgClip({ shape: "rectangle", widthPx: 200, heightPx: 100 })).toBe(
      '<rect width="200" height="100" />',
    );
    expect(getShapeSvgClip({ shape: "star", widthPx: 200, heightPx: 200 })).toContain(
      "<polygon points=",
    );
    expect(getShapeSvgClip({ shape: "heart", widthPx: 200, heightPx: 200 })).toContain("<path d=");
  });
});

describe("text fitting and paths", () => {
  const lineLayer = DEFAULT_TEMPLATE.layers.find(
    (layer): layer is TextEditorLayer => layer.id === "line_1",
  );
  if (!lineLayer) throw new Error("Missing text fixture");

  it("reduces font size to fit available width", () => {
    const fitted = fitTextToLayer({
      layer: lineLayer,
      value: { text: "CHAMPION 2026" },
      availableWidthPx: 100,
      measure: (text, size) => text.length * size * 0.55,
    });
    expect(fitted.fontSizePt).toBeLessThan(lineLayer.text.maxFontSizePt);
    expect(fitted.trimmed).toBe(false);
  });

  it("keeps fixed-size text intact when its measured glyphs fit the layer", () => {
    const fixedSizeLayer: TextEditorLayer = {
      ...lineLayer,
      text: {
        ...lineLayer.text,
        minFontSizePt: 26,
        maxFontSizePt: 26,
      },
    };
    const text = "123456789012345678901234";
    const fitted = fitTextToLayer({
      layer: fixedSizeLayer,
      value: { text },
      availableWidthPx: 333,
      measure: (value, size) => value.length * size * 0.5,
    });

    expect(fitted).toMatchObject({ text, fontSizePt: 26, trimmed: false });
  });

  it("normalizes closed ellipse text paths and fits against path length", () => {
    const path = normalizeTextPath({
      type: "closed_ellipse",
      bounds: { xRatio: 2, yRatio: -1, widthRatio: 3, heightRatio: 0 },
      startAngleDeg: 180,
      direction: "sideways" as "clockwise",
      placement: "below_path",
    });
    expect(path.type === "closed_ellipse" ? path.bounds : null).toEqual({
      xRatio: 1,
      yRatio: 0,
      widthRatio: 1,
      heightRatio: 0.05,
    });

    const closedLayer: TextEditorLayer = {
      ...lineLayer,
      geometry: { ...lineLayer.geometry, heightRatio: 0.2 },
      text: {
        ...lineLayer.text,
        path: {
          type: "closed_ellipse",
          bounds: { xRatio: 0.5, yRatio: 0.5, widthRatio: 1, heightRatio: 1 },
          startAngleDeg: 180,
          direction: "clockwise",
          placement: "over_path",
        },
      },
    };
    expect(
      getTextPathLengthPx({ path: closedLayer.text.path, widthPx: 200, heightPx: 100 }),
    ).toBeGreaterThan(450);
    const fitted = fitTextToLayer({
      layer: closedLayer,
      value: { text: "AAA\nBBB" },
      availableWidthPx: 200,
      availableHeightPx: 100,
      measure: (text, size) => text.length * size,
    });
    expect(fitted.text).toBe("AAA");
    expect(fitted.trimmed).toBe(false);
  });

  it("builds SVG path data for text paths", () => {
    expect(
      getTextPathSvgD({ path: { type: "arc_up", curveAmount: 0.5 }, widthPx: 200, heightPx: 60 }),
    ).toContain("Q 100");
    expect(
      getTextPathSvgD({
        path: {
          type: "custom",
          points: [
            { id: "p1", xRatio: 0, yRatio: 0.5, outHandle: { xRatio: 0.25, yRatio: -0.25 } },
            { id: "p2", xRatio: 1, yRatio: 0.5, inHandle: { xRatio: -0.25, yRatio: -0.25 } },
          ],
        },
        widthPx: 200,
        heightPx: 60,
      }),
    ).toContain("C 50 15 150 15 200 30");
  });

  it("anchors closed ellipse path alignment at the start angle", () => {
    const closedPath = {
      type: "closed_ellipse" as const,
      bounds: { xRatio: 0.5, yRatio: 0.5, widthRatio: 1, heightRatio: 1 },
      startAngleDeg: 90,
      direction: "clockwise" as const,
      placement: "over_path" as const,
    };
    expect(
      getTextPathRenderAttributes({ path: closedPath, align: "left", widthPx: 200, heightPx: 200 }),
    ).toMatchObject({
      textAnchor: "start",
      startOffset: "0",
    });
    expect(
      getTextPathRenderAttributes({
        path: closedPath,
        align: "center",
        widthPx: 200,
        heightPx: 200,
        textWidthPx: 100,
      }),
    ).toMatchObject({
      textAnchor: "middle",
      startOffset: "50%",
      pathStartAngleDeg: -90,
    });
  });

  it("resolves font variant accurately when bold or italic formatting is applied", () => {
    const layer: TextEditorLayer = {
      id: "text_1",
      name: "Text",
      type: "text",
      hidden: false,
      locked: false,
      zIndex: 1,
      geometry: { xRatio: 0.5, yRatio: 0.5, widthRatio: 0.8, rotationDeg: 0 },
      text: {
        path: { type: "straight" },
        sampleText: "Hello",
        minFontSizePt: 10,
        maxFontSizePt: 30,
        maxLines: 1,
        colorPolicy: { mode: "fixed", color: "#000000" },
        fontPolicy: { mode: "fixed", fontId: "sans" },
        formatPolicy: { mode: "fixed", isBold: true, isItalic: false },
        alignPolicy: { mode: "fixed", align: "center" },
      },
    };

    const fitted = fitTextToLayer({
      layer,
      value: { text: "Hello", isBold: true },
      availableWidthPx: 300,
    });
    expect(fitted.fontId).toBe("sans-bold");
    expect(fitted.isBold).toBe(true);
  });

  it("resolves localized text input correctly for both string and object shapes", () => {
    expect(resolveLocalizedInput("Simple String")).toBe("Simple String");
    expect(resolveLocalizedInput({ vi: "Tiếng Việt", en: "English" }, "vi")).toBe("Tiếng Việt");
    expect(resolveLocalizedInput({ vi: "Tiếng Việt", en: "English" }, "en")).toBe("English");
    expect(resolveLocalizedInput({ vi: "Tiếng Việt", en: "English" })).toBe("Tiếng Việt");
    expect(resolveLocalizedInput({ vi: "", en: "Only English" }, "vi")).toBe("Only English");
    expect(resolveLocalizedInput({ vi: "", en: "Only English" })).toBe("Only English");
    expect(resolveLocalizedInput(null)).toBe("");
    expect(resolveLocalizedInput(undefined)).toBe("");
    expect(resolveLocalizedInput({} as any)).toBe("");
  });

  it("preserves flipHorizontal and flipVertical in runtime text layers", () => {
    const template: CustomizationTemplate = {
      id: "tpl_flip",
      productId: "prod_1",
      name: "Trophy Flip Test",
      revision: 1,
      status: "published",
      background: {
        assetId: "bg_1",
        previewUrl: "https://example.test/bg.png",
        widthPx: 1000,
        heightPx: 1000,
      },
      layers: [
        {
          id: "txt_flipped",
          name: "Reverse Inscription",
          type: "text",
          hidden: false,
          locked: false,
          zIndex: 1,
          geometry: { xRatio: 0.5, yRatio: 0.5, widthRatio: 0.5, rotationDeg: 45 },
          text: {
            sampleText: "Champion 2026",
            minFontSizePt: 12,
            maxFontSizePt: 36,
            maxLines: 1,
            path: { type: "straight" },
            alignPolicy: { mode: "fixed", align: "center" },
            colorPolicy: { mode: "fixed", color: "#000000" },
            fontPolicy: { mode: "fixed", fontId: "inter" },
            formatPolicy: { mode: "fixed", isBold: false, isItalic: false },
            flipHorizontal: true,
            flipVertical: false,
          },
        },
      ],
      formFields: [
        {
          id: "field_txt",
          layerId: "txt_flipped",
          label: "Inscription",
          required: true,
          order: 0,
        },
      ],
    };

    const design = buildDesignFromForm({
      template,
      values: {
        field_txt: { text: "Champion 2026" },
      },
    });

    expect(design.layers).toHaveLength(1);
    const runtimeLayer = design.layers[0];
    expect(runtimeLayer.type).toBe("text");
    if (runtimeLayer.type === "text") {
      expect(runtimeLayer.flipHorizontal).toBe(true);
      expect(runtimeLayer.flipVertical).toBe(false);
      expect(runtimeLayer.geometry.rotationDeg).toBe(45);
    }
  });

  it("validates shopper custom colors against allowCustomColor policy", () => {
    const baseTemplate: CustomizationTemplate = {
      id: "tpl_color_test",
      productId: "1",
      name: "Color test",
      revision: 1,
      status: "draft",
      background: {
        assetId: "bg_1",
        contentUrl: "/bg.png",
        previewUrl: "/bg.png",
        widthPx: 600,
        heightPx: 600,
      },
      layers: [
        {
          id: "layer_text",
          name: "Text Layer",
          type: "text",
          hidden: false,
          locked: false,
          zIndex: 1,
          geometry: {
            xRatio: 0.1,
            yRatio: 0.1,
            widthRatio: 0.8,
            heightRatio: 0.2,
            rotationDeg: 0,
          },
          text: {
            path: { type: "straight" },
            sampleText: "Sample",
            minFontSizePt: 10,
            maxFontSizePt: 24,
            maxLines: 1,
            colorPolicy: {
              mode: "shopper_selectable",
              defaultColor: "#000000",
              options: [
                { value: "#000000", label: "Black" },
                { value: "#ffffff", label: "White" },
              ],
              allowCustomColor: false,
            },
            fontPolicy: { mode: "fixed", fontId: "sans" },
            formatPolicy: { mode: "fixed", isBold: false, isItalic: false },
            alignPolicy: { mode: "fixed", align: "center" },
          },
        },
      ],
      formFields: [
        {
          id: "field_text",
          layerId: "layer_text",
          label: "Text",
          required: true,
          order: 0,
        },
      ],
    };

    // When allowCustomColor is false, custom color is rejected
    const rejected = validateCustomizationValues({
      template: baseTemplate,
      values: {
        field_text: { text: "Hello", color: "#ff0000" },
      },
    });
    expect(rejected.valid).toBe(false);
    expect(rejected.issues.map((i) => i.code)).toContain("OPTION_NOT_ALLOWED");

    // When preset color is used, validation passes
    const presetValid = validateCustomizationValues({
      template: baseTemplate,
      values: {
        field_text: { text: "Hello", color: "#ffffff" },
      },
    });
    expect(presetValid.valid).toBe(true);

    // When allowCustomColor is true, custom color is accepted
    const baseTextLayer = baseTemplate.layers[0];
    if (baseTextLayer.type !== "text") throw new Error("expected a text layer");
    const customAllowedTemplate: CustomizationTemplate = {
      ...baseTemplate,
      layers: [
        {
          ...baseTextLayer,
          text: {
            ...baseTextLayer.text,
            colorPolicy: {
              mode: "shopper_selectable",
              defaultColor: "#000000",
              options: [{ value: "#000000", label: "Black" }],
              allowCustomColor: true,
            },
          },
        },
      ],
    };

    const accepted = validateCustomizationValues({
      template: customAllowedTemplate,
      values: {
        field_text: { text: "Hello", color: "#ff0000" },
      },
    });
    expect(accepted.valid).toBe(true);
  });
});

describe("default font family ids", () => {
  it("reserves sans, serif and script regardless of casing and spacing", () => {
    for (const id of ["sans", "serif", "script", "Sans", " SCRIPT "]) {
      expect(isDefaultFontFamilyId(id), id).toBe(true);
    }
  });

  it("does not reserve uploaded font ids", () => {
    for (const id of ["champion-serif", "sans-extra", "constructor", ""]) {
      expect(isDefaultFontFamilyId(id), id).toBe(false);
    }
  });
});

describe("unavailable font families", () => {
  const champion = {
    id: "champion-serif",
    name: "Champion Serif",
    regularAssetId: "font_regular",
    boldAssetId: null,
    italicAssetId: null,
    boldItalicAssetId: null,
  };

  it("always treats the default font families as available", () => {
    expect(getUnavailableFontFamilyIds(["sans", "serif", "script"])).toEqual([]);
  });

  it("reports an uploaded font that was deleted, once", () => {
    expect(getUnavailableFontFamilyIds(["champion-serif", "sans", "champion-serif"], [])).toEqual([
      "champion-serif",
    ]);
  });

  it("treats an uploaded font as available while it has a regular file", () => {
    expect(getUnavailableFontFamilyIds(["champion-serif"], [champion])).toEqual([]);
    expect(
      getUnavailableFontFamilyIds(["champion-serif"], [{ ...champion, regularAssetId: null }]),
    ).toEqual(["champion-serif"]);
  });
});

describe("default font family styles", () => {
  it("offers all four styles for sans and serif", () => {
    for (const family of ["sans", "serif"]) {
      expect(getFontStyleCapabilities(family), family).toEqual({
        usable: true,
        bold: true,
        italic: true,
        boldItalic: true,
      });
    }
  });

  it("offers only the regular style for script", () => {
    expect(getFontStyleCapabilities("script")).toEqual({
      usable: true,
      bold: false,
      italic: false,
      boldItalic: false,
    });
    expect(normalizeFontStyle({ fontFamily: "script", isBold: true, isItalic: true })).toEqual({
      isBold: false,
      isItalic: false,
    });
  });

  it("resolves each style to its own file", () => {
    expect(FONT_FILES[resolveFontVariant("sans", true, true)]).toBe("Sans-BoldItalic.ttf");
    expect(FONT_FILES[resolveFontVariant("serif", false, true)]).toBe("Serif-Italic.ttf");
    expect(FONT_FILES[resolveFontVariant("script", true, true)]).toBe("ScriptElegant.ttf");
  });
});
