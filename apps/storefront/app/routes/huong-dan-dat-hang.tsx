import { PolicyPage } from "../components/policy/PolicyPage";
import { ORDER_GUIDE_PAGE } from "../lib/policy-pages";

export function meta() {
  return [
    { title: `${ORDER_GUIDE_PAGE.title} | Phùng Thị` },
    { name: "description", content: ORDER_GUIDE_PAGE.description },
  ];
}

export default function OrderGuideRoute() {
  return <PolicyPage content={ORDER_GUIDE_PAGE} />;
}
