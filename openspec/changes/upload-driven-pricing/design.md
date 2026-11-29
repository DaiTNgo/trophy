## Context

- `product_variants` đã có `priceAmount`, `referencePriceAmount`, `vatRate` (`'0%' | '5%' | '8%' | '10%' | 'KCT' | null`, xem `apps/backend/src/lib/vat-rate.ts`).
- `routes/storefront/orders.ts` hiện lấy `unitPrice = variant.priceAmount`, `totalAmount = subtotalAmount` (không cộng VAT); `priceAmount = null` nghĩa là "giá liên hệ".
- Checkout storefront nhận `ward`/`province` dạng text tự do, ghép vào `line1`.
- Tham số gốc (CSV): giá TC 200.000 ₫ mẫu, hệ số theo 4 nhóm SL (1–10, 11–25, 26–50, 51–100) × 3 khoảng ngày × 4 vùng; `0%` = không phục vụ; >100 = liên hệ. Danh sách xã: 3.321 xã, 34 tỉnh (danh mục sau sáp nhập, mã GSO), mỗi xã đánh `x` ở 1 trong 4 cột vùng (1 dòng lỗi: Cô Tô).
- Repo đang dev mode: không viết migration, dùng `db:push`; route mới phải dùng Hono RPC + `c.json(payload, status)`.

## Goals / Non-Goals

**Goals:**
- Vận hành tự thay đổi hệ số / phân vùng bằng file xlsx, có duyệt và rollback.
- Giá checkout tính deterministic ở backend, số nguyên, có snapshot.
- Parser chịu được thao tác Excel thông thường (đổi nhãn, đổi thứ tự cột, mã xã mất số 0).

**Non-Goals:**
- Bảng giá riêng theo sản phẩm/danh mục (chỉ 1 bảng toàn cục).
- Hệ số mùa vụ theo khoảng ngày (chỉ 1 ô).
- Phí vận chuyển riêng, ngày giao hàng, ngày làm việc/lễ.
- Thay đổi form Liên hệ / `MISA_PROVINCES`.
- Thông báo email cho bản chờ duyệt.

## Decisions

### D1. Hai file độc lập, nối nhau bằng mã vùng
Bảng giá và Phân vùng xã là 2 "config kind" (`pricing_table`, `ward_zoning`) với lịch sử phiên bản riêng. Mã vùng (`NOI_THANH`, …) do các cột `REGION_<CODE>` của Bảng giá định nghĩa; cột `REGION` của file xã phải tham chiếu mã đang tồn tại.
*Thay thế đã cân nhắc:* 1 file nhiều sheet — đơn giản thao tác nhưng mỗi lần sửa hệ số phải upload lại 3.321 dòng xã và rollback dính chùm.

### D2. Quy ước mã cột `Nhãn [CODE]`
Header được nhận diện bằng regex `\[([A-Z][A-Z0-9_]{1,40})\]\s*$` trên text ô (đã trim, gộp xuống dòng). Nhãn bị bỏ qua; ô chỉ có `[CODE]` vẫn hợp lệ. Dòng header là dòng đầu tiên (từ trên xuống) chứa ≥1 mã hợp lệ. Thiếu mã bắt buộc / trùng mã / mã lạ → lỗi.
Ô hệ số mùa vụ: ô bất kỳ phía trên dòng header có mã `[SEASON_FACTOR]`, giá trị ở ô ngay bên phải.
*Thay thế:* dựa vào vị trí cột (vỡ khi chèn cột), dòng mã ẩn (khó thấy khi admin sửa), dấu `()`/`-` (xung đột với nhãn tiếng Việt).

Mã cột:
- Bảng giá: `QTY_MIN`, `QTY_MAX`, `DAYS_MIN`, `DAYS_MAX`, `REGION_<CODE>` (≥1), `SEASON_FACTOR` (ô đơn).
- Phân vùng xã: `WARD_CODE`, `WARD_NAME`, `WARD_LEVEL`, `PROVINCE_CODE`, `PROVINCE_NAME`, `REGION`.

