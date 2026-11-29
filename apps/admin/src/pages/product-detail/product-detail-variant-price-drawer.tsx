import { Button, Drawer, Input, Text } from "@medusajs/ui";

export type VariantPriceRow = {
  id: number;
  title: string;
  /** Giá hiển thị — shown on the storefront only. */
  priceAmount: string;
  /** Giá tham chiếu — base of the checkout price; empty = "Liên hệ". */
  referencePriceAmount: string;
};

type VariantPriceDrawerProps = {
  open: boolean;
  rows: VariantPriceRow[];
  isSaving: boolean;
  onOpenChange: (open: boolean) => void;
  onRowsChange: (rows: VariantPriceRow[]) => void;
  onSave: () => void;
};

/** Batch editor for the display price and reference price of every variant. */
export function VariantPriceDrawer({
  open,
  rows,
  isSaving,
  onOpenChange,
  onRowsChange,
  onSave,
}: VariantPriceDrawerProps) {
  const updateRow = (index: number, field: "priceAmount" | "referencePriceAmount", value: string) =>
    onRowsChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, [field]: value } : row)));

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Sửa giá</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Text size="small" className="text-ui-fg-subtle">
            Giá hiển thị chỉ hiện ở trang sản phẩm và danh sách. Giá tham chiếu dùng để tính giá checkout theo Bảng giá;
            để trống thì sản phẩm hiện "Liên hệ" và không đặt hàng trực tuyến được.
          </Text>
          <div className="hidden gap-3 md:grid md:grid-cols-[1fr_150px_150px]">
            <Text size="xsmall" weight="plus" className="text-ui-fg-muted">
              Phiên bản
            </Text>
            <Text size="xsmall" weight="plus" className="text-ui-fg-muted">
              Giá hiển thị
            </Text>
            <Text size="xsmall" weight="plus" className="text-ui-fg-muted">
              Giá tham chiếu
            </Text>
          </div>
          {rows.map((row, index) => (
            <div key={row.id} className="grid gap-3 md:grid-cols-[1fr_150px_150px]">
              <div className="flex items-center">
                <Text size="small" weight="plus">
                  {row.title}
                </Text>
              </div>
              <Input
                aria-label={`Giá hiển thị — ${row.title}`}
                value={row.priceAmount}
                onChange={(event) => updateRow(index, "priceAmount", event.target.value)}
                placeholder="Giá hiển thị"
                type="number"
                min="0"
              />
              <Input
                aria-label={`Giá tham chiếu — ${row.title}`}
                value={row.referencePriceAmount}
                onChange={(event) => updateRow(index, "referencePriceAmount", event.target.value)}
                placeholder="Giá tham chiếu"
                type="number"
                min="0"
              />
            </div>
          ))}
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button variant="secondary" disabled={isSaving}>
              Cancel
            </Button>
          </Drawer.Close>
          <Button onClick={onSave} isLoading={isSaving}>
            Lưu giá
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  );
}
