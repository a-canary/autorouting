import { getSimpleRouteJson } from "solver-utils"
import { test, expect } from "bun:test"
import { Circuit } from "@tscircuit/core"
import { getDebugSvg } from "../../infinite-grid-ijump-astar/tests/fixtures/get-debug-svg"
import { MultilayerIjump } from "../MultilayerIjump"

const OneByOnePad = (props: {
  name: string
  pcbX?: number
  pcbY?: number
  layer: string
}) => (
  <chip name={props.name} pcbX={props.pcbX} pcbY={props.pcbY}>
    <footprint>
      <smtpad
        pcbX={0}
        pcbY={0}
        shape="rect"
        width="1mm"
        height="1mm"
        layer={props.layer as any}
        portHints={["pin1"]}
      />
    </footprint>
  </chip>
)

/**
 * Simplified reproduction for issue #92 (Multilayer Ijump: remove wild trace
 * jumps).
 *
 * Two pads on the *bottom* layer with a single bottom-layer obstacle between
 * them. The correct route is a small in-plane detour around the obstacle,
 * staying on the bottom layer the whole way (no vias).
 *
 * Before the fix, `computeG` mis-parsed its via-cost condition
 * (`neighbor.l ?? -1 !== current.l ?? -1`, which JS reads as
 * `neighbor.l ?? (-1 !== current.l) ?? -1`). That charged a phantom VIA_COST
 * on every step taken on the bottom layer while making hops up to the top
 * layer free, so the router "escaped" the expensive bottom layer by viaing up
 * to the top, running across, and viaing back down — a wild multilayer jump
 * where none was needed.
 *
 * With the corrected comparison `(neighbor.l ?? -1) !== (current.l ?? -1)`,
 * the router stays on the bottom layer and emits zero vias.
 */
test("multilayer ijump does not add wild layer jumps for a same-layer detour", () => {
  const circuit = new Circuit()

  circuit.add(
    <board width="20mm" height="8mm" routingDisabled>
      <OneByOnePad name="U1" pcbX={-9} layer="bottom" />
      <OneByOnePad name="U2" pcbX={9} layer="bottom" />
      <OneByOnePad name="U_obstacle" pcbX={0} layer="bottom" />
      <trace from=".U1 > .pin1" to=".U2 > .pin1" />
    </board>,
  )

  const inputCircuitJson = circuit.getCircuitJson()
  const input = getSimpleRouteJson(inputCircuitJson, { layerCount: 2 })

  const autorouter = new MultilayerIjump({ input, debug: true })
  const solution = autorouter.solveAndMapToTraces()

  expect(solution).toHaveLength(1)

  // Regression guard: the route must stay on the layer it starts on. A wild
  // jump shows up as a via (a layer change between consecutive wire points).
  const route = (solution as any[])[0].route as Array<{ layer: string }>
  const layers = new Set(
    route.filter((p) => p.layer != null).map((p) => p.layer),
  )
  expect([...layers]).toEqual(["bottom"])

  expect(
    getDebugSvg({ inputCircuitJson, autorouter, solution }),
  ).toMatchSvgSnapshot(import.meta.path)
})
