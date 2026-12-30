/** What the person should know, read out as it comes; what is not saved stands there until it is. */
export const Notice = (props: {
  readonly notice: string | null
  readonly unsaved: string | null
}) => {
  const said = props.notice ?? props.unsaved
  return <output className="aud-notice">{said === null ? null : <span>{said}</span>}</output>
}
