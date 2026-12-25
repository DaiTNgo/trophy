import Container from "../container";
import type { PolicyPageContent } from "../../lib/policy-pages";

export function PolicyPage({ content }: { content: PolicyPageContent }) {
  return (
    <div className="bg-surface-base py-12 md:py-16">
      <Container>
        <article lang="vi" className="mx-auto max-w-3xl">
          <h1 className="mb-8 font-heading text-headline-md md:text-headline-lg uppercase leading-tight text-brand-strong">
            {content.title}
          </h1>
          <div className="space-y-4 text-body-md leading-7 text-text-base">
            {content.blocks.map((block, i) => {
              if (block.type === "heading") {
                return (
                  <h2
                    key={i}
                    className="pt-4 font-heading text-title-lg uppercase text-brand-strong"
                  >
                    {block.text}
                  </h2>
                );
              }
              if (block.type === "list") {
                return (
                  <ul key={i} className="list-disc space-y-2 pl-6">
                    {block.items.map((item) => (
                      <li key={item.text}>
                        {item.label ? <strong>{item.label}: </strong> : null}
                        {item.text}
                      </li>
                    ))}
                  </ul>
                );
              }
              return <p key={i}>{block.text}</p>;
            })}
          </div>
        </article>
      </Container>
    </div>
  );
}
