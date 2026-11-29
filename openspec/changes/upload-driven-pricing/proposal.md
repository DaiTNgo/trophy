## Why

Giá bán của luồng bán hàng tự động phụ thuộc vào tổng số lượng đơn, thời gian sản xuất khách chọn, vùng giao hàng (theo xã/phường) và hệ số mùa vụ. Hiện tại checkout chỉ dùng `priceAmount` cố định của variant, địa chỉ là text tự do nên không xác định được vùng, và bảng tham số chỉ nằm trong file Excel ngoài hệ thống. Cần đưa tham số vào hệ thống qua template xlsx để vận hành tự cập nhật (tải về → sửa → upload → duyệt) thay vì hardcode.

## What Changes

- Thêm **Bảng giá** (pricing table) quản lý qua file xlsx: ô hệ số mùa vụ + bảng hệ số theo `nhóm số lượng × khoảng ngày sản xuất × vùng`. Danh sách vùng do các cột `REGION_<CODE>` của file định nghĩa.
- Thêm **Phân vùng xã** (ward zoning) quản lý qua file xlsx riêng: danh mục tỉnh/xã (mã GSO, danh mục sau sáp nhập) và vùng của từng xã.
- Template dùng quy ước mã cột `Nhãn tùy ý [MA_MAY]`; parser nhận diện cột theo mã, không theo vị trí. Hệ số nhập dạng số phần trăm (`210` = 210%), lưu nội bộ dạng basis point số nguyên.
- Luồng phiên bản: tải về dữ liệu đang áp dụng → admin upload → validate toàn file → xem diff → super-admin duyệt/từ chối (super-admin upload thì áp dụng ngay) → lịch sử phiên bản + rollback (qua duyệt).
- Thêm API báo giá checkout: tính đơn giá = `round1000(referencePriceAmount × hệ số[nhóm SL theo tổng SL đơn, khoảng ngày, vùng] × hệ số mùa vụ)`, cộng VAT theo `vatRate` của variant. Trả `contact_required` với lý do `quantity_exceeds_limit` | `region_not_served` khi không bán tự động được.
- **BREAKING** Checkout: địa chỉ giao hàng đổi từ text tự do sang chọn Tỉnh → Xã từ dữ liệu Phân vùng xã; thêm bước chọn thời gian sản xuất; đơn giá đơn hàng tính theo công thức (không còn dùng `priceAmount`), tổng đơn có VAT; đơn lưu snapshot báo giá.
- **BREAKING** `priceAmount` trở thành "Giá hiển thị" (chỉ hiển thị ở PDP/listing); `referencePriceAmount` là "Giá tham chiếu" dùng để tính tiền. Giỏ hàng chỉ hiển thị số lượng, không hiển thị tổng tiền.
- Màn admin mới: Settings → "Bảng giá & phân vùng" (2 tab), có badge chờ duyệt.
- Dữ liệu khởi tạo: nạp từ `docs/Tham số tính giá luồng bán hàng tự động.xlsx - Sheet2.csv` và `docs/DS xã-phường 5-11-26.xls` (Đặc khu Cô Tô `07192` → vùng tỉnh còn lại).
- Không đổi: form Liên hệ giữ nguyên danh sách `MISA_PROVINCES` và luồng web-to-lead MISA.

## Capabilities

### New Capabilities
- `pricing-config-templates`: Định dạng 2 template xlsx (Bảng giá, Phân vùng xã), quy ước mã cột, quy tắc parse và validate (kể cả ràng buộc chéo giữa 2 file), export dữ liệu đang áp dụng.
- `pricing-config-versioning`: Upload, diff, duyệt/từ chối bởi super-admin, lịch sử phiên bản, rollback, quyền admin/super-admin.
- `checkout-quote`: Công thức tính giá, chọn nhóm số lượng/khoảng ngày/vùng, VAT, làm tròn, các trạng thái `contact_required`, snapshot báo giá vào đơn, đơn giá gửi MISA.
- `checkout-address-zoning`: Chọn Tỉnh → Xã ở checkout từ dữ liệu Phân vùng xã, chọn khoảng thời gian sản xuất (khóa khoảng có hệ số 0), hiển thị giỏ hàng chỉ số lượng.

### Modified Capabilities
<!-- openspec/specs/ hiện chưa có spec nào được archive; không có delta. -->

## Impact

- **Backend** (`apps/backend`): bảng mới trong `src/db/schema.ts` (phiên bản cấu hình giá/phân vùng), lib parse/serialize xlsx + tính giá, route admin `pricing-config` (Hono RPC), route storefront báo giá + danh mục tỉnh/xã, sửa `routes/storefront/orders.ts` (đơn giá, VAT, snapshot), `lib/misa.ts` (đơn giá đã tính), seed script.
- **Admin** (`apps/admin`): trang Settings mới, đổi nhãn "Giá" → "Giá hiển thị", "Giá tham chiếu".
- **Storefront** (`apps/storefront`): checkout (combobox Tỉnh/Xã, chọn thời gian sản xuất, tổng có VAT, UI liên hệ), cart (bỏ tổng tiền), locale vi/en.
- **Dependency mới**: `exceljs` (MIT — kiểm tra lại bằng `npm view exceljs license` trước khi cài). Đọc `.xls` cũ chỉ cần cho seed một lần → chuyển sẵn sang xlsx/CSV trong repo thay vì thêm parser `.xls`.
- Schema đổi → `pnpm --filter backend db:push`, không thêm migration.
