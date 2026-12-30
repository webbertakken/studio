/** Whether anybody can see the page, so that one that is hidden asks the studio nothing. */
export const SeenPage = {
  isSeen: (): boolean => document.visibilityState === 'visible',
  /** Tells when that changes, or when a connection is there again; answers how to stop. */
  onSeen: (told: () => void): (() => void) => {
    document.addEventListener('visibilitychange', told)
    window.addEventListener('online', told)
    return () => {
      document.removeEventListener('visibilitychange', told)
      window.removeEventListener('online', told)
    }
  },
} as const
