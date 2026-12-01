import { useState } from 'react'

type Props = {
  label: string
}

const TITLE = 'Items'

const components = {
  Badge: () => <span />,
}

export function Counter({ label }: Props) {
  const [count, setCount] = useState(0)
  return (
    <div className="counter">
      <Heading></Heading>
      <components.Badge />
      <p>{label}</p>
      <button aria-pressed={false} onClick={() => setCount(count + 1)}>
        {count}
      </button>
    </div>
  )
}

function Heading() {
  return <h2>{TITLE}</h2>
}

export function identity<T>(value: T): T {
  return value
}
