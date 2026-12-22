// The short-lived seat marker can expire while the player is still reading feedback.
import { useEffect, useRef, useState } from 'react';
import { getInstruction, getNotification } from './getActiveAdvice.js';
/** @typedef {import('./adviceDefinitions.js').Context} Context */

const priority = { error: 3, warning: 2, feedback: 1 };

/** @param {Context} context */
export function useAdvice(context) {
  const previous = useRef(/** @type {Pick<Context, 'error' | 'warning' | 'feedback'> | null} */ (null));
  const [temporary, setTemporary] = useState(/** @type {ReturnType<typeof getNotification>} */ (null));
  const { error, warning, feedback } = context;

  useEffect(() => {
    const last = previous.current;
    if (last && error === last.error && warning === last.warning && feedback?.id === last.feedback?.id) return;
    previous.current = { error, warning, feedback };
    const incoming = getNotification({
      ...context,
      error: error !== last?.error ? error : null,
      warning: warning !== last?.warning ? warning : null,
      feedback: feedback?.id !== last?.feedback?.id ? feedback : null,
    });
    setTemporary(current => {
      const cleared = (current?.type === 'error' && !error) || (current?.type === 'warning' && !warning);
      if (!current || cleared) return incoming;
      return incoming && priority[incoming.type] >= priority[current.type] ? incoming : current;
    });
  }, [context, error, warning, feedback]);

  useEffect(() => {
    if (!temporary) return;
    const timer = setTimeout(() => setTemporary(current => current === temporary ? null : current), temporary.duration);
    return () => clearTimeout(timer);
  }, [temporary]);

  return { instruction: getInstruction(context), temporary };
}
