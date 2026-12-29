/** Drops SQL parameters (they hold customer data) and masks emails and phone-like numbers. */
export function sanitizeLogText(text: string) {
  // Stack frames are kept as they are: package paths there look like emails.
  const framesAt = text.search(/\n\s+at /);
  const head = framesAt < 0 ? text : text.slice(0, framesAt);
  const safe = head
    .replace(/\s*\bparams:[\s\S]*$/, "")
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+/g, "[email]")
    .replace(/\+?\d(?:[ .-]?\d){8,}/g, "[number]");
  return framesAt < 0 ? safe : safe + text.slice(framesAt);
}
