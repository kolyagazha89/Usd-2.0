/** Preserve the approved wording while exposing numbered sections as headings. */
export function legalDocumentParagraphs(text: string) {
  return text.split(/\n{2,}/).filter(part => part.trim()).flatMap(part => {
    const [first, ...lines] = part.split('\n');
    const isHeading = /^\d{1,2}\.\s+\p{Lu}/u.test(first) && first.length <= 110;
    if (!isHeading) return [{heading: false, text: part}];
    const tail = lines.join('\n');
    return [{heading: true, text: first}, ...(tail.trim() ? [{heading: false, text: tail}] : [])];
  });
}
