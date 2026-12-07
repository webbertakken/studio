import { Link } from '@tanstack/react-router'

export const NotFound = () => (
  <main className="lone-page" id="main">
    <h1 className="type-headline">There is nothing here.</h1>
    <Link className="text-link" to="/">
      Go home
    </Link>
  </main>
)
