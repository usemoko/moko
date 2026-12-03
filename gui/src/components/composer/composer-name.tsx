const graphemes = new Intl.Segmenter()

export function ComposerName({ name, tailLength = 26 }: { name: string; tailLength?: number }) {
  const parts = Array.from(graphemes.segment(name), ({ segment }) => segment)
  const tail = parts.length > tailLength + 12 ? parts.splice(-tailLength).join('') : ''
  return (
    <span className="composer-name" title={name}>
      <span className="composer-name-start">{parts.join('')}</span>
      {tail && <span className="composer-name-end">{tail}</span>}
    </span>
  )
}
