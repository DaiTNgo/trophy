import { PolicyPage } from "../components/policy/PolicyPage";
import { RETURN_POLICY_PAGE } from "../lib/policy-pages";

export function meta() {
  return [
    { title: `${RETURN_POLICY_PAGE.title} | Phùng Thị` },
    { name: "description", content: RETURN_POLICY_PAGE.description },
  ];
}

export default function ReturnPolicyRoute() {
  return <PolicyPage content={RETURN_POLICY_PAGE} />;
}
