/** A translated sentence with bold words: the text marks them as <b>…</b>; everything else is shown as plain text. */
export default function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/<b>(.*?)<\/b>/).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))}
    </>
  );
}
