/** A multipart form's text field, or null when it is absent or a file. */
export function formText(form: FormData, name: string): string | null {
  const value = form.get(name)
  return typeof value === 'string' ? value : null
}
