export function isUniqueViolation(error: unknown) {
  const err = error as { code?: string; cause?: { code?: string } } | null;
  return (
    err?.code === "23505" ||
    err?.cause?.code === "23505" ||
    /unique constraint/i.test(String((error as Error)?.message))
  );
}
