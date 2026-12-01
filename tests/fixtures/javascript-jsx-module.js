/**
 * The JavaScript fixture that holds JSX.
 *
 * A `.js` file can hold JSX: the JavaScript grammar has the JSX nodes, the
 * community JavaScript query set says `; inherits: ecma,jsx`, and the
 * TypeScript compiler reads a `.js` file with JSX enabled. This fixture is
 * what the tool makes of that.
 */
import { render } from './render.js'

export function Card({ title, count }) {
  return (
    <article className="card">
      <h2>{title}</h2>
      <Badge count={count} />
    </article>
  )
}

export function Panel(size) {
  return <Context.Provider value={size} />
}

export const label = <span className="badge">new</span>
