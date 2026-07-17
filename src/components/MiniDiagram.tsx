const layouts = [
  {
    nodes: [
      [10, 40],
      [46, 14],
      [82, 34],
      [60, 66],
      [24, 74],
    ],
    edges: [
      [0, 1],
      [1, 2],
      [1, 3],
      [3, 4],
      [0, 4],
    ],
  },
  {
    nodes: [
      [14, 20],
      [56, 10],
      [86, 44],
      [50, 50],
      [18, 68],
      [66, 80],
    ],
    edges: [
      [0, 1],
      [1, 2],
      [1, 3],
      [3, 4],
      [3, 5],
      [2, 5],
    ],
  },
]

export function MiniDiagram({ seed = 0, className = '' }: { seed?: number; className?: string }) {
  const layout = layouts[seed % layouts.length]

  return (
    <svg viewBox="0 0 100 90" className={className} aria-hidden="true">
      <g stroke="currentColor" strokeOpacity="0.3" strokeWidth="1" fill="none">
        {layout.edges.map(([a, b], i) => {
          const [x1, y1] = layout.nodes[a]
          const [x2, y2] = layout.nodes[b]
          return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />
        })}
      </g>
      <g fill="currentColor">
        {layout.nodes.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={2.4} opacity={0.6} />
        ))}
      </g>
    </svg>
  )
}
