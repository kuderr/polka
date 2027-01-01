// Request identity is separate from XYFlow's interruptible camera engine.
// In particular, an old interrupted promise must not clear a newer zoom target.
export function cameraRequests() {
  let serial = 0
  let target: number | undefined
  return {
    begin(zoom?: number) {
      target = zoom
      return ++serial
    },
    current(request: number) {
      return request === serial
    },
    finish(request: number) {
      if (request === serial) target = undefined
    },
    zoom(step: number, rendered: number, min: number, max: number) {
      return Math.min(max, Math.max(min, step ? (target ?? rendered) * 1.24 ** Math.sign(step) : 1))
    },
  }
}
