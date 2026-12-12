import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const components: Components = {
  a: ({ children, href }) => (
    <span className="note-link">
      {children}
      {href && <> ({href})</>}
    </span>
  ),
  img: ({ alt }) => <span>{alt || 'Image'}</span>,
};

export function NotePreview({ body }: { body: string }) {
  return (
    <div className="note-preview">
      <Markdown skipHtml remarkPlugins={[remarkGfm]} components={components}>
        {body || 'No notes yet.'}
      </Markdown>
    </div>
  );
}
