import { Link } from '@tanstack/react-router'
import { useTabName } from '../../shell/useTabName'

export const NotFound = () => {
  useTabName('Nothing here')
  return (
    <main className="lone-page" id="main">
      <h1 className="type-headline">There is nothing here.</h1>
      <Link className="text-link" to="/">
        Go home
      </Link>
    </main>
  )
}
