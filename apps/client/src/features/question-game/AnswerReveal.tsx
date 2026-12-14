import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import { answerLetters, type QuestionGameState } from '@wheel/shared';
import { Button } from '../../components/ui/button';

interface Announcement {
  id: string;
  letter: (typeof answerLetters)[number];
  answer: string;
  version: number;
}

export function useAnswerReveal(state: QuestionGameState) {
  const visible = useSyncExternalStore(subscribeVisibility, isVisible, () => true);
  const [presentation, setPresentation] = useState<{
    state: QuestionGameState;
    visible: boolean;
    announcement: Announcement | null;
    questionEntrance: number | null;
  }>(() => ({ state, visible, announcement: null, questionEntrance: null }));
  const dismiss = useCallback(
    () => setPresentation((current) => ({ ...current, announcement: null })),
    [],
  );
  let current = presentation;
  if (state !== presentation.state || visible !== presentation.visible) {
    let announcement = presentation.announcement;
    let questionEntrance = presentation.questionEntrance;
    if (!visible) {
      announcement = null;
      questionEntrance = null;
    } else if (state.version !== presentation.state.version) {
      announcement = null;
      questionEntrance = null;
      // Initial loads and stale reconnects display the saved board without replaying.
      if (
        presentation.visible &&
        Date.parse(state.serverTime) - Date.parse(presentation.state.serverTime) <= 8000
      ) {
        if (state.phase === 'question' && state.question && !state.answers?.length)
          questionEntrance = state.version;
        if (state.choiceReveal) {
          const { id, letter } = state.choiceReveal;
          const answer = state.answers?.[answerLetters.indexOf(letter)];
          if (answer) announcement = { id, letter, answer, version: state.version };
        }
      }
    }
    current = { state, visible, announcement, questionEntrance };
    // Adjust before children commit so the new card never flashes ahead of its modal.
    setPresentation(current);
  }
  return {
    announcement: current.announcement,
    questionEntrance: current.questionEntrance,
    dismiss,
  };
}

function subscribeVisibility(onChange: () => void) {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}
function isVisible() {
  return !document.hidden;
}

export function AnswerReveal({
  announcement,
  dismiss,
}: {
  announcement: Announcement;
  dismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId(),
    descriptionId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    const timer = window.setTimeout(dismiss, 2600);
    return () => {
      window.clearTimeout(timer);
      element?.close();
    };
  }, [dismiss]);
  return (
    <dialog
      ref={dialog}
      className="question-reveal-modal"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <div className={`question-choice-spotlight answer-${announcement.letter}`}>
        <Button
          className="question-reveal-close"
          variant="ghost"
          size="icon"
          aria-label="Close answer reveal"
          onClick={dismiss}
        >
          <X size={22} />
        </Button>
        <b className="question-letter" aria-hidden="true">
          <span>{announcement.letter}</span>
        </b>
        <h2 id={titleId}>Answer {announcement.letter}</h2>
        <p id={descriptionId} className="question-reveal-answer">
          {announcement.answer}
        </p>
        <span className="question-reveal-progress" aria-hidden="true" />
      </div>
    </dialog>
  );
}
