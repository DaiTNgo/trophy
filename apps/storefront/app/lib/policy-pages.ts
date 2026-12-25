/**
 * Policy and ordering pages carried over from the previous website.
 * The text exists in Vietnamese only and is shown for every locale.
 */
export type PolicyBlock =
  | { type: "paragraph"; text: string }
  | { type: "heading"; text: string }
  | { type: "list"; items: { label?: string; text: string }[] };

export interface PolicyPageContent {
  title: string;
  description: string;
  blocks: PolicyBlock[];
}

export const PRIVACY_PAGE: PolicyPageContent = {
  title: "Chính sách bảo mật",
  description: "Cách Kỷ niệm chương Phùng Thị lưu trữ và bảo mật thông tin khách hàng.",
  blocks: [
    { type: "paragraph", text: "Cảm ơn bạn đã tin tưởng và đặt hàng tại Kỷ niệm chương Phùng Thị" },
    {
      type: "paragraph",
      text: "Mọi thông tin giao dịch của khách hàng khi liên hệ đặt với Kỷ niệm chương Phùng Thị sẽ được lưu trữ bảo mật tuyệt đối,",
    },
    { type: "heading", text: "Mọi thông tin chúng tôi cần:" },
    {
      type: "list",
      items: [
        { text: "Tên, địa chỉ, số điện thoại" },
        { text: "Địa chỉ thư điện tử" },
        { text: "Nội dung logo và thiết kế" },
        { text: "…." },
      ],
    },
    {
      type: "heading",
      text: "Việc chúng tôi sẽ tiết lộ thông tin của Khách hàng khi thực sự cần thiết",
    },
    {
      type: "list",
      items: [
        { text: "Theo yêu cầu của cơ quan pháp luật" },
        {
          text: "Trong trường hợp chúng tôi tin rằng điều đó sẽ giúp chúng tôi bảo vệ quyền lợi chính đáng của mình trước pháp luật",
        },
        { text: "Tình huống khẩn cấp cần thiết" },
      ],
    },
    {
      type: "paragraph",
      text: "Bên cạnh đó chúng tôi cũng khuyến cáo các bạn cũng nên bảo mật thông tin của mình cùng chúng tôi, khi bạn truy cập nhiều địa chỉ mail khác nhau hoặc sử dụng chung máy tính nên thoát toàn bộ trước khi rời máy. Kỷ niệm chương Phùng Thị chúng tôi có các chính sách bảo mật sẽ cập nhật liên tục trên Website để Bạn có thể cập nhật thông tin.",
    },
    { type: "paragraph", text: "Trân trọng!" },
  ],
};

export const RETURN_POLICY_PAGE: PolicyPageContent = {
  title: "Chính sách đổi trả hàng",
  description: "Điều kiện và thời hạn đổi trả hàng tại Kỷ niệm chương Phùng Thị.",
  blocks: [
    {
      type: "paragraph",
      text: "KỶ NIỆM CHƯƠNG PHÙNG THỊ luôn mong muốn khách hàng đều mua được những sản phẩm ưng ý nhất và hài lòng với dịch vụ của chúng tôi.",
    },
    {
      type: "paragraph",
      text: "Chúng tôi có những quy định về đổi trả hàng để đảm bảo quyền lợi cho khách hàng một cách tốt nhất, cụ thể như sau:",
    },
    { type: "heading", text: "1. Điều kiện đổi trả" },
    {
      type: "paragraph",
      text: "Quý Khách hàng cần kiểm tra tình trạng hàng hóa và có thể đổi hàng/ trả lại hàng ngay tại thời điểm giao/nhận hàng trong những trường hợp sau:",
    },
    {
      type: "list",
      items: [
        {
          text: "Hàng không đúng chủng loại, mẫu mã, quy cách trong đơn hàng đã đặt hoặc như trên website tại thời điểm đặt hàng.",
        },
        { text: "Không đủ số lượng như trong đơn hàng." },
        { text: "Hàng lỗi như bị vỡ, bao bì rách." },
      ],
    },
    { type: "heading", text: "2. Quy định về thời gian thông báo và gửi sản phẩm đổi trả" },
    {
      type: "list",
      items: [
        {
          label: "Thời gian thông báo đổi trả",
          text: "trong vòng 48h kể từ khi nhận sản phẩm đối với trường hợp sản phẩm thiếu phụ kiện, quà tặng hoặc bể vỡ.",
        },
        {
          label: "Thời gian gửi chuyển trả sản phẩm",
          text: "trong vòng 7 ngày kể từ khi nhận sản phẩm.",
        },
        {
          label: "Địa điểm đổi trả sản phẩm",
          text: "Khách hàng có thể mang hàng trực tiếp đến văn phòng/Xưởng của chúng tôi hoặc chuyển qua đường bưu điện.",
        },
        { label: "Miễn phí vận chuyển", text: "khi đổi trả lại sản phẩm cho Khách hàng." },
      ],
    },
    { type: "paragraph", text: "Trân trọng!" },
  ],
};

export const ORDER_GUIDE_PAGE: PolicyPageContent = {
  title: "Hướng dẫn đặt hàng",
  description: "Sáu bước đặt kỷ niệm chương, cúp vinh danh tại Phùng Thị.",
  blocks: [
    {
      type: "paragraph",
      text: "Cảm ơn Chào Quý Khách hàng đã ghé qua Website Kỷ niệm chương Phùng Thị chúng tôi!",
    },
    { type: "paragraph", text: "Bạn đang cần quà tặng cho đơn vị doanh nghiệp của mình?" },
    {
      type: "paragraph",
      text: "Bước 1: Bạn xem các sản phẩm tại website của chúng tôi, lựa chọn một trong số mẫu trên đó hoặc bất cứ mẫu nào bạn ưng và nhấc máy liên hệ tới chúng tôi để được tư vấn mẫu phù hợp nhất với sự kiện đơn vị mình.",
    },
    { type: "paragraph", text: "Bước 2: Bạn cung cấp cho chúng tôi:" },
    {
      type: "list",
      items: [
        {
          text: "Mẫu bạn lựa chọn trên web của chúng tôi hoặc một mẫu bất kỳ trên mạng nào bạn cần,",
        },
        { text: "Hình ảnh logo" },
        { text: "Nội dung" },
        { text: "Thông tin, địa chỉ, số điện thoại nhận hàng" },
      ],
    },
    {
      type: "paragraph",
      text: "Bước 3: Chúng tôi sẽ lên thiết kế để bạn xem và cùng nhau thay đổi chỉnh sửa để ra được mẫu chốt cuối cùng.",
    },
    {
      type: "paragraph",
      text: "Bước 4: Sau khi chốt được mẫu mã, nội dung, số lượng, bạn chuyển khoản đặt cọc trước 30 – 50% Giá trị đơn hàng và chúng tôi sẽ tiến hành sản xuất.",
    },
    {
      type: "paragraph",
      text: "Bước 5: Sau khi hoàn thành đơn hàng, chúng tôi sẽ giao hàng cho bạn",
    },
    { type: "paragraph", text: "Bước 6: Bạn kiểm tra hàng và thanh toán nốt số tiền còn lại" },
    { type: "paragraph", text: "Rất hân hạnh được phục vụ Khách hàng!" },
  ],
};