### D3. Hệ số: nhập số phần trăm, lưu basis point
Ô là số thường (`210` = 210%, `0` = không phục vụ), tối đa 2 chữ số thập phân, không âm. Giá trị trong (0, 10) bị từ chối (nghi nhập kiểu `2.1`). Ô text → lỗi. Lưu `bps = round(value × 100)` (số nguyên, `210` → `21000`).
Tính giá bằng BigInt/số nguyên: `unit = roundTo1000(ref × regionBps × seasonBps / 10^8)` (round half up). Tránh lỗi float (`200000 * 1.1`).

### D4. Lưu trữ: snapshot JSON theo phiên bản
Bảng `pricing_config_versions`: `id, kind ('pricing_table'|'ward_zoning'), status ('pending'|'active'|'superseded'|'rejected'), payload_json (dữ liệu đã chuẩn hoá), source_file_key (file gốc trong storage), uploaded_by, uploaded_at, reviewed_by, reviewed_at, review_note, restored_from_version_id`. Ràng buộc: tối đa 1 `active` và 1 `pending` mỗi kind (partial unique index).
Payload Bảng giá nhỏ (~15 dòng) → đọc toàn bộ. Payload xã (~3.3k dòng) → cache in-memory theo `version id` ở backend; endpoint storefront trả danh mục tỉnh, và xã theo tỉnh.
*Thay thế:* bảng quan hệ chuẩn hoá (wards, pricing_rows) — phức tạp hơn cho diff/rollback, không cần cho volume này.

### D5. Luồng duyệt
- Admin upload → validate → nếu lỗi trả danh sách lỗi `{sheet,row,column,code,message}`, không lưu. Nếu hợp lệ → tạo `pending` (thay bản pending cũ, bản cũ → `rejected` với note "replaced"). Response kèm diff so với `active`.
- Super-admin upload → validate → active ngay (bản active cũ → `superseded`).
- Duyệt: validate lại (kể cả ràng buộc chéo với `active` của kind kia) trong transaction; fail → trả lỗi, giữ pending.
- Rollback: tạo bản mới copy payload của version cũ (`restored_from_version_id`), đi qua cùng luồng (admin → pending, super-admin → active).
- Ràng buộc chéo: activate Bảng giá bỏ mất mã vùng đang được xã dùng → từ chối kèm số xã; activate Phân vùng xã dùng mã vùng không có trong Bảng giá active → từ chối kèm dòng.

### D6. Validate Bảng giá
- Nhóm SL (`QTY_MIN..QTY_MAX`, inclusive, `QTY_MAX` trống = vô hạn) liên tục bắt đầu từ 1, không chồng lấn, không hở. Các dòng cùng (QTY_MIN, QTY_MAX) là 1 nhóm.
- Trong mỗi nhóm: khoảng ngày bắt đầu từ 1, liền mạch, không chồng lấn, dòng cuối có `DAYS_MAX` trống.
- Theo CSV gốc, nhóm cuối là 51–100; SL > max của nhóm cuối có `QTY_MAX` → `quantity_exceeds_limit`. (Nhóm cuối được phép có `QTY_MAX`.)

### D7. Báo giá & order
- `POST /api/storefront/checkout/quote` body `{ items: [{variantId, quantity}], wardCode, daysOptionKey? }` → trả:
  - `region`, `quantityBand`, `daysOptions: [{key, daysMin, daysMax, totalAmount}]` (chỉ trả các khoảng có hệ số > 0),
  - nếu chọn được: `status: "ok"`, từng line `{unitPriceAmount, lineSubtotalAmount, vatRate, vatAmount}`, `subtotalAmount`, `vatAmount`, `totalAmount`, `pricingVersionId`, `zoningVersionId`;
  - `status: "contact_required", reason: "quantity_exceeds_limit" | "region_not_served"`;
  - lỗi validate 422: `ward_unknown`, `days_option_unavailable`, `variant_unpurchasable` (thiếu giá TC).
