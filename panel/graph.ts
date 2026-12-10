import type { Node, Workflow } from '../src/ir.ts'
function edges(n: Node) {
  return n.op === 'branch'
    ? [
        { to: n.yes, label: 'yes' },
        { to: n.no, label: 'no' },
      ]
    : 'next' in n
      ? [{ to: n.next, label: '' }]
      : []
}
export function drawGraph(container: HTMLElement, g: Workflow) {
  const nodes = new Map(g.nodes.map((n) => [n.id, n])),
    row = new Map<string, number>()
  function layer(id: string, depth: number) {
    if (depth <= (row.get(id) ?? -1)) return
    row.set(id, depth)
    for (const edge of edges(nodes.get(id)!)) layer(edge.to, depth + 1)
  }
  layer(g.entry, 0)
  const levels: Node[][] = []
  for (const n of g.nodes) {
    const i = row.get(n.id)!
    ;(levels[i] ??= []).push(n)
  }
  const rows = levels.length,
    height = rows * 75 + 6
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  container.replaceChildren(canvas)
  container.style.height = height + 'px'
  const buttons = new Map<string, HTMLButtonElement>()
  const explain = document.querySelector<HTMLElement>('#graph-detail')!
  for (const n of g.nodes) {
    const button = document.createElement('button')
    button.className = 'graph-node ' + n.op
    const type = document.createElement('span')
    type.textContent =
      n.op === 'branch'
        ? 'predicate'
        : n.op === 'finish'
          ? 'verified exit'
          : n.op === 'escalate'
            ? 'exception'
            : 'tool'
    const title = document.createElement('b')
    title.textContent =
      n.op === 'branch'
        ? n.test.split('.').at(-1) + '?'
        : n.op === 'finish'
          ? n.action.toLowerCase().replaceAll('_', ' ')
          : n.op === 'escalate'
            ? n.reason.replaceAll('_', ' ')
            : n.op.replaceAll('_', ' ')
    button.replaceChildren(type, title)
    button.title = n.id
    button.onclick = () => {
      explain.hidden = false
      explain.textContent = JSON.stringify(n, null, 2)
    }
    container.append(button)
    buttons.set(n.id, button)
  }
  const paint = () => {
    const width = container.clientWidth
    if (!width) return
    const ratio = window.devicePixelRatio || 1
    canvas.width = width * ratio
    canvas.height = height * ratio
    canvas.style.height = height + 'px'
    canvas.style.width = width + 'px'
    const ctx = canvas.getContext('2d')!
    ctx.scale(ratio, ratio)
    const colors = getComputedStyle(document.documentElement)
    const pos = new Map<string, { x: number; y: number }>()
    for (const [r, nodes] of levels.entries())
      for (const [i, n] of nodes.entries()) {
        const x = ((i + 0.5) * width) / nodes.length,
          y = r * 75 + 2
        pos.set(n.id, { x, y })
        const b = buttons.get(n.id)!
        b.style.left = x + 'px'
        b.style.top = y + 'px'
        b.style.width = Math.min(194, width / nodes.length - 8) + 'px'
      }
    ctx.font = '10px ui-monospace, monospace'
    ctx.lineWidth = 1.5
    for (const n of g.nodes)
      for (const edge of edges(n)) {
        const from = pos.get(n.id)!,
          to = pos.get(edge.to)!,
          endY = to.y - 2,
          startY = from.y + 42,
          midY = (startY + endY) / 2
        ctx.strokeStyle = colors.getPropertyValue(
          edge.label === 'no' ? '--amber' : edge.label === 'yes' ? '--green' : '--muted',
        )
        ctx.beginPath()
        ctx.moveTo(from.x, startY)
        ctx.bezierCurveTo(from.x, midY, to.x, midY, to.x, endY)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(to.x - 3, endY - 4)
        ctx.lineTo(to.x, endY)
        ctx.lineTo(to.x + 3, endY - 4)
        ctx.stroke()
        if (edge.label) {
          ctx.fillStyle = ctx.strokeStyle
          ctx.fillText(edge.label, (from.x + to.x) / 2 + 3, midY - 3)
        }
      }
  }
  const observer = new ResizeObserver(paint)
  observer.observe(container)
  paint()
  return () => observer.disconnect()
}
