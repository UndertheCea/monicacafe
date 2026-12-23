import { useEffect, useRef } from "react";

/** The newest rendered value, for code that runs after an await (a save's reply reading what the boxes hold now). */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}
