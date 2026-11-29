// MISA AMIS CRM "web-to-lead" form integration.
// These values are the public identifiers embedded in MISA's own HTML form snippet.
const MISA_FORM_ACTION = "https://amisapp.misa.vn/crm/gc/api/open/WebForm/savecollection";

const MISA_FORM_FIELDS = {
  ID: "09922997-8468-0107-ca42-369d39afeac1",
  Companycode: "am6d8jn67ym3",
  AllowURL: "*",
  FormKey: "moMCXoLzJvHwC6HHHjm+D4vvsdCl8GBaWUrzZT0Ox2I=",
  RedirectURL: "https://ptplatinum.vn/",
} as const;

export const MISA_SALUTATIONS = [
  { id: "1", key: "salutation_mr" },
  { id: "2", key: "salutation_ms" },
  { id: "3", key: "salutation_sir" },
  { id: "4", key: "salutation_madam" },
] as const;

export type MisaLeadInput = {
  name: string;
  mobile: string;
  salutationId: string;
  description: string;
};

/**
 * Posts a lead to MISA CRM. MISA's endpoint is cross-origin and returns no CORS headers,
 * so the request is sent in `no-cors` mode: the response is opaque and only a network
 * failure rejects.
 */
export async function submitMisaLead(input: MisaLeadInput): Promise<void> {
  const body = new FormData();
  for (const [key, value] of Object.entries(MISA_FORM_FIELDS)) body.append(key, value);
  body.append("Description", input.description);
  body.append("LastName", input.name);
  body.append("SalutationID", input.salutationId);
  body.append("Mobile", input.mobile);

  await fetch(MISA_FORM_ACTION, { method: "POST", mode: "no-cors", body });
}
