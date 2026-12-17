/** Small cube mark for "see it in my room" (the phone's own AR view). */
export function ArMark() {
  return (
    <svg className="ar-mark" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" />
      <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
    </svg>
  );
}
