"use client";

/**
 * A block of code or a command inside an answer. It uses the same tokens as the cards, so it is right in both themes; long lines
 * scroll sideways instead of wrapping, and the block can take keyboard focus so it can be scrolled without a mouse.
 */
export function CodeBlock({ code, language }: { code: string; language?: string }) {
  return (
    <figure className="my-1">
      {language && <figcaption className="mb-1 text-[0.7rem] font-semibold tracking-wide text-ans-ink-2 uppercase">{language}</figcaption>}
      <pre tabIndex={0} aria-label={language ? `${language} code` : "Code"} lang="en" className="kb-code focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ans-orange-strong">
        <code>{code}</code>
      </pre>
    </figure>
  );
}