- `daysOptionKey` = `"<daysMin>-<daysMax|inf>"` (ổn định, sinh từ dữ liệu).
- Tạo đơn tính lại báo giá server-side (không tin client), lưu: `unitPriceAmount`, `lineSubtotalAmount`, order `vatAmount`, `totalAmount = subtotal + vat`, và `quote_snapshot_json` (versions, region, ward, quantity band, days range, coefficient bps, season bps, reference price per line).
- VAT: `'0%'|'KCT'|null` → 0; còn lại theo %; VAT từng line = `round(lineSubtotal × rate)`, tổng VAT = tổng các line. MISA nhận `price` = đơn giá đã tính, `tax` như hiện tại.

### D8. Template & seed
- Export = dữ liệu `active` (hoặc dữ liệu mặc định từ seed nếu chưa có), sheet dữ liệu + sheet `Hướng dẫn` (parser bỏ qua sheet không có header mã). Cột mã định dạng Text; cột `REGION` có data validation list các mã vùng active.
- Parser chuẩn hoá `WARD_CODE` padStart 5, `PROVINCE_CODE` padStart 2, trim tên (file gốc có tên chứa `\n`).
- Seed: chuyển 2 file trong `docs/` thành 2 file xlsx theo template (commit vào `apps/backend/seed/pricing/`), script `seed:pricing` import như super-admin upload. Không thêm parser `.xls` vào runtime.

### D9. Thư viện
`exceljs` (MIT) cho đọc/ghi xlsx ở backend. Chạy server-side, admin chỉ upload/download file.

## Risks / Trade-offs

- [Upload Phân vùng xã sai làm khách đang checkout mất xã] → quote trả `ward_unknown` 422, UI yêu cầu chọn lại địa chỉ.
- [Đổi bảng giá giữa lúc khách xem báo giá và đặt đơn] → đơn tính lại khi submit; nếu tổng khác báo giá client gửi lên → trả 409 `quote_changed` để UI hiển thị giá mới.
- [`exceljs` nặng ~ vài MB] → chỉ backend dùng; chấp nhận.
- [Excel tự đổi số thành ngày / mã mất số 0] → định dạng Text trong template + chuẩn hoá khi parse + lỗi rõ ràng.
- [Sản phẩm "giá liên hệ" hiện có (priceAmount null) nhưng đã có giá TC sẽ trở thành mua được] → theo D10; admin rà lại giá tham chiếu trước khi deploy.
- [Cache payload xã in-memory với nhiều instance backend] → key theo version id đọc từ DB mỗi request (query nhẹ), stale tối đa 1 request.

## Migration Plan

1. `db:push` schema mới (bảng versions, cột mới ở orders).
2. Chạy `seed:pricing` để có version active cho 2 kind.
3. Deploy backend + storefront cùng lúc (checkout phụ thuộc API quote).
4. Rollback: revert deploy; dữ liệu versions không ảnh hưởng luồng cũ.

### D10. Mua được & hiển thị giá theo variant
"Liên hệ" gắn với **giá tham chiếu**, không còn gắn với giá hiển thị:

| `referencePriceAmount` | `priceAmount` | PDP / listing | Mua tự động |
|---|---|---|---|
| có | có | hiển thị giá hiển thị | được |
| có | null | không hiển thị giá (không ghi "Liên hệ") | được |
| null | bất kỳ | hiển thị "Liên hệ" (bỏ qua giá hiển thị) | không (nút thêm giỏ → liên hệ) |

Không chặn publish variant thiếu giá tham chiếu. API storefront chỉ trả cờ `purchasable` (= có giá TC), không lộ giá tham chiếu; `priceAmount` trả null khi variant không purchasable. Giá "từ" ở listing chỉ tính trên các variant purchasable có giá hiển thị.

## Open Questions

- Không còn.
