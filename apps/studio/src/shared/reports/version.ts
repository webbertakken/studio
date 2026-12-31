/** Numbers and the names of stages, as in 1.0.4 and v2.1.0-rc.1; or a commit of seven letters or more. */
const VERSION =
  /^(?:v?\d+(?:[.-](?:\d+|alpha|beta|rc|pre|preview|next|canary|nightly|dev))*|[\da-f]{7,})$/

/** Whether Reflex takes this as the name of a version. */
export const isVersion = (name: string): boolean => name.length <= 64 && VERSION.test(name)
