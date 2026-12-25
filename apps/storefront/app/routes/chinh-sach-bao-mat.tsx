import { PolicyPage } from "../components/policy/PolicyPage";
import { PRIVACY_PAGE } from "../lib/policy-pages";

export function meta() {
  return [
    { title: `${PRIVACY_PAGE.title} | Phùng Thị` },
    { name: "description", content: PRIVACY_PAGE.description },
  ];
}

export default function PrivacyRoute() {
  return <PolicyPage content={PRIVACY_PAGE} />;
}
