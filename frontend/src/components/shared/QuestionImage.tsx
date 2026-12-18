import { imageUrl } from '../../services/api';

// The picture of a question. The question's text carries the meaning, so a picture that fails to load simply disappears.
export default function QuestionImage({ id, className = '' }: { id: string | null; className?: string }) {
  if (!id) return null;
  return (
    <img key={id} src={imageUrl(id)} alt="Picture for this question" onError={event => { event.currentTarget.hidden = true; }}
      className={`mx-auto rounded-2xl border-[2.5px] border-ink bg-white object-contain ${className}`} />
  );
}
